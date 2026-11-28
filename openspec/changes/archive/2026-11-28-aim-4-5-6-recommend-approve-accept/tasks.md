# Tasks: AIM-4 + AIM-5 + AIM-6 Recommend, approve within authority, and accept the offer

**Dependencies:** no external package is added. If a task finds it needs one (for example a Radix dialog), stop and ask the product owner.

**Slice 4a gate:** groups 1–8 don't need slice 4a. Groups 9 and 10 need `CoreBankingPort.quote` (design D4) on this branch, by one of two routes:
- **Preferred:** 4a merged to `main` and this branch rebased onto it.
- **Fallback:** this branch stacked on 4a's committed branch.

If neither is possible when group 8 is done, stop and report. Don't add a copy of the port to this branch.

**Scenario references** use the spec folder and scenario name, for example credit-approval › "Above the approver's limit".

**Agents:** the tag in brackets names the agent that owns each group. The last task of each group is the qa-tester's: tests written from the listed Scenarios only, before the next group starts. API tests are Jest e2e in `apps/api/test/` or DB specs in `packages/base`. Console tests are Vitest `*.scenarios.test.tsx`.

**Commits:** one commit per layer, each with one ticket key. Recommendation work is `[AIM-4]`, the approver decision and authority work is `[AIM-5]`, and offer, acceptance, e-signature and ADR-004 work is `[AIM-6]`. Groups 1–3 split across the three keys by the part each change serves. The human makes every commit.

## 1. Decision record and shared contracts [documenter, backend-dev]

- [x] 1.1 [documenter] `docs/adr/004-offer-figures-come-from-the-core.md`, drafted during planning and Accepted by the product owner on 2026-11-28. It holds R1 (the core computes every figure), R2 (what the offer stores), R3 (the explicit step), R4 (G-12), R5 (an offer quoted on an earlier day) and R6 (later documents). Verify: the file exists in the format of ADR-001 and ADR-002, with Status Accepted.
- [x] 1.2 In `packages/core/src/api/problem-codes.ts`, add `AUTHORITY_EXCEEDED` and `SELF_APPROVAL_NOT_ALLOWED` (403) and `NOT_APPROVABLE` and `OFFER_NOT_AVAILABLE` (409), with the titles in design D7. Add their `DomainError` subclasses in `packages/core/src/errors/`. Verify: the problem-codes test passes, with each new code having a status, a title and a `/problems/<kebab>` type.
- [x] 1.3 Add `packages/core/src/api/review.ts` (exported from `@whitebank-lending-mvp/core/api`) with:
  - `ReviewReasonCode` and `REVIEW_REASON_TEXT`;
  - the request types `RecommendRequest`, `ApproverDecisionRequest` and `AcceptOfferRequest`;
  - the views `RecommendationView`, `ApproverDecisionView`, `OfferView`, `AcceptanceView`, `ViewerAuthorityView` and `CaseActions` (design D7);
  - the new input messages from the specs.

  Extend `ApplicationDetail` with the new fields. Verify: core typecheck passes, and the subpath test still finds no Nest, TypeORM or Next imports.
- [x] 1.4 In `packages/contracts/src/`, add `e-signature.port.ts` (design D5: `E_SIGNATURE_PORT`, `SignOfferRequest`, `OfferSignature`). Add `e_signature` to `ServiceName`, and export both from the index. Verify: contracts build and typecheck pass, and a type test shows an `OfferSignature` without `simulated: true` does not compile.
- [x] 1.5 Move the idempotency fingerprint and replay helpers from `submit-application.service.ts` into `packages/base/src/idempotency/` (design D6). This is a move with no behavior change. Verify: every existing loan-applications idempotency test ("Same request sent twice", "Same key, different request", "Same key sent twice at the same time") passes unchanged.
- [x] 1.6 [qa-tester] Write a unit test for referral-recommendation › "Reason codes read plainly" (core wording for all five codes). Verify: the core test suite passes.

## 2. Database: migration and entities [backend-dev]

- [x] 2.1 Write migration `AddReviewOffersAndAcceptances` per design D8:
  - the four tables, with their CHECKs, uniques and foreign keys, including the FK from `approval_decisions.authority_id` to `approval_authorities`, `UNIQUE (id, application_id)` on `offers`, and the composite FK `offer_acceptances (offer_id, application_id)` → `offers (id, application_id)`;
  - `forbid_update_delete` on each;
  - the BEFORE INSERT trigger on `approval_decisions` (design D3). It requires all of:
    - the recommendation is the application's newest, and belongs to that application;
    - the approver is not its recommender.

    For approve rows, it also requires:
    - the grade equals the decision record's;
    - `authority_id` is the approver's own row, and the stored limit and grades equal it. Read it with a plain SELECT: no `FOR SHARE`, no SECURITY DEFINER, and never widen `whitebank_app`'s grant on `approval_authorities` beyond SELECT;
    - "newest" means the highest `recommendations.sequence`, with `UNIQUE (application_id, sequence)`;
    - the amount and tenor equal the recommendation's;
  - the BEFORE INSERT trigger on `offers` (design D8). It requires all of:
    - for the basis: approved terms equal the application's approve row; recommended terms require an AUTO_APPROVED decision record and equal its recommended terms;
    - the grade equals the decision record's;
    - the add-on rate and the processing fee rate equal the pinned product's;
  - INSERT and SELECT grants for `whitebank_app`;
  - a `down` that reverses everything.

  Timestamp it after 4a's `1796083200000-AddCoreSimSchema`, and register it in `migrations/index.ts`. If the guard hook blocks the edit, stop and hand the one-line registration to the human. Verify: migrations run up and down cleanly on `whitebank_test`, and `git diff` shows no change to any existing migration file.
- [x] 2.2 Add the entities and repositories (insert and read only, with methods named for intent) for `recommendations`, `approval_decisions`, `offers` and `offer_acceptances`. Money columns use the core numeric transformer. Add the tables to the test harness's truncate list, children first. Verify: base typecheck and build pass.
- [x] 2.3 [qa-tester] Write DB specs. Verify these pass:
  - referral-recommendation › "Editing a recommendation is refused", "The API's database login cannot change recommendations"
  - credit-approval › "Editing an approval is refused", "The API's database login cannot change approver decisions", "Database refuses an approval outside its stored authority", "Database refuses an approval whose authority is not the approver's", "Database refuses an approval whose grade differs from the decision", "Database refuses an approval whose terms differ from the recommendation", "Database refuses a decision by the recommender", "Database refuses a decision on a superseded recommendation"
  - loan-offer › "Editing an offer is refused", "The API's database login cannot change offers", "Database refuses an offer on other terms", "Acceptances cannot be changed", "The API's database login cannot change acceptances", "Database refuses an acceptance of another case's offer"
  - The database part of loan-offer › "Two prepares at the same time": a second offer row for one application is refused.

## 3. Application lifecycle: the six new moves [backend-dev]

- [x] 3.1 Add the six rows of design D1 to `APPLICATION_TRANSITIONS`, with the guard hooks the services fill in. Update the "In the table now" and "Planned lifecycle" tables in `packages/base/src/application-lifecycle/README.md`. Verify: the transitions unit test asserts the table equals the spec's eleven rows exactly.
- [x] 3.2 [qa-tester] Write lifecycle tests. Verify these pass:
  - application-lifecycle › "The transition table for this release"
  - application-lifecycle › "A move that skips the lifecycle is refused"
  - application-lifecycle › "A move planned for a later release is refused for now" (OFFER_ACCEPTED → BOOKING_PENDING_CHECK)
  - application-lifecycle › "A finished application cannot be decided again"
  - application-lifecycle › "A declined application cannot be approved"
  - application-lifecycle › "A referred application cannot skip the approver"

## 4. Recommendation API (AIM-4) [backend-dev]

- [x] 4.1 Add `packages/base/src/referral-review/approvability.ts`. `approvabilityOf(decisionRecord)` implements S3-1 and returns the detail texts from the spec. Add `validateRecommendation(...)`, a pure function for the override rule, the counter-offer bounds against the pinned product version and the requested amount, and "equal to the recommended terms" (design D2). Verify: unit tests cover each branch, including amounts compared through the money helper.
- [x] 4.2 Implement `RecommendationService` and `POST /api/applications/:id/recommendation` per design D1, D2 and D6:
  - `@Access` for the loan officer and `@IdempotencyKey()`;
  - one transaction: insert the recommendation and `move()` REFERRED → RECOMMENDED with the expected version;
  - the history reason in staff words.

  `GET /api/applications/:id` returns `recommendations` and `actions.recommend`. Verify: the route audit passes at start-up, and the new handler appears in Swagger outside production.
- [x] 4.3 [documenter] Add the endpoint, its body and its errors to the README's API section. Verify: the README lists it with the role allowed.
- [x] 4.4 [qa-tester] Write API e2e tests. Verify these pass:
  - referral-recommendation › "F2, Joel Reyes's counter-offer", "Approving the recommended terms needs no reason", "Recommending a decline"
  - referral-recommendation › "Counter-offer without a reason", "Decline with a reason code but an empty note", "Unknown reason code"
  - referral-recommendation › "Counter-offer above the requested amount", "Counter-offer below the product minimum", "Counter-offer tenor outside 6 to 36 months", "Counter-offer equal to the recommended terms", "Amount sent as a number"
  - referral-recommendation › "Case referred because the bureau was unavailable" (bureau fault mode set to outage through the test hook)
  - referral-recommendation › "Case referred because KYC/AML was unavailable"
  - referral-recommendation › "Case whose identity was not verified" (KYC/AML port overridden in the test module to say "not verified")
  - referral-recommendation › "No recommended terms to approve" (Maria Santos with declared and verified income "4000.00": REF_DTI, no recommended amount)
  - referral-recommendation › "Approver tries to recommend", "Recommending on an auto-approved case", "Recommending from a stale page", "Client tries to set the recommender"
  - referral-recommendation › "Same recommendation sent twice", "Same key, different terms", "Missing idempotency key"
  - role-access › "Every role against every endpoint", for the recommendation row

## 5. Approver decision API (AIM-5) [backend-dev]

- [x] 5.1 Add `packages/base/src/referral-review/authority.ts`. `authorityCovers(authority | null, amount, grade)` returns covers or the `AUTHORITY_EXCEEDED` detail (amount, grade, no authority), using the money helper. Verify: unit tests cover below, on and above the limit (250000.00, 250000.01), a grade outside the list, and no authority.
- [x] 5.2 Implement `ApproverDecisionService` and `POST /api/applications/:id/approval-decision` per design D3 and D6:
  - the order of checks;
  - the self check and the authority read, both in the transaction;
  - the authority snapshot in the approve row;
  - the decline and return reasons;
  - one transaction with `move()`.

  `GET /api/applications/:id` returns `approverDecisions`, `viewerAuthority` (approver only) and `actions.decide`. Verify: the route audit passes at start-up.
- [x] 5.3 [documenter] Add the endpoint and the four new problem codes to the README. Verify: the README lists them.
- [x] 5.4 [qa-tester] Write API e2e tests. Test-only fixtures (an approver with grades A and B only, an approver with no authority, and Paolo Tan's role change with an authority row) are made through the harness's owner login. Verify these pass:
  - credit-approval › "F2, Rina Aquino approves Joel Reyes's counter-offer", "Approving a recommendation to decline is refused", "Approval request that tries to change the terms"
  - credit-approval › "Above the approver's limit", "Within a higher authority", "Checked on the counter-offer amount, not the request", "Exactly on the limit", "Grade outside the approver's grades", "Approver without an authority"
  - credit-approval › "Authority changes after an approval"
  - credit-approval › "Loan officer who became an approver decides his own recommendation" (approve, decline and return)
  - credit-approval › "Approver declines", "Decline without a note", "A declined applicant can apply again"
  - credit-approval › "Return and recommend again", "Return without a note"
  - credit-approval › "Loan officer tries to approve", "Approving an already approved case", "Two approvers decide at the same time" (concurrent requests with `Promise.all`)
  - credit-approval › "Approve sent twice", "Approver decision without an idempotency key", "Same key, different decision"
  - role-access › "Every role against every endpoint", for the approval-decision row

## 6. Simulated e-signature service (AIM-6) [backend-dev]

- [x] 6.1 Add `apps/api/src/adapters/e-signature/simulated-e-signature.adapter.ts` per design D5: `applyFaultMode('e_signature')` first, then the deterministic `SIM-ES-` reference and provider "Simulated e-signature". Wire it in `simulated-services.module.ts` under `E_SIGNATURE_PORT`. Add `e_signature` to the fault switch and its test hook, and add `SIM_E_SIGNATURE_MODE` to `app-config.ts` and `.env.example`, with the same reader and error rules as the other modes. Verify: API typecheck passes, and the API starts with the variable unset.
- [x] 6.1a [implementer] Pass `SIM_E_SIGNATURE_MODE` through the API service in the Compose file, as `SIM_CREDIT_BUREAU_MODE` is. Verify: `docker compose config` shows the variable on the API service.
- [x] 6.2 [documenter] Add `SIM_E_SIGNATURE_MODE` to the README's simulated-services section, with what it does. Verify: the README lists it next to the bureau and KYC/AML modes.
- [x] 6.3 [qa-tester] Write tests. Verify these pass:
  - simulated-e-signature › "Signing an offer", "Same key twice", "Different keys" (adapter unit tests)
  - simulated-e-signature › "Default mode" and "Unknown e-signature fault mode" (config tests, asserting the value is not printed)
  - The adapter part of simulated-e-signature › "E-signature in outage, bureau unaffected": outage throws `ServiceUnavailableError('e_signature', 'outage')` while the bureau adapter answers. The acceptance part runs in 9.5.

## 7. Staff console: recommendation and approver panels (AIM-4, AIM-5) [frontend-dev]

- [x] 7.1 Add `ConfirmDialog` to `packages/ui` (native `<dialog>` with `showModal()`, design D9): a title, a body, Confirm and Cancel, Esc to cancel, and focus returned on close. Export it. Verify: Vitest tests cover confirm, cancel and Esc, and nothing is sent on cancel.
- [x] 7.2 Add `RecommendationPanel` and its Server Action in `apps/backoffice/app/(console)/cases/[id]/actions.ts`:
  - the key is generated when the page renders and travels as a hidden field;
  - problem details map to field errors or a page message;
  - `revalidatePath` runs after a success.

  Show the panel only when `actions.recommend` is true. Verify: backoffice typecheck and lint pass.
- [x] 7.3 Add `ApproverPanel` (recommendation, "differs from the automated recommendation", "Your authority …", covers or not, and Approve, Decline and Return each behind `ConfirmDialog`) and its Server Action. Show it only when `actions.decide` is true. Verify: backoffice typecheck and lint pass.
- [x] 7.4 [qa-tester] Write Vitest scenario tests. Verify these pass:
  - referral-recommendation › "Counter-offer in the form", "Reason fields appear for an override", "Cancelling the confirmation sends nothing", "Other roles do not get the form", "Recommendation form at phone width"
  - credit-approval › "Approver within authority", "Approver outside authority", "Approval confirmation", "Refusal shown on the page", "Approver panel at phone width"

## 8. Pre-4a integration check [backend-dev]

- [x] 8.1 Run the whole API and console suites, plus an F2 journey e2e as far as APPROVED: Joel Reyes submitted, Paolo Tan's counter-offer, Ben Castro's return, a new counter-offer, Rina Aquino's approval. Check the history entries in order. Verify: `pnpm turbo run lint typecheck test build` passes, and the e2e passes. The role-access scenarios restated unchanged in this change's MODIFIED requirement also stay green: role-access › "Each staff role reaches the staff console's landing data", "Staff role is refused the admin console's data" and "Tenant administrator is refused the staff console's data".

## 9. Offer and acceptance API (AIM-6, after the 4a gate) [backend-dev]

- [x] 9.1 Gate check. 4a is on `main` and this branch is rebased onto it. `CoreBankingPort.quote` has 4a's shape as design D4 quotes it, and the shared simulated-service files are merged per design D10, with `ServiceName` holding all five services. Verify:
  - contracts typecheck, and a type test compiles a `LoanQuoteRequest` and a `LoanQuote` as D4 states;
  - both slices' fault-mode and config tests pass, including simulated-services › "Bureau in outage", "KYC/AML in timeout", "Default mode", "Unknown fault mode", "Timeout out of range", "Core banking's extra mode is allowed" and "Core banking's extra mode is not a bureau mode";
  - `simulated-services` needs no delta from this change. 4a merged with its fault-mode requirements scoped to the bureau and KYC/AML (design D10).

  If the merged shape differs in a way that changes a figure the loan-offer spec shows, stop and ask the product owner.
- [x] 9.2 Implement `OfferService` and `POST /api/applications/:id/offer` per design D4:
  - the terms basis (recommended or approved);
  - the rate from the pinned product's grade rates and the fee rate from the product;
  - `quote` through `ServiceCaller` with the deadline;
  - the echo check, including `schedule.length` = tenor;
  - the regular and final instalments read from `schedule[0]` and `schedule[n−1]`, and the schedule, value date and maturity date stored as returned (ADR-004 R1, R2);
  - a `ServiceRejectedError` mapped to 500 with nothing stored;
  - the insert, with the unique-violation re-read;
  - 201 when created, 200 when it already existed.

  `GET /api/applications/:id` returns `offer`, `actions.prepareOffer` and the difference from the request. Verify: the route audit passes at start-up.
- [x] 9.3 Implement `OfferAcceptanceService` and `POST /api/applications/:id/offer-acceptance` per design D5 and D6:
  - the pre-checks;
  - `sign` through `ServiceCaller`, outside the transaction;
  - one transaction: insert the acceptance and `move()` to OFFER_ACCEPTED, with the history reason naming the simulated signature.

  `GET /api/applications/:id` returns `acceptance` and `actions.acceptOffer`. Verify: the route audit passes at start-up.
- [x] 9.4 [documenter] Add both endpoints to the README, and say that offer figures come from the simulated core's quote. Verify: the README lists them.
- [x] 9.5 [qa-tester] Write API e2e tests against the simulated core and e-signature. Verify these pass:
  - loan-offer › "F1, Maria Santos's offer", "F2, Joel Reyes's offer", "The figures are the core's"
  - loan-offer › "Auto-approved for less than requested", "Approved counter-offer differs from the request" (API fields), "Offer equal to the request" (API fields)
  - loan-offer › "Auto-approved case with no recommended amount" (decision record fixture through the owner login, since no seeded input reaches it)
  - loan-offer › "Core banking in outage", "Core banking in timeout", "Trying again after the outage" (core fault mode set through the test hook)
  - loan-offer › "Preparing twice", "Two prepares at the same time", "Approver tries to prepare the offer", "Offer for a referred case"
  - loan-offer › "F1, Maria Santos accepts", "F2, Joel Reyes accepts the counter-offer", "Loan operations can see the accepted case"
  - loan-offer › "Acceptance before the offer is prepared", "Borrower's acceptance not stated"
  - loan-offer › "E-signature in outage", "E-signature in timeout"
  - loan-offer › "Loan operations tries to record acceptance", "Accepting twice with different keys", "Acceptance from a stale page", "Acceptance sent twice", "Missing idempotency key on acceptance", "Same key used on another case"
  - simulated-e-signature › "Labels on an accepted case" (API part), "E-signature in outage, bureau unaffected" (acceptance part)
  - role-access › "Every role against every endpoint", for the offer and offer-acceptance rows

## 10. Staff console: offer panel and acceptance (AIM-6, after the 4a gate) [frontend-dev]

- [x] 10.1 Add `OfferFigures` to `packages/ui`. It shows amount, tenor, monthly rate, "n−1 × regular, then final" instalments, interest, total of payments and fee, with a `SimulatedBadge` and "Quoted by core banking". Add `OfferPanel` (Prepare offer, figures, difference from the request, "Record acceptance and e-signature" behind `ConfirmDialog` with the borrower-accepted statement) and `AcceptanceSummary`, with their Server Actions. Verify: backoffice typecheck and lint pass.
- [x] 10.2 [qa-tester] Write Vitest scenario tests. Verify these pass:
  - loan-offer › "Offer panel before and after preparing", "Acceptance confirmation", "Service unavailable shown on the page", "Quote date shown with the offer", "Offer panel at phone width"
  - loan-offer › "Approved counter-offer differs from the request" and "Offer equal to the request" (page text), and the page message in "Auto-approved for less than requested"
  - simulated-e-signature › "Labels on an accepted case" (page part)
  - loan-offer › "The figures are the core's" (page part: the "SIM-QT-" reference, the "Simulated" label and the quote date are shown)

## 11. End-to-end check [backend-dev]

- [x] 11.1 Run F1 and F2 through the API to OFFER_ACCEPTED, on a clean database with the Compose stack:
  - **F1:** Maria Santos auto-approved, offer prepared, accepted.
  - **F2:** Joel Reyes referred, counter-offer, approved by Rina Aquino, offer prepared, accepted.

  Then run `pnpm turbo run lint typecheck test build`. Verify: both journeys end OFFER_ACCEPTED with the offer figures in the loan-offer spec, every history entry in order, and the whole workspace green.

  **Done, with one part deferred (the product owner chose to archive with this gap recorded, 2026-11-28):**
  - Done: both journeys pass through the API in `apps/api/test/offer-journeys.e2e-spec.ts` and `f2-journey.e2e-spec.ts`. Each run uses a freshly prepared test database, has the spec's figures and has every history entry in order.
  - Done: the whole workspace is green on the default test databases after the migration was registered.
  - Done: the local Compose stack started from the branch applied the migration and serves the new tables.
  - Deferred: the run against a freshly reset Compose database. The local database already held open F1 and F2 cases, and the product owner kept them. Do it before the demo or the video: run `docker compose down -v && docker compose up -d --build`, then walk F1 and F2 in the console.

## Workflow follow-up

- `/spec-review`, a manual test, then `/code-review` by the reviewer agent. The security-reviewer covers roles, maker-checker, authority, money and records, and the design-reviewer covers the case page panels. The web-e2e agent runs the F1 and F2 browser journeys up to acceptance.
- Write the AIM-4, AIM-5 and AIM-6 entries in `docs/ai-evidence/log.md`.
- Set each item's "Change:" line in BACKLOG.md to this change.
- Archive on the branch (`/opsx:archive`) and check `openspec/specs/`. The solutions-architect agent then updates `09-delivery-view.md` (which still lists AIM-2/3 as unmerged) and closes G-12, G-13 and G-23, and the lending side of G-1, in `10-gaps-and-decisions.md`.
- At archive, optionally edit `simulated-services`'s Purpose by hand to point at the other simulated-service capabilities (core banking, disbursement, e-signature).
- The solutions-architect also refreshes G-1 (4a's port now has `quote`), §15 (ADR-004 is Accepted) and the source ranking table in `docs/architecture/README.md` (add ADR-004 next to ADR-001 and ADR-002).
- The security-reviewer confirms the reading that preparing an offer needs no history entry (design Risks).
