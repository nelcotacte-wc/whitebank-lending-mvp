# Tasks: AIM-9 Switch simulated service modes from the admin console

**Gate (task 1.1):**
- No work that touches the booking-exception screens, `packages/base/src/booking` or console-home starts until slice 4b is on main and merged into this branch.
- This change plans no edit to the booking code or the booking-exception screens. Its one console-home edit (8.4, G-41) is gated. The tasks behind the gate are marked **(gated)**: all of group 8.
- Everything else can proceed once tasks 1.2 to 1.4 are done.

**Before any code:** tasks 1.2 to 1.4 come first. No code, test or doc outside this change folder, ADR-006 and BACKLOG.md is written until the proposal-verifier returns APPROVE (1.3) and the product owner accepts ADR-006 (1.4).

**Review rhythm:** the main session stops after each group and shows the human the diff and the group's verification output before starting the next group.

**Agents follow AGENTS.md "Where to edit":**
- backend-dev: `packages/contracts`, `packages/core`, `packages/base`, `apps/api`.
- frontend-dev: `apps/admin`, `packages/ui`.
- qa-tester: tests from the Scenarios only.
- documenter: README and `docs/simulated-core.md`.
- product-analyst: BACKLOG.md and `docs/product/`.
- The main session or the human edits ADRs and AGENTS.md.

**Commands in this worktree** (never a bare `pnpm test`):
- Build first: `pnpm turbo run build`.
- API: `TEST_DB_NAME=whitebank_test_aim9 pnpm --filter @whitebank-lending-mvp/api test`.
- Base: `TEST_DB_NAME=whitebank_test_base_aim9 pnpm --filter @whitebank-lending-mvp/base test`.
- Everything else: `pnpm turbo run test --filter='!@whitebank-lending-mvp/base' --filter='!@whitebank-lending-mvp/api'`.
- Run the base and API suites one after the other, never at the same time. Run together on the shared Postgres, they hit Jest timeouts (baseline.md).
- Postgres is the main checkout's Compose container on `localhost:5433`, which `.env.example` points at. Lane A's `whitebank-lending-4b-*` stacks are not ours.
- Docker: one stack at a time. Ask the human before starting, or reusing, any Docker stack. Never run `docker compose up` from this worktree without that answer.

**Scenario references** use the spec folder and scenario name, for example simulated-service-modes › "Unknown mode".

**No dependencies are added.** If a task finds it needs one, stop and ask.

**Commits:** the human makes every commit, one per layer, each with `[AIM-9]`:
- planning: this change, ADR-006 and BACKLOG.md;
- `packages/contracts`, with the `packages/core` API types;
- `packages/base`;
- `apps/api`;
- `apps/admin`;
- docs.

## 1. Gate, approval and baseline [human, main session]

- [x] 1.1 [human] **Gate.** Slice 4b (`feat/AIM-7-8-lending-booking`) is merged to main (PR #12, `2867e20`), and this branch is brought up to that main. The human chose a rebase over the planned merge (2026-11-28). The branch had no commits yet, so it was fast-forwarded to `origin/main`, and the uncommitted AIM-9 work was carried over unchanged. 4b's last migration took `1796428800000`, so AIM-9's moved to `1796515200000` (task 3.1). Verify: `git merge-base --is-ancestor 2867e20 HEAD` succeeds. Group 8 can now start.
- [x] 1.2 [main session] Draft `docs/adr/006-simulated-service-modes-at-runtime.md` as Proposed, from design D1, D2, D5 and D9. Ground each rule in the PRD, then the prototype, then the mechanics, as ADR-003 does. It covers:
  - R1: a simulator control, not tenant configuration, so no maker-checker (LND-IH-007 against LND-PC-005 and WF-005);
  - in memory per instance, with the env var as the start-up default;
  - a restart resets the mode, and the reset is recorded per tenant;
  - the append-only change record, with a tenant on every entry (LND-NFR-007);
  - one instance; modes are global, not per tenant;
  - partial PRD coverage;
  - no amendment to ADR-003.

  Verify: the file exists, and its Status is Proposed.
- [x] 1.3 [proposal-verifier] Check this change and the ADR-006 draft against AGENTS.md, docs/adr/ and the existing specs. Ask it explicitly to judge "a new ADR-006, not an amendment to ADR-003". Verify: the verdict is APPROVE. On REJECT or ESCALATE, fix the artifacts or ask the human, then re-run.
- [x] 1.4 [human] The product owner marks ADR-006 Accepted. Verify: the file reads `Status: Accepted (<date>)`.
- [x] 1.5 [main session] Run `pnpm install --frozen-lockfile` and `pnpm turbo run build`, then the API, base and other suites once on unchanged code, with this worktree's `TEST_DB_NAME`s. Verify: every suite passes, and the counts are noted in the AI evidence log draft.

## 2. Contracts and shared types [backend-dev]

- [x] 2.1 In `packages/contracts/src/`, add `FaultMode` and `SIMULATED_SERVICE_FAULT_MODES` (`Record<ServiceName, readonly FaultMode[]>`). Also add the `SimulatedServiceModeSwitch` port, `{ currentMode, startUpMode, setMode }`, with its token `SIMULATED_SERVICE_MODE_SWITCH` (design D3). Export them from the package index. Verify: `pnpm --filter @whitebank-lending-mvp/contracts typecheck lint` pass, and the new file imports no framework.
- [x] 2.2 In `apps/api/src/adapters/simulated-service-faults.ts`, take the mode lists from contracts and keep the existing exported names (`FAULT_MODES`, `CORE_BANKING_FAULT_MODES`, `FaultMode`, `isFaultMode`, `isCoreBankingFaultMode`) as re-exports. Verify: `grep -rn "simulated-service-faults" apps/api/src` imports still compile, and the existing adapter unit specs pass unchanged.
- [x] 2.3 Add the response types to `packages/core/src/api/`: `SimulatedServiceModeView`, `SimulatedServiceModesView` and `SimulatedServiceModeChangeView`, as in design D4. Export them from `@whitebank-lending-mvp/core/api`. Verify: core `typecheck` and `lint` pass.

## 3. Record table and service [backend-dev]

- [x] 3.1 Add migration `packages/base/src/migrations/1796515200000-AddSimulatedServiceModeChanges.ts` with the table, the checks, the index, the `forbid_update_delete` trigger and the SELECT and INSERT grants (design D6), and register it in `migrations/index.ts`. Add a `simulated-service-mode-changes.db.spec.ts` beside it, modelled on `review-offers-acceptances.db.spec.ts`. The spec asserts:
  - neither `whitebank_app` nor the owner login can UPDATE or DELETE a row (the trigger refuses);
  - each check refuses a bad row: unknown service, from equal to to, `timeout_after_commit` on another service, `tenant_admin` without a user, `start_up` with a user, any row without a tenant.

  This task covers simulated-service-modes › "The record cannot be altered". Verify: the base suite passes, and `down` drops the table cleanly.
- [x] 3.2 Add the table to the test reset helper in `packages/base/src/testing/test-database.ts`, and to `apps/api/test/support` if that has its own list. Verify: the base and API suites still pass, and a second run starts from an empty table.
- [x] 3.3 Create `packages/base/src/simulated-service-modes/`:
  - the entity and repository;
  - `SimulatedServiceModesService`, with `list()`, `change(principal, service, mode)` and `listChanges(limit = 50)`;
  - `ChangeSimulatedServiceModeDto`, with `@IsIn` over all four modes;
  - the module and `index.ts`.

  `change` follows design D5: a per-service lock; a no-op on the same mode; `ValidationFailedError` naming `mode` for a disallowed mode; insert, then `setMode` after the commit. Unit specs cover the no-op, a disallowed mode, insert-before-apply (a failed insert leaves the mode unchanged), and serialised "from" values. Verify: the base suite passes.
- [x] 3.4 Add the start-up reconciliation (design D2) to the service's `onApplicationBootstrap`: for each service, compare the most recent entry's `to_mode`, across tenants, with `startUpMode`. When they differ, append one `start_up` entry per tenant. `listChanges` returns only the caller's tenant's entries. Unit specs cover the "differs" (one entry per tenant) and "same or none" cases, and the tenant filter. Verify: the base suite passes.

## 4. API: switch, controller and wiring [backend-dev]

- [x] 4.1 `SimulatedServiceFaults` implements `SimulatedServiceModeSwitch`. It keeps its seed as `startUpMode(service)`, and `setMode` stays usable by tests. `SimulatedServicesModule` provides `SIMULATED_SERVICE_MODE_SWITCH` from the same instance. Verify: a unit spec shows that `startUpMode` keeps the seed after `setMode`, and that the token and the class resolve to the same object.
- [x] 4.2 Add `apps/api/src/simulated-services/simulated-service-modes.controller.ts` with the three routes from design D4. Use `@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })` on the class, a path check that answers 404 `NOT_FOUND` for an unknown `:service`, and Swagger tags and responses (200, 401, 403, 404, 422). Wire the base module in `app.module.ts`. Verify: the API starts, and `auditRouteAccess` reports no problem. The existing `route-access-audit.spec.ts` and the access-matrix e2e test still pass.
- [x] 4.3 Responses carry `simulated: true` and the provider name for each service, using the names the adapters already use. Verify: the e2e test in 6.1 asserts both.

## 5. Admin console [frontend-dev]

- [x] 5.1 In `apps/admin/lib/api-client.ts`, widen `ApiRequest.method` to include `PUT`, and add `getSimulatedServices`, `setSimulatedServiceMode` and `getSimulatedServiceModeChanges`, built from `API_V1_BASE_PATH`. Update `lib/api-client.test.ts`. Verify: the admin `test`, `typecheck` and `lint` pass, and there is no `'/api/` literal.
- [x] 5.2 Add the "Simulated services" section to `app/(console)/page.tsx`, with a top `Alert`, a `Card` per service and the recent changes in a `HistoryTimeline` (design D7). Use only the shared `packages/ui` components. Verify: page tests cover simulated-service-modes › "Leo sees a service left in outage" and "Only allowed modes are offered", and the build passes.
- [x] 5.3 Add a Server Action `setSimulatedServiceModeAction` to `app/(console)/actions.ts`. Before any non-normal mode, show a `ConfirmDialog` with design D7's sentence for that mode. Switching to normal needs no confirmation. Handle errors with the existing conventions: 401 goes to `/session/end`, and a 422 or a network failure shows a message that says what to do. Verify: tests cover "Leo switches the bureau to outage", "Leo cancels the confirmation", "Switching back to normal needs no confirmation", "The session ended before the switch" and "The API is unreachable".
- [x] 5.4 Check the layout at 360 px and at 1280 px. Verify: a test or a screenshot covers "Phone width", with no horizontal scroll.

## 6. Tests from the Scenarios [qa-tester]

Use the Scenarios only, as an adversary. Add API e2e tests under `apps/api/test/` (`simulated-service-modes.e2e-spec.ts`) that drive the HTTP endpoints, not `setMode`, except to set up a "GIVEN".

- [x] 6.1 simulated-service-modes › "Leo reads the modes after a default start" and "Start-up mode differs from the default". The second boots a test app with `SIM_CORE_BANKING_MODE=timeout`.
- [x] 6.2 simulated-service-modes › "Bureau switched to outage, then an application is submitted", "Bureau switched back to normal", "Core banking switched to timeout after commit" and "Setting the mode a service already has".
- [x] 6.3 simulated-service-modes › "A call already running keeps its mode". Use KYC/AML `timeout` with a short `SIM_SERVICE_TIMEOUT_MS`, and switch it while a submission is in flight.
- [x] 6.4 simulated-service-modes › "Unknown mode", "Timeout after commit is only for core banking" (all four services), "Missing mode and an extra field" and "Unknown service". Each asserts the mode is unchanged and that nothing was recorded.
- [x] 6.5 simulated-service-modes › "Staff roles cannot change a mode", "Staff roles cannot read modes or changes" and "No session".
- [x] 6.6 simulated-service-modes › "Leo's change is recorded", "Two changes arrive together" and "Leo reads the mode changes".
- [x] 6.7 simulated-service-modes › "Restart after an outage was left on" and "Restart with nothing to reset". Close the test app and boot a new one against the same database.
- [x] 6.8 simulated-services › "Mode changed while the API runs". The existing scenarios in that requirement keep passing unchanged.
- [x] 6.9 role-access › "Every role against every endpoint" includes the three new rows in the access-matrix e2e test (the table as rebuilt in 8.1 once gated; main's table until then).
- [x] 6.10 Adversarial pass on the admin console tests from group 5, against the Scenarios of "The admin console shows each simulated service's mode" and "The admin console switches a mode after confirmation". Add any case the Scenarios demand that group 5 missed. Verify: the admin `test` passes, and each of those Scenarios names its test.
- [x] 6.11 Re-run every suite. Verify: everything passes; no test is skipped, deleted or loosened; the counts are at least the 1.5 baseline.

## 7. Docs and backlog [documenter, product-analyst, main session]

- [x] 7.1 [documenter] README "Simulated services and fault modes": the admin switch, the start-up default, restart behaviour and the record. Add a "Failure demo" subsection with the bureau steps: switch the bureau to outage, capture, see Referred with the bureau unavailable, and note that the case can only be declined (G-30). Leave the booking steps for 8.3. Update `docs/simulated-core.md`: "Fault modes" now describes the admin control, and remove the AIM-9 bullet from "Not in this slice". Verify: every path and route named exists, and the docs mention no `setMode` outside tests.
- [ ] 7.2 **(written 2026-11-28, awaiting the human's wording approval)** [product-analyst] BACKLOG.md, AIM-9:
  - set Status to in-progress;
  - set `Change: aim-9-simulated-service-modes`;
  - narrow the story to what 4b left (proposal, "Why"), keeping the retry actor as ADR-003 R4 decides.

  Also update A-19 and A-30 in `docs/product/brief.md` to point to ADR-006. Verify: the human approves the wording.

## 8. After the 4b merge (gated on 1.1) [main session, qa-tester, documenter, backend-dev]

- [x] 8.1 [main session] Rebuild `specs/role-access/spec.md` from the merged `openspec/specs/role-access/spec.md`, or from 4b's change if it is not archived yet, adding the three admin rows to 4b's table. Verify: `pnpm exec openspec validate aim-9-simulated-service-modes --strict` passes, and the table matches every route the API serves.
- [x] 8.2 [qa-tester] API e2e test: simulated-service-modes › "Failure demo through the admin switch". Use the admin PUT for both switches and 4b's endpoints for submit, check and retry. Assert BOOKING_FAILED with cause unavailable (timeout), the case in the exceptions list, then BOOKED with one account. Verify: it passes. If it fails because of booking behaviour, report it to the human for lane A, and do not change booking code here.
- [ ] 8.3 **(written 2026-11-28, awaiting the manual run in 9.2)** [documenter] Add the booking steps to the README "Failure demo": switch core to timeout after commit, Ella checks, BOOKING_FAILED in Marco's booking exceptions, switch core back to normal, Marco retries, BOOKED with one account. Verify: a manual run of the steps on the merged branch matches the text (task 9.2).
- [x] 8.4 [backend-dev] In `packages/base/src/consoles/console-home.service.ts` (4b's merged version), remove the `simulated-services` / AIM-9 entry from `UPCOMING_FEATURES.admin`, and change nothing else in the file (design D8, G-41). Update `console-home.service.spec.ts` so the tenant administrator's upcoming list does not name AIM-9. This keeps role-access › "Not-yet-built features are labelled" true, because the control is now built. Verify: the base suite passes, and the admin landing page no longer shows "Simulated service controls" as "Not built yet".
- [x] 8.5 [qa-tester] The negative check in `apps/api/test/access.e2e-spec.ts` (staff are refused admin data) matches `/Simulated service controls|Leo Santiago/`. After 8.4, its first half can never match. Add an admin-only string from the new simulated-services responses to that pattern, so the check stays two-sided. Strengthen it; don't remove anything. Verify: the API suite passes, and the pattern has at least two strings that can appear in admin data.

## 10. Rate limit and database hardening (added 2026-11-29, product owner) [main session, backend-dev, frontend-dev, qa-tester]

- [x] 10.1 [proposal-verifier] Check the additions (spec requirement "Mode changes are rate-limited per administrator", the new scenario under the append-only requirement, design D10–D11, the ADR-006 amendment). Verify: APPROVE.
- [x] 10.2 [backend-dev] Add `TOO_MANY_MODE_CHANGES` (429) to `packages/core/src/api/problem-codes.ts`, a `MODE_CHANGE_THROTTLE` constant (`mode_change`, 10, 60 000 ms) beside `SIGN_IN_THROTTLE`, the throttler in `ThrottlerModule`'s list, and a guard on the PUT route only, tracked by the principal's user id, throwing its own typed domain error carrying `TOO_MANY_MODE_CHANGES` with a plain `Retry-After` (do not change `problem-details.filter.ts`'s untyped-429 → sign-in mapping or its test). Make sure the sign-in throttlers do not apply to the new route and the new one does not apply to sign-in. Existing e2e tests that send many PUTs must reset or advance the throttle clock between tests, never loosen an assertion. Verify: API typecheck, lint and the full API suite pass.
- [x] 10.3 [backend-dev] Migration `1796601600000-TieModeChangeActorToTenant` (design D11), registered after `1796515200000`, with a db spec: another tenant's user is refused, a same-tenant user and a start-up entry insert, `down` then `up` round-trips. Verify: the full base suite passes.
- [x] 10.4 [qa-tester] API e2e for "Eleventh change within a minute", "The limit resets after the window" (clock advanced, not waited), "Over the limit with an invalid mode" and "Reads are not limited"; and confirm "An entry's administrator must belong to its tenant" is covered by 10.3's db spec. Verify: each scenario names its test.
- [x] 10.5 [frontend-dev] Admin test for "The admin console says to wait": a 429 problem shows its sentence in the card and the mode is unchanged. Verify: admin tests pass.
- [x] 10.6 [documenter] README: the limit in "Switching a mode while the API runs" and the endpoint table (429). Verify: wording matches the code.
- [x] 10.7 [security-reviewer, reviewer] Re-review the additions. Verify: clean.
- [x] 10.8 `/spec-review` of the additions (9.1 covered the original scope). Verify: clean.
- [x] 10.9 [main session] Add the additions and their verification to the AIM-9 entry in `docs/ai-evidence/log.md` (9.5 covered the original scope). Verify: the entry names the rate limit, the migration and the reviews.

## 9. Review, evidence and close [main session, agents, human]

- [x] 9.1 `/spec-review` against this change. Verify: no unaddressed findings.
- [ ] 9.2 [human, main session] Manual test of the admin page and both demo paths in a browser. Ask the human before starting a Docker stack. Verify: the human confirms.
- [x] 9.3 Code review in fresh context, repeated until clean:
  - the reviewer agent runs `/code-review`;
  - the security-reviewer covers roles, config, the record, and logging that prints no tokens;
  - the design-reviewer covers `apps/admin`.

  Verify: each is clean.
- [ ] 9.4 [web-e2e] A browser journey: Leo switches the bureau to outage, sees the warning, and switches it back. Verify: it passes, or it is recorded as AIM-10 part 2 follow-up with the human's agreement.
- [x] 9.5 [main session] Write the AIM-9 entry in `docs/ai-evidence/log.md`: the task and context, what Claude produced, how it was verified, and what was corrected.
- [x] 9.6 [main session] `/opsx:archive`, then check what it changed in `openspec/specs/`. Then the solutions-architect updates `docs/architecture/`:
  - the 09 delivery view row for AIM-9 (the booking exception view is now 4b's);
  - §2 and §9 wording;
  - in 10-gaps, A-30 resolved and G-27 still open;
  - the G-41 row: the admin entry is fixed by AIM-9, and any backoffice entries 4b leaves remain.
- [ ] 9.7 [human] Review the suggested commits per layer, commit, and open the PR `[AIM-9] Switch simulated service modes from the admin console`.
