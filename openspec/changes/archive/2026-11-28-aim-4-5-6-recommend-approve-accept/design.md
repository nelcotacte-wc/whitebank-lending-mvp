# Design: AIM-4 + AIM-5 + AIM-6 Recommend, approve within authority, and accept the offer

## Context

See proposal.md for the why. What slice 2 left that this design builds on:

- **Status machine:**
  - `APPLICATION_TRANSITIONS` (`packages/base/src/application-lifecycle/transitions.ts`) has five rows.
  - Rows carry `{ from, to, actor, guard? }`.
  - `ApplicationLifecycle.move(manager, { applicationId, from, to, actor, expectedVersion, reason, changes })` does the lookup, the actor check and the guard. It then runs a conditional `UPDATE … WHERE status = from AND version = expected` and appends the `case_events` row, all on the caller's `EntityManager`.
  - A trigger forces `version = OLD.version + 1`. All 13 statuses already pass the database CHECK, so no status migration is needed.
- **Visibility:** `CASE_VIEWS` (`packages/base/src/applications/case-views.ts`).
  - Approver: RECOMMENDED, APPROVED, DECLINED.
  - Loan operations and the supervisor: OFFER_ACCEPTED onwards.
  - Loan officer: everything.
  - No change is needed here: each new action happens in a status its actor can already see.
- **Idempotency:** `submit-application.service.ts` is the pattern.
  - Look the key up, compare a SHA-256 fingerprint and the user, and store the key with a unique constraint.
  - A replay gets 200 with `Idempotent-Replayed: true`; a reused key gets 409.
  - `@IdempotencyKey()` lives in `packages/core`.
- **Ports:**
  - `CreditBureauPort` and `KycAmlPort` live in `packages/contracts`, with `ServiceUnavailableError(service, cause)` and `PortCallOptions.signal`.
  - The fault switch (`apps/api/src/adapters/simulated-service-faults.ts`, `simulated-fault.ts`) is seeded from `SIM_*_MODE`.
  - `ServiceCaller` enforces the deadline (`SIM_SERVICE_TIMEOUT_MS`).
- **Authority:** `approval_authorities` (`staff_user_id` unique, `max_amount numeric(15,2)`, `grades text[]`) is seeded with Rina Aquino (1,000,000.00, A–C) and Ben Castro (250,000.00, A–C). Nothing reads it yet.
- **Decision record:** stores grade, outcome, reason codes, service results and `evaluation.recommendedTerms` (amount string or null, tenor).
- **Pricing data:** `loan_product_grade_rates` (A 1.2000 … E 2.0000 percent a month) and `loan_products.processing_fee_rate` (2.0000) are seeded and immutable. The application pins its product version.
- **Slice 4a** (`aim-7-8-simulated-core-and-disbursement`, in progress, uncommitted, in another worktree):
  - `CoreBankingPort` has `createLoanAccount` and `findLoanAccount`, and the schedule function sits inside the simulated core adapter.
  - `ServiceName` grows to `core_banking | disbursement`, with `SIM_CORE_BANKING_MODE`.
  - Its design D9 and task 12.2 add `quote`. The shape is 4a's, and this slice takes it as it is (D4).
  - The quote is valued at today's date in Asia/Manila. 4a's Risks hand slice 3 the rule for an offer quoted on an earlier day; ADR-004 R5 settles it.
  - Its migration is `1796083200000-AddCoreSimSchema`.
- **ADR-004** (Accepted 2026-11-28) is the binding decision for G-1, G-12 and the offer rules. This design follows it.
- **Backoffice:** the case page (`apps/backoffice/app/(console)/cases/[id]/`) is read-only. The only Server Action pattern is `applications/new/actions.ts`. No confirmation dialog exists, and `packages/ui` has no Radix dialog package.

## Goals / Non-Goals

**Goals:**
- Six transition rows whose guards hold under concurrency. The guards that matter (maker-checker, authority) are also enforced by the database.
- One idempotency pattern reused for recommend, approver decision and acceptance.
- Offer figures that come only from the core, stored so slice 4b can compare the booked account against them.
- An e-signature port that slots into slice 2's fault switch the same way 4a's services do.

**Non-Goals:**
- A general idempotency ledger table.
- Configurable review reason codes (P1 is deferred for them; see S3-7).
- Escalation routing (A-16).
- Offer expiry or rejection.
- A quote preview before approval.
- A schedule with due dates on the offer; the account's dates come at booking.

## Decisions

### D1. Transition rows and their guards

| From | To | Actor | Guard (inside the move's transaction) |
|---|---|---|---|
| REFERRED | RECOMMENDED | loan officer | Recommendation valid (D2), case approvable for approve or counter-offer (S3-1) |
| RECOMMENDED | APPROVED | approver | Not the recommender; recommendation is approve or counter-offer; authority covers amount and grade (D3) |
| RECOMMENDED | DECLINED | approver | Not the recommender; reason code and note |
| RECOMMENDED | REFERRED | approver | Not the recommender; note |
| AUTO_APPROVED | OFFER_ACCEPTED | loan officer | Offer exists for the application; signature obtained (D5) |
| APPROVED | OFFER_ACCEPTED | loan officer | Same |

- **Where the work happens:** each action service validates the input, runs the pre-checks for fast, clear answers, then opens one transaction. In it, the service inserts its record (recommendation, approver decision or acceptance), calls `move()` with the expected version from the request, and the history entry follows.
- **Why the guards hold:** they read inside the same transaction, and the conditional update on `version` makes the read-then-write safe. A recommendation can only be added while the case is REFERRED. So once a case is RECOMMENDED, its current recommendation can't change without a version step, and that step would make the approver's move fail with `CONCURRENT_UPDATE`.
- **No row lock:** none is needed. That is the same reasoning as slice 2 D1.
- **Expected version:** every action body carries `version` (an integer), the version the page was rendered from.
- **History reasons** name what happened in staff words, for example:
  - "Recommended a counter-offer of ₱120,000.00 over 36 months. Reason: Affordability. Note: …"
  - "Approved ₱120,000.00 over 36 months, grade C, within authority ₱1,000,000.00 (A, B, C)."
  - "Offer accepted by the borrower, recorded by Paolo Tan. Simulated e-signature SIM-ES-…"
- **`changes` (before and after values):** the amount and tenor where they change, and the reference ids of the new record.

### D2. Recommendation (AIM-4)

- **Body:** `{ version, decision: 'approve' | 'counter_offer' | 'decline', amount?, tenorMonths?, reasonCode?, note? }`. Unknown fields are refused, as everywhere else.
- **Automated recommendation:** the decision record's `recommendedTerms`.
  - `approve` means exactly those terms. The amount and tenor must be absent from the body; the service copies them from the record.
  - With no recommended amount, `approve` is a 422.
- **Override:** `matches_automated` is true only for `approve`. For `counter_offer` and `decline` a reason code and a trimmed note of 1–1000 characters are required (A-17). A note on `approve` is allowed and stored.
- **Counter-offer bounds (S3-2):**
  - The amount is within the pinned product version's limits and at most the requested amount.
  - The tenor is within the product's tenor limits.
  - The terms are not equal to the recommended terms.
  - The limits come from the stored product version, as in slice 2.
- **Check order for approve and counter-offer:**
  1. Body validation, 422.
  2. Approvability, 409 `NOT_APPROVABLE`.
  3. "No recommended terms to approve", 422.

  So a bureau-outage case with income below the minimum answers `NOT_APPROVABLE`, since its real blocker is the missing grade.
- **Approvable (S3-1):** derived from the decision record. `approve` and `counter_offer` are refused with 409 `NOT_APPROVABLE` unless all of these hold:
  - The grade is not null. A bureau outage gives no score, so there is no rate to price with.
  - The KYC/AML result is available, so the sanctions screening ran.
  - Identity is verified.

  `decline` is always allowed. One function, `approvabilityOf(decisionRecord)`, returns either "approvable" or the reason with its detail text. D3 reuses it.
- **Reason codes:** `ReviewReasonCode` in `packages/core/src/api/` holds the five codes with their staff wording from the referral-recommendation spec. They're shared with the UI.
- **Storage:** see D8 for the `recommendations` table.

### D3. Approver decision and authority (AIM-5)

- **Body:** `{ version, decision: 'approve' | 'decline' | 'return', reasonCode?, note? }`.
  - Decline needs a reason code and a note.
  - Return needs a note.
  - Approve takes an optional note.
  - The approver can't send terms (S3-3).
  - A `reasonCode` is accepted only on a decline. On an approve or a return it is refused with 422 on `reasonCode` (settled during apply; the spec doesn't say).
- **Current recommendation:** the newest `recommendations` row for the application, read in the transaction.
  - **Newest** means the highest `sequence`. Each recommendation gets the next number per application (1, 2, 3 …) and `UNIQUE (application_id, sequence)` holds, like `case_events`.
  - Recommendations are added only from REFERRED under the version check, so two can never race for one number.
- **Order of checks** (the first failure answers):
  1. The role, via `@Access`.
  2. The case view.
  3. The version, else `CONCURRENT_UPDATE`.
  4. The status, else `INVALID_STATUS_TRANSITION`.

  The version is checked before the status, settled during apply after the code review. A request from a stale page, such as the loser of two concurrent decisions, is told to reload. That matches credit-approval › "Two approvers decide at the same time" and `ApplicationLifecycle.refusalForLostUpdate`. A request with the current version on the wrong status still gets `INVALID_STATUS_TRANSITION`. Recommendation (D2) and acceptance (D5) use the same order.
  5. Self: `approver_id === recommendation.recommender_id`, else 403 `SELF_APPROVAL_NOT_ALLOWED`. This applies to approve, decline and return.
  6. For approve only:
     - the recommendation is not `decline`, else 409 `NOT_APPROVABLE`;
     - `approvabilityOf` still holds, as defence in depth;
     - the authority covers the case, else 403 `AUTHORITY_EXCEEDED`.
- **Self before authority:** so a recommender with no authority gets the true reason.
- **Amount being approved (G-13):** the recommendation's amount, which is the counter-offer amount or the recommended amount it copied.
- **Grade:** the decision record's grade.
- **Covers:** `amount <= max_amount`, compared with the money helper (never as JS numbers), and `grade ∈ grades`. With no authority row, the answer is `AUTHORITY_EXCEEDED` with "You have no approval authority recorded."
- **Authority applied (G-23):** the approver decision row copies `authority_id`, `authority_max_amount` and `authority_grades` as read in the transaction. A later change to `approval_authorities` doesn't touch it.
- **Defence in depth in the database (D8; AGENTS.md: authority limits are enforced in the API and the database):**
  - **A BEFORE INSERT trigger on `approval_decisions`** refuses a row:
    - whose recommendation is not the application's newest recommendation, so a decision can never name a superseded one;
    - whose approver is that recommendation's recommender;
    - whose recommendation belongs to another application;
    - for an approve row, whose `grade` differs from the grade in the application's decision record;
    - for an approve row, whose `authority_id` is not the `approval_authorities` row of `NEW.approver_id`, or whose `authority_max_amount` and `authority_grades` differ from that row at insert time. The row is read with a plain SELECT. It takes no row lock, because a lock needs UPDATE privilege. `whitebank_app` keeps SELECT only on `approval_authorities`, and that grant must never be widened. Authorities change only by migration, so there is no concurrent writer to wait for. The function is not SECURITY DEFINER;
    - for an approve row, whose amount and tenor differ from the recommendation's.
  - **A CHECK** requires an approve row's amount to be within its stored limit and its grade among its stored grades.
  - **A foreign key** ties `authority_id` to `approval_authorities(id)`.

  So the database checks the approval against the authority on record, not only against the copy in the row.
- **For the UI:** `GET /api/applications/:id` gives an approver `viewerAuthority: { maxAmount, grades, covers, reason }`, computed by the same function. The page reflects it, and the API still decides on POST.
- **Alternatives considered:**
  - **The approver edits terms:** this adds a second override path and a second reason rule. Return covers the need.
  - **Authority on decline too:** declining reduces risk, and A-16 is about approval. It is not checked.

### D4. Offer from the core quote (AIM-6, G-1, G-12)

- **The port method, as slice 4a defines it** (4a design D9, `core-banking.port.ts`). This slice uses it unchanged:

  ```ts
  export interface LoanQuoteRequest {           // terms only: no tenant, key or references
    readonly principal: string;                 // "120000.00"
    readonly tenorMonths: number;
    readonly monthlyAddOnRatePercent: string;   // "1.6000"
    readonly processingFeeRatePercent: string;  // "2.0000"
  }
  export interface LoanQuote extends SimulatedResult {  // provider "Simulated core banking", reference "SIM-QT-" + 16 lowercase hex
    readonly principal: string;
    readonly tenorMonths: number;
    readonly monthlyAddOnRatePercent: string;
    readonly processingFeeRatePercent: string;
    readonly interest: string;
    readonly totalOfPayments: string;
    readonly processingFee: string;
    readonly valueDate: string;     // YYYY-MM-DD, today in Asia/Manila
    readonly maturityDate: string;
    readonly schedule: readonly ScheduleLine[];
  }
  quote(request: LoanQuoteRequest, options?: PortCallOptions): Promise<LoanQuote>;
  ```

  - The quote is stateless: no ledger and no idempotency key, because it creates nothing.
  - It uses the core's fault mode. In `timeout_after_commit` it behaves as a timeout, since there is nothing to commit.
  - A `ServiceRejectedError` (`INVALID_REQUEST`) can't happen for terms that passed this slice's validation. If one comes back, it is treated as an unexpected failure: 500 `INTERNAL_ERROR`, nothing stored.
- **Reading the instalments (ADR-004 R1):** lending reads, and never recomputes:
  - the regular instalment, `schedule[0].instalment` (the core makes lines 1 to n−1 equal, ADR-001 R5);
  - the final instalment, `schedule[n−1].instalment`;
  - the instalment count, `schedule.length`.

  The whole schedule is stored as returned, for 4b's comparison and a later disclosure.
- **An offer quoted on an earlier day (ADR-004 R5):** the money figures don't depend on the date, so the offer stays valid. The offer stores the quote's `valueDate` and `maturityDate` and the page shows "Quoted on <date>; due dates are fixed at booking". 4b compares money figures only.
- **Terms:**
  - An AUTO_APPROVED case offers the decision's `recommendedTerms` (G-12, S3-5). The amount is the lower of the request and the income-supported amount, and the tenor is the requested tenor.
  - An APPROVED case offers the approve row's amount and tenor.
  - The rate is `loan_product_grade_rates` for the pinned product version and the decision's grade.
  - The fee rate is the product's `processing_fee_rate`.
- **Flow (`POST /offer`):**
  1. Role and view checks.
  2. If an offer exists, return it with 200.
  3. Status must be AUTO_APPROVED or APPROVED, else 409 `OFFER_NOT_AVAILABLE`. With no terms (no recommended amount), also 409.
  4. Call `quote` through `ServiceCaller`, with the deadline and outside any transaction. If it is unavailable, answer 503 `DEPENDENCY_UNAVAILABLE` with the cause.
  5. Check that the quote echoes the principal, tenor and rates sent, and that `schedule.length` equals the tenor. On a mismatch, store nothing and answer 500. This is a sanity check, not a computation.
     - Amounts and rates are compared by value through the money helper (`toDecimal(a).equals(toDecimal(b))`), not as strings, because 4a's adapter normalises them ("1.6" → "1.6000").
  6. Insert the offer row. A unique violation on `application_id` means a concurrent prepare won: re-read and return its offer with 200.
- **No history entry:** preparing an offer is not a status change, and history entries are from→to moves (application-lifecycle spec). The offer row is append-only and records who prepared it, when, and the quote's reference and time. The acceptance history entry names the offer.
- **Why an explicit step (S3-4)** instead of quoting inside submit and approve, as §8a and §8b draw it:
  - A core outage must never fail or half-finish a decision.
  - One retry path serves both auto-approved and approved cases.
  - Slice 2's submit is left untouched.

  The cost is one extra click for the loan officer. This is recorded as a departure in the proposal.
- **Until 4a merges:** the offer service depends on `CORE_BANKING_PORT` and its `quote` only. No copy of the port is made on this branch. Groups 9 and 10 start once 4a is on `main` and this branch is rebased onto it. Unit tests can override the provider with a fake, and the e2e runs against 4a's simulated core.

### D5. Acceptance and the e-signature port (AIM-6)

- **Port** (`packages/contracts/src/e-signature.port.ts`):

  ```ts
  export const E_SIGNATURE_PORT = Symbol('ESignaturePort');
  export interface SignOfferRequest {
    readonly tenantId: string;
    readonly idempotencyKey: string;        // the acceptance's key
    readonly signerReference: string;       // applicant's SYN- customer reference, opaque to the service
    readonly documentReference: string;     // offer id
    readonly documentFingerprint: string;   // SHA-256 of the offer's figures
  }
  export interface OfferSignature extends SimulatedResult {  // provider "Simulated e-signature"
    readonly signatureReference: string;    // "SIM-ES-" + 12 upper-case hex
    readonly signedAt: string;
  }
  sign(request: SignOfferRequest, options?: PortCallOptions): Promise<OfferSignature>;
  ```

- **Adapter** (`apps/api/src/adapters/e-signature/`):
  - `signatureReference = "SIM-ES-" + first 12 hex of SHA-256(tenantId + idempotencyKey)`, in upper case. That makes it deterministic per key, with no state to lose on restart (S3-6).
  - `signedAt` is the call time.
  - It runs `applyFaultMode('e_signature')` first, like the bureau adapter.
  - **Fault modes:** normal, outage and timeout. §4 lists normal and outage for e-signature; timeout is added to match every other simulated service and AGENTS.md's "an outage or timeout". It is a superset of §4, not a conflict.
- **Body:** `{ version, borrowerAccepted: true }` with an `Idempotency-Key`.
- **Flow:**
  1. Key look-up (replay or 409).
  2. Role and view.
  3. The version matches, else `CONCURRENT_UPDATE` (version before status, as in D3).
  4. Status AUTO_APPROVED or APPROVED.
  5. The offer exists, else 409 `OFFER_NOT_AVAILABLE`.
  6. `sign` through `ServiceCaller`, with the deadline and outside any transaction. If it is unavailable, answer 503, with nothing stored and no history.
  7. One transaction: insert `offer_acceptances` and `move()` to OFFER_ACCEPTED, which appends history.
- **Losing a race after signing:** the move gets `CONCURRENT_UPDATE` and nothing is stored. The simulated signature is simply never referenced. A real provider would need a void call; this is listed as a limitation (Risks).
- **Retries:** a retry with the same key gets the same reference.

**Deadline helper (added during apply, group 9):** the offer and acceptance services call `callWithDeadline` (`packages/base/src/decisioning/port-deadline.ts`) rather than `ServiceCaller` itself. The helper was extracted from slice 2's `ServiceCaller`, which now delegates to it, so all port calls share one deadline and unavailable-cause mapping. Submit's behaviour and tests are unchanged.

### D6. One idempotency pattern for the three actions

- **What is stored:** each record table (`recommendations`, `approval_decisions`, `offer_acceptances`) stores `idempotency_key uuid UNIQUE`, `request_fingerprint` and the acting user.
- **Fingerprint:** SHA-256 of the canonical JSON of `{ applicationId, body }`, with amounts normalised to two decimals. So a key reused on another case is a different request, and gets 409.
- **Replay:** the same key, fingerprint and user returns 200, the stored record and the case as it is now, with `Idempotent-Replayed: true`.
- **Races:** the pre-check is for clear answers; the unique constraint is the real guard. On a unique violation, the service re-reads by key and answers replay or 409, exactly as `resolveConflict` does for submit.
- **Shared code:** the fingerprint and replay helpers move from `submit-application.service.ts` into `packages/base/src/idempotency/` so all four flows share them. This is a move, not a behavior change, and submit's tests must stay green.
- **Scope:** a key is scoped to its action. Reusing a recommend key on an approve is not detected, and does no harm, since each table has its own constraint.
- **Why not one ledger table:** it would mean a migration of submit's existing keys, and the per-table constraint already gives "at most one per key" where the record lives.

### D7. API surface and shared types

- **Controller:** four handlers on `ApplicationsController`, each with `@Access({ console: Backoffice, roles })` per the role-access table, `@IdempotencyKey()` where the spec requires it, and `ParseUUIDPipe` on `:id`. Responses:
  - recommendation, approval decision and acceptance: 200 with `{ case: ApplicationDetail }`;
  - offer: 201 when created, 200 when it already existed.
  - **A return is the one exception to the case-view filter on a response** (found by task 5.4). The return moves the case to REFERRED, which is outside the approver's view (A-28). Its 200 response therefore reads the updated case once without that filter: the approver held the case a moment ago, and the body adds only their own return. Any later read by the approver is refused as usual.
    - **A replay of the return** gets the unfiltered case only while that return is still the case's latest move. That means all of: the case is REFERRED, the newest approver decision is this return by this approver, and no newer recommendation exists. Otherwise the replay is answered through the normal filtered read, which is 403 `ROLE_NOT_ALLOWED` for a case outside the approver's view. The security review asked for this limit, so a saved key can't become a lasting read past A-28.
    - The console sends the approver back to the case list after a successful return.
- **Core types** (`packages/core/src/api/`):
  - `RecommendRequest`, `ApproverDecisionRequest` and `AcceptOfferRequest`.
  - `RecommendationView`, `ApproverDecisionView`, `OfferView` and `AcceptanceView`. Each carries `simulated` and `provider` where a service produced it, and amounts as decimal strings.
  - `ViewerAuthorityView`.
  - `CaseActions`: the actions the API would accept now for this viewer (`recommend`, `decide`, `prepareOffer`, `acceptOffer`), so the console shows only what the API allows.
- **`ApplicationDetail`** gains `recommendations` (newest first), `approverDecisions`, `offer`, `acceptance`, `viewerAuthority` (approver only) and `actions`.
  - It also gains `pricing: { monthlyAddOnRatePercent, processingFeeRatePercent } | null`, added during apply. These are the pinned product's stored rate for the case's grade and its processing fee rate. The value is null without a grade, and nothing is computed (ADR-001 R7).
  - Why: the approver's confirmation must read "…, grade C, 1.6% a month?" (credit-approval › "Approval confirmation"), and no offer exists yet at RECOMMENDED.
- **Problem codes:**
  - `AUTHORITY_EXCEEDED` 403 "Above your approval authority";
  - `SELF_APPROVAL_NOT_ALLOWED` 403 "You can't decide your own recommendation";
  - `NOT_APPROVABLE` 409 "This case can't be approved";
  - `OFFER_NOT_AVAILABLE` 409 "No offer is available for this case".

  Each gets a `DomainError` subclass. `DEPENDENCY_UNAVAILABLE` (503) is reused, with the service and cause in `detail`.

### D8. Data model (one new migration)

All four tables carry `tenant_id` and use `forbid_update_delete()` (BEFORE UPDATE OR DELETE). `whitebank_app` gets INSERT and SELECT only. Amounts are `numeric(15,2)` and rates `numeric(7,4)` (ADR-001 R1). The test harness adds the tables to its truncate list.

| Table | Key columns | Constraints |
|---|---|---|
| `recommendations` | `application_id`, `sequence` (UNIQUE with `application_id`), `recommender_id`, `decision`, `amount`, `tenor_months`, `matches_automated`, `reason_code`, `note`, `idempotency_key`, `request_fingerprint`, `created_at` | `decision IN (…)`. Decline has no terms, the others have both. `matches_automated OR (reason_code IS NOT NULL AND note IS NOT NULL)`. `reason_code IN (the five codes)`. `char_length(note) <= 1000`. Unique key |
| `approval_decisions` | `application_id`, `recommendation_id`, `approver_id`, `decision`, `amount`, `tenor_months`, `grade`, `authority_id` (FK `approval_authorities`), `authority_max_amount`, `authority_grades`, `reason_code`, `note`, key, fingerprint, `created_at` | `decision IN ('approve','decline','return')`. Approve requires the terms, the grade and the authority columns, with `amount <= authority_max_amount AND grade = ANY(authority_grades)`. Decline requires the reason code and note; return requires the note. Unique key. BEFORE INSERT trigger (D3): the recommendation is the application's newest; approver ≠ its recommender; same application. For approve rows: the grade equals the decision record's; the authority is the approver's row and equals it at insert time; the terms equal the recommendation's |
| `offers` | `application_id` (unique), `basis` (`recommended_terms` or `approved_terms`), `approval_decision_id`, `amount`, `tenor_months`, `grade`, the two rates, `interest`, `total_of_payments`, `processing_fee`, `regular_instalment`, `final_instalment`, `instalment_count`, `value_date`, `maturity_date`, `schedule` (jsonb, as returned), `quote_provider`, `quote_reference`, `simulated` (CHECK true), `prepared_by`, `created_at` | One per application. `instalment_count = tenor_months`. `UNIQUE (id, application_id)`, the target of the acceptance's composite FK. BEFORE INSERT trigger on the terms: for `approved_terms`, `approval_decision_id` is an approve row of the same application with the same amount and tenor; for `recommended_terms`, the decision record's outcome is AUTO_APPROVED and the amount and tenor equal its `evaluation.recommendedTerms`. The grade equals the decision record's grade. The add-on rate equals the pinned product's rate for that grade, and the processing fee rate equals the pinned product's |
| `offer_acceptances` | `application_id` (unique), `offer_id` (unique), `recorded_by`, `borrower_accepted` (CHECK true), `signature_reference`, `signature_provider`, `signed_at`, `simulated` (CHECK true), key, fingerprint, `created_at` | One per application and per offer. Unique key. Composite FK `(offer_id, application_id)` → `offers (id, application_id)`, so an acceptance can't name another case's offer |

No index beyond the uniques and the `application_id` foreign keys: every read is by application.

### D9. Staff console

- **Panels** are added to `CaseDetailView`, each shown only when `actions` or the case data calls for it:
  - **`RecommendationPanel`** (loan officer, REFERRED):
    - the automated recommendation and a radio for approve, counter-offer or decline;
    - for a counter-offer, amount and tenor fields prefilled with the recommended terms;
    - the reason code and note, required when the choice is an override;
    - the history of earlier recommendations.
  - **`ApproverPanel`** (approver, RECOMMENDED): the recommendation, the "differs from the automated recommendation" line, "Your authority …", whether it covers the case, and Approve, Decline and Return.
  - **`OfferPanel`** (AUTO_APPROVED or APPROVED, plus read-only from OFFER_ACCEPTED): "Prepare offer", the figures from `OfferFigures` with a `SimulatedBadge` and "Quoted by core banking", the difference from the request, and "Record acceptance and e-signature".
  - **`AcceptanceSummary`:** the signature reference with a `SimulatedBadge`.
  - **Read-only Review section** (added during apply, task 7.4): every viewer sees the recommendations and approver decisions once the action panels are gone, for example the loan officer after sending a recommendation. It lists them newest first, with the authority applied on approvals, and doesn't repeat what an open panel already shows.
- **Built with React state and Zod, not react-hook-form:** the panels use controlled React state and Zod. `apps/backoffice` has no react-hook-form dependency, and adding one needs the product owner's approval. The panels stay in `apps/backoffice` because they are specific to the staff console.
- **Confirmation:** `ConfirmDialog` in `packages/ui` is built on the native `<dialog>` element (`showModal()`), so it brings focus trap, Esc and the backdrop without a new dependency. It is used for recommend, approve, decline, return and accept.
- **Server Actions** in `apps/backoffice/app/(console)/cases/[id]/actions.ts` follow `applications/new/actions.ts`:
  - the key is generated when the page is rendered and travels as a hidden field, so a double submit reuses it;
  - the actions call the API with the bearer token;
  - they map problem details to field errors or a page message, then `revalidatePath`.
- **Messages:**
  - `CONCURRENT_UPDATE` → "This case was changed by someone else. Reload the case to see its current state."
  - `DEPENDENCY_UNAVAILABLE` → the API's detail.
  - `AUTHORITY_EXCEEDED`, `SELF_APPROVAL_NOT_ALLOWED` and `NOT_APPROVABLE` → the API's detail.
- **Status labels** for RECOMMENDED, APPROVED, DECLINED and OFFER_ACCEPTED already exist in `APPLICATION_STATUS_LABELS`.

### D10. Coordinating with slice 4a

- **Merge order:** 4a first, then this branch rebases on `main`.
- **What 4a contains:** `quote` as in D4 (4a design D9, task 12.2). Group 9 checks that the merged shape is still D4's. If 4a changes it before merging, group 9 adapts the mapping only. If the change would alter a figure the spec shows, it stops and asks.
- **Migration:**
  - Timestamp: later than 4a's `1796083200000-AddCoreSimSchema`.
  - Registration: 4a's design D1 records that the repo's guard hook blocks agents from editing `packages/base/src/migrations/index.ts`. If it does, the human adds the one registration line, and the task says so.
- **Shared files** (the G-7 lesson):

  | File | 4a | This slice | After rebase |
  |---|---|---|---|
  | `packages/contracts/src/service-unavailable.error.ts` | adds `core_banking`, `disbursement` | adds `e_signature` | one union with all five |
  | `packages/contracts/src/index.ts` | exports core and disbursement ports | exports the e-signature port | both |
  | `apps/api/src/adapters/simulated-service-faults.ts` | core modes incl. `timeout_after_commit` | `e_signature` with the three modes | one fault switch |
  | `apps/api/src/config/app-config.ts`, `.env.example`, Compose | `SIM_CORE_BANKING_MODE`, `SIM_DISBURSEMENT_MODE` | `SIM_E_SIGNATURE_MODE` | all |
  | `simulated-services.module.ts` | core and disbursement providers | e-signature provider | all |

- **Specs:**
  - E-signature's behavior and fault mode live in their own capability, `simulated-e-signature`, the pattern 4a uses for core banking and disbursement.
  - **No `simulated-services` delta.** This was settled after 4a merged. 4a's final text scopes the two fault-mode requirements to the credit bureau and KYC/AML, and puts core banking's fourth mode in a requirement of its own ("Core banking has a fourth fault mode"). E-signature's fault mode is fully defined in `simulated-e-signature`, so `simulated-services` needs no change. The earlier plan to copy 4a's text and add e-signature clauses was dropped.
  - If 4a ever archives after this change, its delta must be rebased onto this text instead.

### Assumptions (carried to the design notes; final numbers per G-20)

- **S3-1 Approvable cases (confirmed by the product owner, 2026-11-28):**
  - **Assumption:** only a case with a grade, a verified identity and a completed sanctions screening can be recommended or approved for an offer. Cases referred for an unavailable bureau or KYC/AML service, or an unverified identity, can only be declined in this release.
  - **Why:** without a grade there is no rate. Without screening, approving breaks P3 and A-26's "never approve on missing data".
  - **If wrong:** add a re-check action (with AIM-14) that re-runs the missing service and re-decides.
- **S3-2 Counter-offer bounds:**
  - **Assumption:** a counter-offer stays within the product's limits, is never above the requested amount, and differs from the recommended terms.
  - **Why:** offering more than asked is not a counter-offer.
  - **If wrong:** drop the "not above requested" rule.
- **S3-3 Approver doesn't edit terms:**
  - **Assumption:** the approver approves the recommendation as it stands, declines or returns it. Decline and return are not authority-checked.
  - **If wrong:** add an approver counter-offer, with its own override reason.
- **S3-4 Offer is an explicit step:**
  - **Assumption:** the loan officer prepares the offer after approval; one per application; no expiry.
  - **If wrong:** quote automatically after the move commits, and keep the step as the retry.
- **S3-5 Auto-approved offer terms (G-12): a product owner decision, not an assumption.** The decision is recorded in ADR-004 R4, 2026-11-28.
  - **Decision:** the offer carries the recommended terms (the requested tenor, and the lower of the request and the income-supported amount), and shows the difference.
  - **Departure:** the architecture recommended referring when the terms differ. The product owner chose otherwise, because an auto-approved case has no referral trigger and its recommended amount never exceeds what verified income supports.
  - **If reversed:** refer the case when the terms differ. That changes automated-decision.
- **S3-6 Simulated signature:**
  - **Assumption:** the borrower signs in the branch, the officer records it, and the reference is deterministic per key with no ledger. There is no decline-to-sign path.
  - **If wrong:** add a signature ledger and a void call.
- **S3-8 Where the recommendation rules are enforced:**
  - **What:** approvability (S3-1) and the counter-offer bounds (S3-2) are enforced by the service. The database enforces only the shape of a recommendation: the decision values, terms present or absent, and the override reason with its note.
  - **Why:** this matches §9, which puts the override reason as a "guard on recommend" with no database column. The money-and-authority rules that follow (approval, offer) are enforced by both the service and the database.
  - **If wrong:** add a trigger on `recommendations` that reads the decision record and the product limits.
- **S3-7 Review reason codes are fixed in code:**
  - **Assumption:** five codes, shared by recommendations and approver declines.
  - **If wrong:** move them into a versioned configuration row (P1).

## Risks / Trade-offs

- **[Risk] 4a isn't merged, or its `quote` differs from D4, when the offer group is reached.** → The offer code depends only on the port interface and is tested with a fake. Task 9.1 checks the real shape and stops if it differs. Groups 1–8 don't depend on 4a.
- **[Risk] Merge conflicts on the shared simulated-service files (G-7 again).** → D10's table is the checklist. The rebase task runs both slices' fault-mode tests.
- **[Risk] Outage-referred cases become decline-only (S3-1),** which may surprise in the bureau-outage demo. → The `NOT_APPROVABLE` detail says why and what to do. The assumption is written down; the re-check is the fix if the product owner wants one.
- **[Trade-off, confirmed by the product owner 2026-11-28] Preparing an offer writes no history entry.** AGENTS.md says every state change appends one. → The offer is not a status change, and history entries are from→to moves (application-lifecycle spec). The offer row is append-only, with the preparer, the time and the quote reference, and the acceptance entry names the offer. The product owner accepted this reading with the slice 3 recommendations. The security-reviewer still checks it.
- **[Risk] Database triggers that read other tables add coupling.** The approval and offer triggers read `recommendations`, `approval_authorities`, `decision_records` and `loan_product_grade_rates`. → The tables they read are append-only or immutable, except `approval_authorities`, which changes only by migration and which the API login can only SELECT. Each trigger has a DB-spec scenario that inserts a bad row directly.
- **[Departure] S3-1 narrows what a person can do with an outage referral.** A-26 says "a referral leaves the decision to a person". Here that person can only decline a case the bureau or KYC/AML couldn't assess, and §6 lists no such guard. → Recorded as a departure in the proposal and confirmed by the product owner on 2026-11-28 with the slice 3 recommendations. The re-check (with AIM-14) is the way back.
- **[Trade-off] The approver's confirmation shows the rate, not the instalment.** → A quote preview would need a second core call per case. Recorded as a departure.
- **[Limitation] A signature produced before a lost race is never voided.** → Harmless with the simulation. A real provider needs a void call (S3-6).
- **[Limitation] Test-only fixtures:** an approver limited to grades A and B, and Paolo Tan's role change, are made by the test harness through the owner login, not seeded.

## Migration Plan

- One forward migration, timestamped after 4a's `1796083200000-AddCoreSimSchema` (and so after `1795996800000-ApplicationsWriteGuards`).
- No data backfill, since no case is past REFERRED or AUTO_APPROVED yet.
- Rollback is the migration's `down`, which drops the four tables, the trigger and the function. No applied migration is edited.
