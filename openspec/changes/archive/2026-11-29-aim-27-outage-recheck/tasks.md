# Tasks: AIM-27 Re-check a case referred after a provider outage

**Dependencies:** no external package is added. If a task finds it needs one, stop and ask the product owner.

**Branch:** `feat/AIM-27-outage-recheck`, from `main` at 97107a3, which includes AIM-9.

**Test database:** this lane uses its own names.
- API e2e: `TEST_DB_NAME=whitebank_test_aim27`.
- Base DB specs: `TEST_DB_NAME=whitebank_test_base_aim27`. Pass it on the command line, because the base package script sets its own default.

Never start or stop a Docker stack without the product owner's go-ahead. Use a database server only if one is already running.

**UI gate:** groups 1–5 don't touch the case page. Group 6 starts only when the UI/UX lane's group 4a (`aim-28-29-ui-ux-hardening`) is on `main` and `main` has been merged into this branch. If that hasn't happened by about Sun 16:00, group 6 is not started, task 7.6 runs before archive, and the re-check is listed as API-only in the AIM-21 design notes (design, Risks).

**Scenario references** use the spec folder and scenario name, for example decision-recheck › "Bureau back, Maria Santos re-checked".

**Agents:** the tag in brackets names the agent that owns each group. The last task of each group is the qa-tester's: tests written from the listed Scenarios only, before the next group starts. API tests are Jest e2e in `apps/api/test/` or DB specs `*.db.spec.ts` in `packages/base`. Console tests are Vitest `*.scenarios.test.tsx`.

**Commits:** one commit per layer, each with `[AIM-27]`. The human makes every commit.

## 1. Shared contracts [backend-dev]

- [x] 1.1 In `packages/core/src/api/problem-codes.ts`, add `RECHECK_NOT_AVAILABLE` (409, title "Re-check not available", type `/problems/recheck-not-available`). Add `RecheckNotAvailableError` in `packages/core/src/errors/`. Verify: the problem-codes and domain-error unit tests pass with the new code.
- [x] 1.2 In `packages/core/src/api/review.ts`:
  - add `NotApprovableReason.RecheckDeclined` with the text "The re-check found a reason to decline this case, so it can't be approved. Recommend a decline.";
  - change the `no_grade` and `screening_not_run` texts to the wording in referral-recommendation › "Case referred because the bureau was unavailable" and "Case referred because KYC/AML was unavailable".

  Verify: core typecheck passes.
- [x] 1.3 Add `packages/core/src/api/recheck.ts` (exported from the api index), with:
  - `RecheckRequest { service: SimulatedServiceKey; version: number }`;
  - `RECHECK_MESSAGES`;
  - `RECHECK_RESULT_TEXT`, as in decision-recheck › "Re-check results read plainly";
  - `recheckUnavailableText(serviceName, cause)`, giving "<Service> (simulated) is still unavailable (<cause>). Nothing was changed. Try again when it is back.";
  - the record summary view fields of design D7 (`kind`, `sequence`, `recheckedService`, `requestedBy`).

  Extend `ApplicationDetail` with `currentDecision` and `decisionRecords` (design D7: `decision` keeps meaning the automated decision), and `CaseActions` with `recheck`. Verify: core typecheck passes, and the subpath test still finds no Nest, TypeORM or Next imports.
- [x] 1.4 [qa-tester] Write unit tests for the core wording:
  - decision-recheck › "Re-check results read plainly" (the three phrasings);
  - the 503 detail in "Bureau still in outage";
  - the three `NOT_APPROVABLE` texts in referral-recommendation › "Case referred because the bureau was unavailable", "Case referred because KYC/AML was unavailable" and decision-recheck › "KYC/AML re-check finds a sanctions match".

  Verify: the core test suite passes.

## 2. Database: decision records hold a line of re-checks [backend-dev]

- [x] 2.1 Write the migration `AddDecisionRechecks` per design D1–D3:
  - the new columns, the dropped `UNIQUE (application_id)`, the uniques, the partial unique index and the shape CHECK;
  - the `decision_records_guard_recheck` trigger;
  - `CREATE OR REPLACE` of `approval_decisions_guard_insert` and `offers_guard_insert`. Copy them verbatim from `1796169600000`, changing only the decision-record SELECT to the newest row and adding `decided.kind = 'automated'` in the recommended-terms branch;
  - a `down` that reverses everything and fails clearly if a re-check row exists.

  Timestamp it after `1796601600000-TieModeChangeActorToTenant`, and register it in `migrations/index.ts`. If the guard hook blocks that edit, stop and hand the one-line registration to the human. Verify: migrations run up and down cleanly on `whitebank_test_base_aim27`, and `git diff` shows no change to any existing migration file.
  Result: registered by the human on 2026-11-29; the repo's own jest config migrates a fresh database through it (base 79 suites, 1665 tests; API 1,955 e2e and 889 src tests pass), `decision-rechecks.db.spec.ts` runs its `down` and `up` (and the refusal while a re-check row exists), and only `index.ts` changed among the migration files.
- [x] 2.2 Update `decision-record.entity.ts` with the new columns.
  - In `decision-records.repository.ts`:
    - replace `findByApplicationId` with `findCurrentByApplicationId` (newest by sequence) and `findAllByApplicationId` (newest first; the case detail picks the automated decision from it, design D4);
    - replace `findByApplicationIds` with `findCurrentByApplicationIds` (one row per application, the newest);
    - add `insertRecheck` and a lookup by `(tenant, idempotency key)`.
  - Do not keep the old methods (design D4).

  Verify: base typecheck lists every former caller as an error. Leave those errors for group 3. Base build of the decisioning folder passes.
- [x] 2.3 [qa-tester] Write DB specs. Verify they pass on `whitebank_test_base_aim27`:
  - decision-recheck › "Second re-check of the same record is refused", "Re-check record with other versions or inputs is refused", "Re-check of a service that answered is refused", "Re-check record on a case that is not referred", "Editing a re-check record is refused", "Database checks an approval against the current decision", "Database checks an offer against the current decision";
  - automated-decision › "Second decision record for one application is refused", now for a second *automated* record;
  - every existing slice 3 DB spec (approval and offer guards) still passing unchanged.

## 3. Every reader uses the current decision [backend-dev]

- [x] 3.1 Move every former `findByApplicationId` and `findByApplicationIds` caller to the current-decision reads, and have the case detail pick the automated decision out of `findAllByApplicationId` (design D4, D7). The callers are `recommendation.service.ts`, `recommendation-guard.ts`, `approver-decision-rules.ts`, `viewer-authority.ts`, `offer.service.ts` and `application-read.service.ts`, including replay and the case-list summaries. Verify: base and api typecheck pass, and every existing unit and API e2e test passes, except the two `NOT_APPROVABLE` detail assertions that 3.2 changes.
- [x] 3.2 In `approvability.ts`, check a re-check record with outcome AUTO_DECLINED first (design D8), then the existing three checks. Update the two existing API e2e assertions of the outage `NOT_APPROVABLE` details to the new spec wording. This is a spec change, not a weakened test. Verify: `approvability.spec.ts` passes with a new case for `RecheckDeclined` ordered before `NoGrade`.
- [x] 3.3 In the read service and `application-read.mapper.ts`:
  - keep `decision` as the automated decision, add `currentDecision` (the newest record), and fill `decisionRecords` (newest first, with kind, time, service re-checked, and requester name and role);
  - the case-list summary takes its grade and first reason from the current decision;
  - compute `actions.recheck` from the D5 step 2 rule and the viewer's role (loan officer only).

  Confirm that no code or test assumes the case version equals the number of history entries (design D10), and note the result in the task. Verify: the mapper unit tests cover an automated-only case (`decision` and `currentDecision` the same) and a re-checked case (`decision` still REFERRED, `currentDecision` the re-check). They also show that the booking checklist's source (`decision.outcome`) stays REFERRED, so it reads "Approved", not "Auto-approved", after a person approves.

  D10 result: nothing assumes the case version equals the number of history entries. Case events take `MAX(sequence) + 1` per application (`case-events.repository.ts`), the version is read only for optimistic locking (`ApplicationLifecycle.move`, the `applications` write guard) and the e2e tests only add one to the version they read.
- [x] 3.4 [qa-tester] Write tests. Verify they pass:
  - referral-recommendation › "Case referred because the bureau was unavailable", "Case referred because KYC/AML was unavailable", "Re-checked case becomes approvable" (the last one may seed the re-check record through the repository until group 4 lands; rewrite it on the endpoint in 4.4);
  - automated-decision › "Replay of a re-checked decision" at the service level;
  - decision-recheck › "A case never re-checked", "Case list after a re-check", "Case list after a re-check that keeps reasons" (the re-check record may be seeded through the repository until group 4 lands).

## 4. The re-check action and endpoint [backend-dev]

- [x] 4.1 Add a public `ServiceCaller.callOne(service, request)` that reuses the private `call` and the same deadline. Verify: `service-caller.spec.ts` covers an available, an outage and a timeout result for each service.
- [x] 4.2 Add `packages/base/src/decision-recheck/`, per design D5:
  - `recheck-rules.ts` (pure: the status, version, service and engine-version checks, with the D5 error order);
  - `recheck-fingerprint.ts`;
  - `dto/recheck.dto.ts` (whitelisted; `service` in `credit_bureau` | `kyc_aml`; `version` an integer of at least 1);
  - `DecisionRecheckService`: idempotency first, pre-check, one service call with no lock, `decide` with the current record's versions, then one transaction with `lockApplication`, re-validation, insert, and a conditional version bump. No history entry.
  - The module, registered in `AppModule` as `DecisionRecheckModule.register(...)`, because importing it from `ApplicationsModule` would be circular (design D5).

  Verify: unit tests for `recheck-rules`, covering each refusal and its order, and for the fingerprint pass.
- [x] 4.3 Add `@Post(':id/recheck')` to `apps/api/src/applications/applications.controller.ts`:
  - `@Access` for backoffice loan officers, `@IdempotencyKey`, the DTO;
  - 200 with the case detail, and `Idempotent-Replayed: true` on a replay;
  - Swagger responses per design D6.

  Verify: `route-access.e2e-spec.ts` passes with no audit problems.
- [x] 4.4 [qa-tester] Write API e2e tests in `apps/api/test/decision-recheck.e2e-spec.ts`, using `faults.setMode` the way `automated-decision.e2e-spec.ts` does. Verify they pass on `whitebank_test_aim27`. Scenarios:
  - decision-recheck › "Bureau back, Maria Santos re-checked", "KYC/AML back", "Joel Reyes's re-check keeps his referral reasons", "Referred after a bureau timeout", "Versions of the record it re-checks", "Inputs and decision date are carried over", "Both down, then each comes back", "Re-checked case is recommended, approved and offered", "KYC/AML re-check finds a sanctions match", "Bureau still in outage", "Bureau still timing out", "Same key works once the service is back", "Other roles cannot re-check", "Case not referred", "Referred, but the service answered", "Already re-checked", "Case recommended for a decline", "Re-checking from a stale page", "Invalid re-check request", "Same re-check sent twice", "Same key, different service", "Missing idempotency key", "Two re-checks at the same time", "Records listed after a re-check";
  - "Bureau re-check scores in the decline band" and "KYC/AML re-check finds the identity not verified" at the service level, with a stubbed service result (design, Risks);
  - role-access › "Every role against every endpoint": add `POST /api/v1/applications/:id/recheck` (loan officer only) to the role matrix in `apps/api/test/access.e2e-spec.ts` ("Every role against the application endpoints"). `route-access.e2e-spec.ts` proves only that an access rule exists, not the matrix;
  - referral-recommendation › "Re-checked case becomes approvable" on the endpoint;
  - automated-decision › "Replay of a re-checked decision" on the endpoint.

## 5. Docs for the API [documenter]

- [x] 5.1 Update `README.md` with the new endpoint (`POST /api/v1/applications/:id/recheck`), who may call it, and its responses. Verify: the README's endpoint list includes it, in the same format as `:id/recommendation`.
- [x] 5.2 Update `docs/product/decisions.md`:
  - move "AIM-27. Does a re-check append a case history entry…" from "Open" to a 2026-11-29 entry: no history entry (Q1 option B), and a re-check that finds a decline is decline-only (Q2), both by the product owner;
  - note that S3-1 now reads the case's current decision.

  Verify: the "Open: calls still to make" list no longer lists AIM-27.

## 6. Case page re-check action [frontend-dev] (gated, see the UI gate)

- [x] 6.1 Confirm the gate: group 4a is on `main`, and `main` is merged into this branch by the human. Read what 4a left: the action-feedback notice, the button variants, the confirm dialog and the decision section. Verify: `git log main` shows the 4a merge, and this branch contains it.
- [x] 6.2 Add `recheckApplication(id, body, idempotencyKey)` to `apps/backoffice/lib/api-client.ts`, and `recheckAction` to `cases/[id]/actions.ts`, copying `recommendAction`'s shape: identity, request, `stateFor(error)`, `revalidatePath`. Verify: the api-client unit test covers 200, 409, 503 and 422.
- [x] 6.3 Add `cases/[id]/recheck-panel.tsx`:
  - one button per service in `actions.recheck`, "Re-check credit bureau" or "Re-check KYC/AML";
  - a confirmation first;
  - afterwards, the `role="status"` notice;
  - the 503 or 409 detail shown in words.

  Wire it into `case-detail-view.tsx` next to the recommendation panel. Verify: typecheck and lint pass.
- [x] 6.4 In the decision section, show the re-check result line (`RECHECK_RESULT_TEXT`), keep the banner, the outcome fact and the booking checklist on `decision` (the automated decision), and list earlier records with their kind, who and when. Move the decision section's score, grade, reasons, rules, terms and versions, the recommendation panel's automated recommendation, and the approver panel's grade to `currentDecision` (design D9). Rename no heading or label that the browser journeys assert. Verify: the existing backoffice Vitest suites pass unchanged.
- [x] 6.5 [qa-tester] Write Vitest scenarios. Verify they pass:
  - decision-recheck › "Re-check from the case page", "Re-check results read plainly", "Cancelling the confirmation sends nothing", "Service still down, shown on the page", "Re-check found a decline, shown on the page", "No re-check action for others", "Re-check at phone width" (layout classes; the real 360 px check is in 7.4);
  - automated-decision › "Re-checked case page".

## 7. Verify [main session]

- [x] 7.1 Run `pnpm` lint, typecheck and unit tests for the workspace. Run the API e2e tests on `whitebank_test_aim27` and the base DB specs on `whitebank_test_base_aim27`. Verify: all pass, and the output is recorded in the AI evidence entry.
  Result (Sun 29 Nov, 11:56): workspace typecheck and lint 22/22; core 497, backoffice 1047, admin 287, ui 296 tests; base 79 suites / 1665 tests; API e2e 37 suites / 1879 tests plus 865 `src` specs, all passing on fresh `whitebank_test_base_aim27` and `whitebank_test_aim27`.
  Re-run (Sun 29 Nov, after the human registered the migration and the rebase onto main at c0ad48f, with the repo's own jest configs on a fresh Postgres project of its own): workspace typecheck and lint 22/22; backoffice 72 files / 1761 tests (with the group 6 scenarios); base 79 suites / 1665 tests; API e2e 1,955 tests plus 889 `src` specs, all passing.
- [x] 7.2 Run /spec-review against this change. Verify: no unresolved gaps between the spec deltas, tasks and code.
  Result: /spec-review ran in fresh context with nothing blocking. Its non-blocking findings are fixed: the engine version is taken from the re-checked record, the dead finder is removed, the offers-guard branch and a true race are tested, and the decisions.md facts and task wording are corrected. The case-page Scenarios were covered once group 6 shipped (task 6.5).
- [x] 7.3 Hand the product owner the manual test, which needs the dev stack (ask before starting it):
  1. In the admin console, set the bureau to outage.
  2. Capture Maria Santos's application. It is Referred.
  3. Recommend approval. It is refused with the re-check hint.
  4. Set the bureau back to normal.
  5. Re-check the credit bureau. The re-check record shows score 742, grade A.
  6. Recommend approval. It is accepted.
  7. Approve as Rina Aquino.

  Steps 3 and 5 are done on the case page ("Re-check credit bureau"); the API route is also in Swagger. Verify: the product owner reports the result.
  Result (Sun 29 Nov): the product owner ran the steps on the case page against the Docker stack and reported the manual test done, with no defect reported. The steps' detail is not recorded here.
- [x] 7.4 If group 6 shipped: the web-e2e agent takes screenshots of the re-check at 360 px and 1280 px. It adds no new browser journey unless the product owner asks for one. Verify: the screenshots are in the scratch folder, listed in the evidence entry.
  Result (Sun 29 Nov): web-e2e drove the real Docker stack (bureau outage, capture of Rafael Gomez, still-down re-check, bureau back, re-check) with no layout defect: no horizontal scroll at 360 or 1280 px, buttons 294 by 44 px at 360, the confirmation fits and stacks. Screenshots are in the session scratch folder `scratchpad/aim27-shots/` (02-case-referred, 02-recheck-panel, 03-confirm-dialog, 03-still-down, 05-after-recheck, 05-latest-recheck, 05-earlier-records, at 360 and 1280). Score 722, grade B for that applicant. The services were left at Normal.
- [x] 7.5 Code review in fresh context: the reviewer agent runs /code-review, and the security-reviewer covers decisions, records, roles and idempotency. The security-reviewer also confirms the G-34 reading (history holds status moves; other append-only records carry their own who and when), now that Q1 option B rests on it a second time. Add the design-reviewer if group 6 shipped. Repeat until each is clean. Verify: each reviewer reports no open blocking finding.
  Result: the reviewer (/code-review) approved on re-review after 4 should-fix and 8 nits were fixed. The security-reviewer passed on re-review after the requester role/active/tenant check, the application tenant check, the DB decline-only term and their tests were added. G-34 reading confirmed (yes, unconditionally once the requester check was in). Group 6 then shipped: the design-reviewer found two blocking points, the "you can now recommend" sentence said after a result that is still referred (fixed: only a result with no referral reasons says it) and the missing UI scenario tests (task 6.5, written), and four non-blocking notes (notice tone, repeated service-result markup, focus after success, a redundant form label), left as known. The second reviewer pass on the full diff (code review and security review, with the UI included) approved with no blocking finding. Its non-blocking points are fixed or recorded: the Decision record card wording on a re-checked case, a banner test scoped to the banner, `requestId` kept on the 409, the lifecycle README and the endpoint row in the README, the G-34 follow-up closed in decisions.md. Left as known limits for the archive notes: no rate limit on the re-check route, the trigger does not tie the result fields (outcome, score, grade) to anything the app did not compute, and a loan officer whose role changes mid-session gets a 500 from the trigger rather than a 403.

- [x] 7.6 Only if group 6 was not started (N/A: group 6 shipped, so the UI requirements stay in the deltas): remove decision-recheck's "The case page offers the re-check to a loan officer" requirement and automated-decision's "The case page explains the decision" MODIFIED block from the deltas, and say so in proposal.md and the AIM-21 deferrals. Verify: `pnpm exec openspec validate aim-27-outage-recheck --strict` passes, and no remaining Scenario lacks a test.

## Workflow follow-up

- Write the AIM-27 entry in `docs/ai-evidence/log.md`: the task and context, what Claude produced, how it was verified, and what was corrected.
- Archive on the branch (/opsx:archive) and check what it changed in `openspec/specs/`.
- The solutions-architect updates `docs/architecture/`:
  - close G-30;
  - §5 (several records per application, one automated);
  - §6 (the S3-1 guard reads the current decision);
  - §8d (re-check, then review);
  - the delivery view and `prd-traceability.md` (IH-003, NFR-005, NFR-011).
- Hand the human one suggested commit per layer. The human commits, pushes and opens the PR `[AIM-27] Re-check a case referred after a provider outage`.
