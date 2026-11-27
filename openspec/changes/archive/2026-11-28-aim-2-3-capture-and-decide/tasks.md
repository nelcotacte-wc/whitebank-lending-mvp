# Tasks: AIM-2 + AIM-3 Capture an application and decide it automatically

**Dependencies:** none are added. If a task finds it needs a package that isn't installed, stop and ask the product owner before adding it. Internal `workspace:*` links between our own packages (base → contracts) are not new dependencies.

**Scenario references** use the spec folder and scenario name, for example loan-applications › "Same request sent twice".

**Agents:** the tag in brackets names the agent that owns each group. The last task of each group is the qa-tester's: tests written from the listed Scenarios only, before the next group starts.

**Commits:** one commit per layer, each with one ticket key. Groups 1–3 and the AIM-2 parts of 6, 7 and 8 are `[AIM-2]`; groups 4–5 and the decision parts are `[AIM-3]`. The human makes every commit.

## 1. Shared contracts: packages/core and packages/contracts [backend-dev]

- [x] 1.1 In `packages/core/src/api/`, add `application-status.ts`: `ApplicationStatus` (13 values), `APPLICATION_STATUS_LABELS` ("Auto-approved", "Referred for review", "Auto-declined", …), `OPEN_APPLICATION_STATUSES` and `isApplicationStatus`. Export them from `@whitebank-lending-mvp/core/api`. Verify: a unit test asserts 13 statuses, each with a label, and the open set excludes exactly AUTO_DECLINED, DECLINED, BOOKED and DISBURSED.
- [x] 1.2 Add the problem codes `DUPLICATE_OPEN_APPLICATION`, `IDEMPOTENCY_KEY_REUSED`, `INVALID_STATUS_TRANSITION` and `CONCURRENT_UPDATE` (all 409) with titles. Add their `DomainError` subclasses in `packages/core/src/errors/`, and an optional extension field on `ProblemDetails` for `openApplicationId` (design D9). Verify: the existing problem-codes test passes, with every new code having a status, a title and a `/problems/<kebab>` type, and the filter test covers one 409.
- [x] 1.3 Add `packages/core/src/api/applications.ts` with the framework-free types in design D7:
  - `ApplicationFormOptions`, `SubmitApplicationRequest`, `ApplicationSummary`, `ApplicationDetail`, `DecisionView`, `ReplayResult`, `CaseEventView`.
  - `ReasonCode` with `REASON_TEXT` templates, and a `formatPercent` helper (half-up, one decimal, trailing ".0" dropped).
  - `ConsentType` with `CONSENT_TEXT_VERSIONS`.
  - The new `INPUT_MESSAGES` strings from the loan-applications spec.

  Extend `ConsoleHome` with `available`. Verify:
  - The existing subpath test still finds no Nest, TypeORM or Next imports.
  - Unit tests render every reason code with sample parameters ("Debt-to-income 43% is above 40%.", "Thin credit bureau file: 1 trade line.", "Score 612 is in the referral band (600–699).").
  - `formatPercent` gives "14.1%" for 0.141176 and "43%" for 0.43.
- [x] 1.4 Add `@IdempotencyKey()` in `packages/core/src/http/idempotency-key.decorator.ts` (design D7) and export it from core. It reads the `Idempotency-Key` header, requires a UUID, and otherwise raises `ValidationFailedError` with field "Idempotency-Key". Verify: unit tests cover a missing header, a non-UUID value and a valid UUID.
- [x] 1.5 In `packages/contracts/src/`, add `credit-bureau.port.ts` and `kyc-aml.port.ts`: request and result types (with `simulated: true`, `provider`, `reference`), `ServiceUnavailableError` with `cause: 'outage' | 'timeout'`, and the injection tokens. Export them from the index and update the package README. Add `"@whitebank-lending-mvp/contracts": "workspace:*"` to `packages/base` and `apps/api` (internal links only) and run `pnpm install`. Verify: `pnpm --filter @whitebank-lending-mvp/contracts build typecheck` pass, a type test shows a result without `simulated: true` does not compile, and `git diff pnpm-lock.yaml` shows only the two workspace links.
- [x] 1.6 [qa-tester] Write tests for application-lifecycle › "Every status has a staff label" (core part: every status maps to its label). Verify: the core test suite passes.

## 2. Database: migration, entities and scorecard v1 [backend-dev]

- [x] 2.1 Write migration `AddApplicationsAndDecisions` per design D3:
  - Tables: `scorecards`, `applications` (with `application_reference_seq` from 1001), `application_consents`, `case_events`, `decision_records`.
  - CHECKs, unique keys and the partial unique index `applications_one_open_per_applicant`.
  - The `forbid_update_delete` triggers on `scorecards`, `application_consents`, `case_events` and `decision_records`.
  - Grants to `whitebank_app`, including the column-level `UPDATE (status, version, updated_at)` on `applications` and sequence USAGE.
  - A `down` that reverses everything.

  Verify: migrations run up and down cleanly on `whitebank_test`, and the AIM-1 migrations are untouched (`git diff` shows no change under the two existing migration files).
- [x] 2.2 Add the `scorecards` module: entity, `ScorecardDefinition` type (design D4) and a repository method `newestForProduct(productId)`. Add `SEED_IDS.scorecardV1` and `SEED_SCORECARD_V1`, and insert it in `runSeed` with `ON CONFLICT DO NOTHING`. Add the new tables to the test harness's truncate list, children first. Verify: `pnpm --filter @whitebank-lending-mvp/base typecheck build`, and the existing seed tests stay green.
- [x] 2.3 Add the entities for `applications`, `application_consents`, `case_events` and `decision_records`. Money columns use the core `numeric` transformer, and repository methods are named for their intent. No entity exposes a save path for history or decision records other than insert. Verify: base typecheck and build pass.
- [x] 2.4 [qa-tester] Write DB tests. Verify these pass:
  - seed-data › "Scorecard v1 content" (exact points and decimal-string boundaries)
  - seed-data › "Tenant id on every record" (now including scorecards)
  - seed-data › "Editing scorecard v1 is refused"
  - seed-data › "The API's database login cannot change published versions" (extended to scorecards: update, delete and truncate as `whitebank_app`)
  - seed-data › "Record without a tenant is refused", "Editing rule set v1 is refused" and "Deleting the product version is refused", still green
  - AIM-1's "Second run is a no-op", extended to the scorecard row
  - application-lifecycle › "Unknown status is refused by the database"
  - application-lifecycle › "Editing a history entry is refused", "Deleting a history entry is refused" and "The API's database login cannot change history"
  - automated-decision › "Editing a decision record is refused", "The API's database login cannot change decision records" and "Second decision record for one application is refused"
  - The decision record CHECK refuses AUTO_APPROVED with reasons and REFERRED with none (automated-decision › "No decline or referral without a reason", database part)

## 3. Application lifecycle: transition table, transition function, history [backend-dev]

- [x] 3.1 Add `packages/base/src/application-lifecycle/transitions.ts` with `APPLICATION_TRANSITIONS` (the five rows) and the optional `guard` hook type, and put the planned lifecycle table from design D1 in the module README. Verify: a unit test asserts the table equals the spec's five rows exactly.
- [x] 3.2 Implement `ApplicationLifecycle.create` and `.move` per design D1, using the caller's `EntityManager`: table lookup, actor check (staff role set or system), guard, conditional UPDATE on status and version, re-read to tell `INVALID_STATUS_TRANSITION` from `CONCURRENT_UPDATE`, and the `case_events` insert with the next sequence, the reason and before/after `changes`. Verify: tests in 3.3.
- [x] 3.3 [qa-tester] Write DB tests for the lifecycle. Verify these pass:
  - application-lifecycle › "The transition table for this release"
  - "A move that skips the lifecycle is refused"
  - "A move planned for a later release is refused for now"
  - "A finished application cannot be decided again"
  - "Staff user cannot make an automated-decision move"
  - "Wrong staff role cannot create an application"
  - "Two moves from the same version" (two concurrent transactions with `Promise.all`)
  - "Move from a stale version"
  - "History write failure rolls back the move" (force the event insert to fail inside the transaction)
  - "Refused move leaves no history"

## 4. Decision engine, pure and replayable [backend-dev]

- [x] 4.1 Add `packages/base/src/decisioning/engine/` per design D5: `DecisionInput` and `DecisionResult` types, derived values through the core money helper (`MoneyDecimal`, `toDecimal`; never decimal.js directly, ADR-001 R2), knockouts with "not evaluated", scorecard points and grade, decline band, triggers including the two unavailable triggers, outcome, recommended terms, `ENGINE_VERSION = 'engine-v1'`, and a `replay(record, ruleSet, scorecard, product)` that calls the same `decide` and returns `ReplayResult` with `differences`. No Nest, TypeORM, decimal.js or I/O imports. Verify: a lint rule or test confirms the folder imports none of them.
- [x] 4.2 [qa-tester] Write table-driven unit tests for the engine. Verify these pass:
  - automated-decision › "F1, Maria Santos is auto-approved", "F2, Joel Reyes is referred" and "Outcome for each seeded applicant" (engine level, with the bureau and KYC/AML fixture values)
  - "Sanctions match declines without a score", "Age outside 21 to 65", "Existing default on the bureau report" and "Several knockouts fail"
  - "Maria Santos's score breakdown" and "Grade cut-offs"
  - "Score in the decline band" (score 577) and "Band boundaries" (band function: 599, 600, 699, 700)
  - "Debt-to-income above 40%" and "Debt-to-income of exactly 40% is not a trigger"
  - "Income difference of exactly 15% is not a trigger", plus 57500.01 → trigger
  - "Amount on the auto-approval limit" (300000.00 and 300000.01)
  - "No decline or referral without a reason" (every outcome in the table and the unavailable combinations)
  - "Joel Reyes's recommended terms", "Requested amount is lower than the income allows" and "Income too low for the product minimum"
  - "Bureau outage refers a clean applicant", "Bureau outage still declines a sanctions match" and "KYC/AML outage blocks approval" (engine level, `Unavailable` inputs)
  - "Replay reports differences" (a tampered stored outcome lists the differing fields), and replay of an unknown engine version reports "cannot replay", not a match

## 5. Simulated credit bureau and KYC/AML [backend-dev]

- [x] 5.1 Add `apps/api/src/adapters/credit-bureau/` and `apps/api/src/adapters/kyc-aml/`: the simulated adapters implementing the ports, fixtures keyed by customer reference (simulated-services spec tables, synthetic references), and the "none" report for an unknown applicant. Add `SimulatedServiceFaults` (in-memory, modes per service, `setMode` for tests). Outage throws at once; timeout waits on the abort signal. Verify: no file under `apps/api/src/adapters/` imports an HTTP client (a test greps the folder).
- [x] 5.2 Add `ServiceCaller` in `packages/base/src/decisioning/`: runs both ports in parallel, each with `AbortSignal.timeout`, and maps an abort or `ServiceUnavailableError` to `Unavailable(cause)`. Verify: unit tests with fake ports cover available, outage, timeout and both failing, and the worst case takes about one timeout.
- [x] 5.3 Extend `apps/api/src/config/app-config.ts` with `SIM_CREDIT_BUREAU_MODE`, `SIM_KYC_AML_MODE` (default `normal`) and `SIM_SERVICE_TIMEOUT_MS` (100–10000, default 3000). Errors name the variable, never the value. Verify: unit tests in 5.5.
- [x] 5.4 [implementer] Add the three variables, with their defaults and a comment, to `.env.example` and to the Compose `api` service environment. Add a README section "Simulated services and fault modes" (what each mode does, how to start the stack with an outage, and that AIM-9 adds the console control). Verify: `docker compose config` shows the variables on `api`, and `docker compose up` with `SIM_CREDIT_BUREAU_MODE=outage` starts the API.
- [x] 5.5 [qa-tester] Write tests. Verify these pass:
  - simulated-services › "Reports for the seeded applicants", "Same answer every time", "Applicant without a report", "Ramon Cruz matches the simulated sanctions list" and "Other seeded applicants are clear" (adapter unit tests)
  - "Unknown fault mode" and "Timeout out of range" (config unit tests; the message names the variable and contains no value)
  - "Default mode" (config with nothing set gives normal, normal and 3000)
  - local-stack's existing configuration tests stay green

## 6. Applications: submit, decide, list, read, replay [backend-dev]

- [x] 6.1 Add the `applications` module in packages/base:
  - DTOs (design D7); the controller uses core's `@IdempotencyKey()` from 1.4.
  - The submit service following design D2: validate; key lookup and fingerprint; load the newest product, rule set and scorecard; check limits; pre-check duplicates; compute age in Asia/Manila from the `Clock`; call `ServiceCaller`; `decide`.
  - One transaction that creates the case, records the consents, moves DRAFT → SUBMITTED, inserts the decision record and moves SUBMITTED → outcome.
  - One `resolveConflict(key)` path for the duplicate pre-check hit and for both constraint violations: look the key up again; a match answers as a replay (200, or 409 `IDEMPOTENCY_KEY_REUSED` if the user or fingerprint differs); only no match is `DUPLICATE_OPEN_APPLICATION` (design D2).

  Verify: tests in 6.6.
- [x] 6.2 Add `case-views.ts` (`CASE_VIEWS`, design D8), the list query (newest first, capped at 200) and the single-case read with the 404/403 rules. Map entities to `ApplicationDetail` (history newest first, decision view with reason texts and simulated labels) and to `ApplicationSummary`. Add the replay service, which loads the stored versions by id. Verify: tests in 6.6.
- [x] 6.3 In `apps/api/src/applications/`, add the controllers for the five endpoints in the role-access table, with `@Access` and Swagger annotations. `POST` answers 201, or 200 with `Idempotent-Replayed: true`. Register the adapters for the port tokens and the new modules in `AppModule`. Verify: the API starts and the route audit passes.
- [x] 6.4 Map history rows to `CaseEventView` per design D7: system rows get "System (automated decision)" with role label "System"; staff rows get the display name and `ROLE_LABELS[role]`. Verify: covered by "Created and decided application has three entries in order" in 6.6.
- [x] 6.5 Update `ConsoleHomeService`: remove "case-list" from `UPCOMING_FEATURES`, and return `available` per role ("Case list" for staff roles, "New application" for the loan officer). Update the README with the new endpoints, the persona inputs and outcomes from the automated-decision spec, and what is simulated. Verify: the existing landing tests are updated, and the README table matches the spec table.
- [x] 6.6 [qa-tester] Write API e2e tests. Verify these pass:
  - loan-applications › "Maria Santos's application is submitted"
  - "Case survives a reload" (read again from a fresh app instance on the same database)
  - "The case pins the versions it was decided with"
  - "Only a loan officer can submit"
  - "Amount below the minimum", "Amount above the maximum", "Amounts on the limits are accepted", "Tenor outside 6 to 36 months" and "Amount sent as a number or with three decimals"
  - "Missing declared income", "Unknown applicant", "Zero verified income" and "Client tries to set the status"
  - "One consent missing" and "Consents are recorded"
  - "Missing idempotency key", "Same request sent twice", "Same key, different request" and "Same key sent twice at the same time" (run at least 20 parallel pairs; every pair names one case and none gets `DUPLICATE_OPEN_APPLICATION`)
  - A 409 duplicate writes no log line containing the applicant's name (design D7, "No personal data in logs")
  - "Second application while one is open", "New application after an auto-decline" and "Two applications for one applicant at the same time"
  - "Form choices for the loan officer" and "Approver cannot load the form's choices"
  - "Loan officer's case list", "Approver's case list has nothing to act on yet" (API part), "Approver opens a case outside her view" (API part), "Unknown or malformed case id" and "Tenant administrator cannot list cases"
  - application-lifecycle › "Created and decided application has three entries in order"
  - automated-decision › "F1, Maria Santos is auto-approved", "F2, Joel Reyes is referred" and "Outcome for each seeded applicant" (through the API)
  - automated-decision › "Income difference of exactly 15% is not a trigger" and "Amount on the auto-approval limit" (through the API)
  - automated-decision › "Bureau outage refers a clean applicant", "Bureau timeout behaves like an outage" (`SIM_SERVICE_TIMEOUT_MS=200`), "Bureau outage still declines a sanctions match" and "KYC/AML outage blocks approval" (through `SimulatedServiceFaults`)
  - automated-decision › "Decision record content" (API part), "Replay matches the stored decision", "Replay uses the versions the decision used" (owner login inserts scorecard v2), "Replay of an outage decision" and "Replay is refused to a role that cannot see the case"
  - simulated-services › "Labels in the API and the decision record", "Bureau in outage", "KYC/AML in timeout" and "Default mode" (through the API)
  - role-access › "Every role against every endpoint" (table extended with the five rows), plus the route audit test still passing

## 7. Shared UI components: packages/ui [frontend-dev]

- [x] 7.1 Add `ApplicationForm` and `application-form-schema.ts` in `packages/ui/src/components/` (design D9, following `sign-in-form.tsx`):
  - Props: options, idempotency key (hidden field), Server Action and initial state.
  - A react-hook-form + Zod schema built from the options' limits.
  - Native select and checkboxes, the three consent texts and their versions.
  - Field errors from the action state shown next to their fields with values kept, a form-level duplicate alert with a link to the open case, and "Submit application" disabled while pending with "Running checks…".

  No package is added to any manifest. Verify: Vitest tests in 7.3, and `git diff` shows no `package.json` change other than the two `workspace:*` links from 1.5.
- [x] 7.2 Add `StatusPill`, `SimulatedBadge`, `OutcomeBanner`, `ReasonList`, `RuleResultList`, `ScoreBreakdown`, `HistoryTimeline` and `Money` (design D9), styled with the existing tokens and primitives, with no fixed widths that break at 360 px. Verify: Vitest render tests for each. `Money` formats "189119.88" as "₱189,119.88" and "5253.45" exactly, and `StatusPill` shows the label for every status.
- [x] 7.3 [qa-tester] Write component tests. Verify the ui suite passes, including:
  - application-lifecycle › "Every status has a staff label" (UI part), and the history entry layout used by "History at phone width"
  - `ApplicationForm` (component level): loan-applications › "Double-click on Submit" (button disabled while pending, one action call), "Out-of-limit amount in the form", "Duplicate shown in the form" and "Form at phone width"

## 8. Staff console pages: apps/backoffice [frontend-dev]

- [x] 8.1 Extend `lib/api-client.ts` with the five calls and their Zod response schemas, reusing `ApiProblem`, including the duplicate problem's `openApplicationId`. Render `available` links on the landing view. Verify: api-client unit tests cover a 201, a 200 replay, a 422 with field errors, a 409 duplicate and a 403.
- [x] 8.2 Add `applications/new/page.tsx` and `actions.ts`:
  - The page loads the form options and generates the idempotency key with `crypto.randomUUID()` on the server.
  - It renders `ApplicationForm` from packages/ui. No react-hook-form import in apps/backoffice.
  - The Server Action forwards the key, redirects to `/cases/<id>` on 201 or 200, and returns 422 field errors and the 409 duplicate (with `openApplicationId`) as form state.
  - Roles other than loan officer get the not-allowed view.

  Verify: tests in 8.5.
- [x] 8.3 Add `cases/page.tsx`: a table at desktop width and cards below 768 px (640 px before the design review), newest first, with reference, applicant, amount and tenor, status pill, grade and first reason. The empty state explains which stage brings cases to the role. Verify: tests in 8.5.
- [x] 8.4 Add `cases/[id]/page.tsx`:
  - Header facts and the outcome banner.
  - Request and income, and consents.
  - Decision summary: score and grade or "Not scored", reasons, rule results, score breakdown, recommended terms, versions, and service results with `SimulatedBadge`.
  - The decision record section, with a "Run replay check" link (`?replay=1`) that shows the replay result.
  - The history timeline.
  - The not-allowed view on 403 and `ErrorView` otherwise.

  Verify: tests in 8.5.
- [x] 8.5 [qa-tester] Write console tests (Vitest + Testing Library). Verify these pass:
  - loan-applications › "Double-click on Submit" (page level: the same key is sent both times and one redirect follows), "Out-of-limit amount in the form" and "Duplicate shown in the form" (action-to-form wiring), "Other roles do not get the form"
  - "Approver's case list has nothing to act on yet" (UI part) and "Approver opens a case outside her view" (UI part)
  - "Referred case page", "Case page at phone width" and "Landing page leads to the cases"
  - "Consents are recorded" (UI part: three consents with text version, time, "branch-assisted" and "Recorded by Paolo Tan")
  - "Case survives a reload" (UI part: rendering the case page twice from the same API data shows the same reference, amounts, status, decision and history)
  - application-lifecycle › "History on the case page" and "History at phone width"
  - automated-decision › "Joel Reyes's reasons read plainly", "Decision record content" (UI part), "Auto-declined case page" and "Replay result on the case page"
  - simulated-services › "Labels on the case page"

## 9. Integration checks and item records

- [x] 9.1 [implementer] With the Compose `postgres` running, run `pnpm build`, `pnpm lint`, `pnpm typecheck` and `pnpm test` from the root. Verify: each exits 0.
- [x] 9.2 [implementer] Clean-copy Compose run: `docker compose up` from a fresh clone, sign in as Paolo Tan, submit F1 (Maria) and F2 (Joel) with the README inputs, open both case pages and the decision records, and run the replay check. Restart with `SIM_CREDIT_BUREAU_MODE=outage` and submit a fresh case. Verify: F1 is auto-approved, F2 is referred, the outage case is referred with "Credit bureau unavailable (simulated outage)", and the replay matches for all three. Record the outputs in the AI log entry.
- [x] 9.3 [documenter] Update product docs. Verify: each file shows the change in `git diff`.
  - `docs/product/brief.md`: assumptions A-24 to A-32 from design.md.
  - `BACKLOG.md`: AIM-2 and AIM-3 "Change:" lines name this change.
  - `docs/product/decisions.md`: entries for the three product-owner calls of 2026-11-28 (outage refers now, one submit action, officer-entered verified income).
- [x] 9.4 [documenter] Draft the AIM-2/AIM-3 entry in `docs/ai-evidence/log.md` (task and context, what Claude produced, how it was verified with the 9.1–9.2 outputs, what was corrected), following the AIM-1 entry's headings. Leave the ownership check for the human. Verify: the entry exists with those headings.

## 10. Fixes from the design, security and spec reviews

Added after the fresh-context reviews. Deferred, non-blocking items (composite tenant foreign keys, a shared link class, a Pill primitive, the text-xs nit, a confirm step on submit for AIM-4) are listed as follow-ups in the AI log entry.

- [x] 10.1 [frontend-dev] Design review: focus and alert for server-side field errors; next-step wording on errors and replay failures; the prototype label on the new pages; the case list breakpoint at 768 px; full-row consent targets; an announced pending state; a screen-reader-friendly history arrow; a loading status in place of a heading. Verify: ui and backoffice test, typecheck, lint and build pass.
- [x] 10.2 [backend-dev] Security #1: an unverified KYC identity refers the application (`REF_IDENTITY_NOT_VERIFIED`, automated-decision › "Unverified identity blocks approval" and "Unverified identity does not stop a decline"). Verify: engine and API tests for both scenarios pass.
- [x] 10.3 [backend-dev] Security #2: a failed service call is stored in the decision record with `simulated: true`, its provider and the time. Verify: a test reads raw `service_results` as the owner login after an outage and finds the label and provider.
- [x] 10.4 [backend-dev] Security #4: migration `ApplicationsWriteGuards` (design D3): insert only at DRAFT version 1, update only with version + 1. Verify: DB tests show the API login refused an insert at APPROVED and an update with version − 1, and the full base and api suites stay green.
- [x] 10.5 [backend-dev] Security #6: the engine's product amounts are typed `string | MoneyDecimal`, never a JS number. Verify: base typecheck, and a type test that a number does not compile.
- [x] 10.6 [frontend-dev] Security #3 and #7: inline `gitleaks:allow` on the three synthetic test values the secret scan flags, and `z.uuid()` for case ids and `openApplicationId` in the console's response schemas. Verify: gitleaks on the working tree reports no leaks; backoffice tests pass.

- [x] 10.7 [frontend-dev] Spec review #3: add short synthetic consent texts (`CONSENT_TEXTS` in core, one per consent type, marked as sample wording for this MVP) behind the stored text version "v1", and show each text with its checkbox in the form. Verify: ui and backoffice tests show each consent's text and version.

- [x] 10.8 [backend-dev, frontend-dev] Code review: a closed `RuleId` set with a label for every engine rule and a 'band' kind for the decline band, so no raw id or wrong "Referral trigger" renders (blocking); decide() split into small functions; NotFoundError as a domain error; submit service split and parallel loads; the generated constraint name pinned by a test (the applied migration is not edited); one newest-personal-loan query; Swagger body, header, errors and Location; the injected clock in the simulated adapters; status labels in the history reason; Zod validation in the submit Server Action; one framework-free decimal helper and one peso formatter in core (ADR-001 R2); shared console loader and constants. Verify: the root build, lint, typecheck and test pass, and a second code review is clean.

## Workflow follow-up

- /spec-review, then a manual test, then the reviewer agent (/code-review). The security-reviewer joins because this change touches roles, records, money and config, and the design-reviewer because it changes UI. Repeat until each is clean.
- The human does the ownership check and makes the commits, one per layer, with `[AIM-2]` or `[AIM-3]`.
- /opsx:archive on the branch, then check what it changed in `openspec/specs/`, so the PR carries the updated specs.
- The human opens the PR `[AIM-2][AIM-3] Capture an application and decide it automatically` from the template and merges it.
