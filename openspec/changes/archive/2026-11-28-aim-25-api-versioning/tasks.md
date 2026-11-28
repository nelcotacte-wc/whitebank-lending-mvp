# Tasks: AIM-25 Version the staff API under /api/v1

**Gate:** group 1 comes first. No code, test or doc outside `openspec/changes/aim-25-api-versioning/`, ADR-005 and BACKLOG.md is written until every task in group 1 is done, including task 1.2 (ADR-005 Accepted).

**Review rhythm:** the main session stops after each group and shows the human the diff and the group's verification output before starting the next group.

**Behaviour:** paths change and nothing else (proposal, "Nothing else changes"). Bodies, status codes, error codes, roles and headers stay as they are, apart from the `Location` path. Path literals in tests are replaced, never removed. No assertion is deleted, skipped or loosened.

**Dependencies:** none are added. If a task finds it needs one, stop and ask the product owner.

**Agents follow AGENTS.md "Where to edit":**
- backend-dev: `apps/api`, `packages/core`, `packages/base`.
- frontend-dev: `apps/backoffice`, `apps/admin`, `packages/ui`.
- implementer: `scripts/`.
- documenter: README.
- The explorer only reports. AGENTS.md and ADRs are edited by the main session or the human.

**Commands in this worktree.** These are the full test run; never a bare `pnpm test`:
- Build first: `pnpm turbo run build`.
- API: `TEST_DB_NAME=whitebank_test_aim25 pnpm --filter @whitebank-lending-mvp/api test`. One spec file: `TEST_DB_NAME=whitebank_test_aim25 pnpm --filter @whitebank-lending-mvp/api exec jest <path>`.
- Base: `TEST_DB_NAME=whitebank_test_base_aim25 pnpm --filter @whitebank-lending-mvp/base test`.
- Everything else: `pnpm turbo run test --filter='!@whitebank-lending-mvp/base' --filter='!@whitebank-lending-mvp/api'`.
- Postgres is the container the main checkout's Compose runs, on port 5433. Don't run `docker compose up` from the worktree.

**Scenario references** use the spec folder and scenario name, for example api-versioning › "A v1 path works".

**Commits:** the human makes every commit, one per layer, each with `[AIM-25]`: the planning documents (BACKLOG.md, ADR-005, this change), `packages/core`, `apps/api` (with the `packages/base` comment edits), `apps/backoffice`, `apps/admin` (with the `packages/ui` comment edit), and docs and scripts.

## 1. Gate, base and inventory [main session, human]

- [x] 1.1 [human] Slice 3 (AIM-4 + AIM-5 + AIM-6) is merged to main. Verify: `origin/main` is `098e444`, "Merge pull request #7 … feat/AIM-4-5-6-recommend-approve-accept".
- [x] 1.2 [human] The product owner marks ADR-005 Accepted. Verify: `docs/adr/005-api-versioning.md` reads `Status: Accepted (<date>)`.
- [x] 1.3 [main session] With no commits on the branch, fast-forward it to `origin/main` and keep the planning edits uncommitted. Run `pnpm install --frozen-lockfile` (design D7). Verify: `git rev-parse HEAD` equals `origin/main` (`098e444`); `git status` shows only BACKLOG.md, ADR-005 and this change folder; nothing is staged.
- [x] 1.4 [explorer reports, main session edits] Re-run the `/api/` inventory on slice 3's main and update design.md Context. Verify: Context lists 13 routes, 11 backoffice and 2 admin client literals, 25 API test files with 245 occurrences, the console tests that assert URLs, and the comment, script and README locations.
- [x] 1.5 [main session] Rebuild the role-access delta's endpoint table from main's `openspec/specs/role-access/spec.md`: every business row at `/api/v1/`, `GET /api/health` unchanged, slice 3's four rows included. Verify: the table has 13 rows matching the 13 routes in design Context, and `pnpm exec openspec validate aim-25-api-versioning --strict` passes.
- [x] 1.6 [implementer] Baseline: `pnpm turbo run build`, then the API, base and other suites once on unchanged code. Record the per-file `expect(` count of `apps/api/test/**/*.ts`, `apps/backoffice/**/*.test.ts(x)` and `apps/admin/**/*.test.ts(x)` in `openspec/changes/aim-25-api-versioning/assertion-baseline.txt`. Verify: every suite passes; the file exists and lists every test file with a count.

## 2. Shared path constants [backend-dev]

- [x] 2.1 Add `packages/core/src/api/api-paths.ts` with `API_PREFIX`, `API_DEFAULT_VERSION`, `API_V1_BASE_PATH` (built from the first two), `API_HEALTH_PATH` and `API_DOCS_PATH` (design D3). Export it from `packages/core/src/api/index.ts` and add a unit test beside it. Verify:
  - the test asserts `API_V1_BASE_PATH === '/api/v1'`, `API_HEALTH_PATH === '/api/health'` and `API_DOCS_PATH === '/api/docs'`;
  - `pnpm --filter @whitebank-lending-mvp/core test`, `typecheck` and `lint` pass;
  - the new file imports nothing outside `src/api/`.

## 3. API: versioning switch and path users [backend-dev]

- [x] 3.1 In `apps/api/src/bootstrap.ts`, turn on `VersioningType.URI` with `defaultVersion: API_DEFAULT_VERSION` beside `setGlobalPrefix`. Import `API_PREFIX` from core instead of defining it, and derive the Swagger mount path from core's `API_DOCS_PATH` (design D1, D3). Keep the audit call first. Verify: `typecheck` and `lint` pass; `bootstrap.ts` defines no path literal.
- [x] 3.2 Mark `HealthController` `version: VERSION_NEUTRAL` (design D2). Verify: the existing health e2e tests pass at `/api/health`.
- [x] 3.3 Build the capture's `Location` header from `API_V1_BASE_PATH` (`applications.controller.ts:188`). Update the OpenAPI description that states the path (:166) (design D4). Verify: the capture e2e test asserts `Location` is `` `${API_V1_BASE_PATH}/applications/<id>` ``. The existing assertion (`applications-capture.e2e-spec.ts:81`) moves to the versioned path.
- [x] 3.4 Add the two route-access audit cases to `route-access-audit.spec.ts`: a `version: '2'` controller with no rule is reported, and a `VERSION_NEUTRAL` controller with a rule passes. Move the e2e undecorated-route check onto a versioned path (design D5). Verify: both unit cases pass, and the e2e test still shows the API refusing to start.
- [x] 3.5 Add a `v1(path)` helper to `apps/api/test/support/`, built on `API_V1_BASE_PATH`. Use it in the inline path builders of `test-app.ts`, `applications.ts` and `decision-support.ts`. Verify: no support file contains `'/api/` except through the constants.
- [x] 3.6 Replace the business path literals in every `apps/api/test/*.e2e-spec.ts` file that has one (22 of the 27 at baseline) with `v1(...)`. That includes the access matrix keys and the OpenAPI path assertion (`/api/v1/auth/sign-in`; `/api/health` stays). Tests about unversioned paths keep literal paths, or use `API_HEALTH_PATH` / `API_DOCS_PATH` (design D3). Change path literals only. Verify: the full API suite passes, and each file's `expect(` count is at least its baseline from task 1.6.
- [x] 3.7 Update the code comments that state an API path in `packages/core/src/api/` (`contracts.ts`, `applications.ts`, `review.ts`) and in the five `packages/base/src/**/dto/` files, to the versioned path. Verify: `grep -rn "/api/" packages/core/src packages/base/src` shows only versioned paths, `api-paths.ts`, health or docs paths, and `problem-details.filter.spec.ts`'s unit fixtures (design Context).

## 4. Consoles: API clients [frontend-dev]

- [x] 4.1 In `apps/backoffice/lib/api-client.ts`, build all 11 call paths from `API_V1_BASE_PATH` (imported from `@whitebank-lending-mvp/core/api`) and update the JSDoc path comments. Update `lib/api-client.test.ts`, `app/session-flow.test.tsx`, `app/api-unavailable.test.tsx` and `app/wrong-console.test.tsx` to assert the versioned URLs. Verify:
  - `pnpm --filter @whitebank-lending-mvp/backoffice test`, `typecheck`, `lint` and `build` pass;
  - the client has no `'/api/` literal;
  - each test file's `expect(` count is at least its baseline.
- [x] 4.2 Do the same in `apps/admin/lib/api-client.ts` (2 calls), `lib/api-client.test.ts` and the admin `app/session-flow.test.tsx`, `app/api-unavailable.test.tsx` and `app/wrong-console.test.tsx`. Verify: `pnpm --filter @whitebank-lending-mvp/admin test`, `typecheck`, `lint` and `build` pass; each `expect(` count is at least its baseline.
- [x] 4.3 Update the path comment in `packages/ui/src/components/application-form.tsx` to the versioned path. Verify: `grep -n "/api/" packages/ui/src -r` shows only versioned paths, and `pnpm --filter @whitebank-lending-mvp/ui typecheck` passes.

## 5. Script and README [implementer, documenter]

- [x] 5.1 [implementer] In `scripts/smoke-local.sh`, state `API_V1="/api/v1"` once at the top. Use it for every business call, including the interpolated `$API_URL/api/$console/home` and the cross-console checks. Leave the health call on `/api/health`. Verify: `bash -n scripts/smoke-local.sh` passes; `grep -n "/api/" scripts/smoke-local.sh` shows only the `API_V1` definition and the health call; the smoke run is part of the manual test (Workflow follow-up).
- [x] 5.2 [documenter] Update the README: the address table (API at `/api/v1`; docs and health unchanged), the endpoint rows including slice 3's four, and the prose mentions. Verify: every README business path is under `/api/v1/` and matches the role-access delta table; health and docs paths are unchanged.

## 6. Scenario tests from the specs [qa-tester]

Written from the spec deltas only, in `apps/api/test/` (Jest + supertest through `createTestApp`), using the core constants for versioned paths.

- [x] 6.1 api-versioning › "A v1 path works". Verify: the test passes, and fails if versioning is switched off.
- [x] 6.2 api-versioning › "Sign-in is under v1". Verify: the test passes and asserts a session token is returned.
- [x] 6.3 api-versioning › "An unversioned business path is not served", for a signed-in user and without a session, asserting `instance`. Verify: the test passes.
- [x] 6.4 api-versioning › "Unversioned sign-in starts no session". Verify: the test passes and asserts no token in the body.
- [x] 6.5 api-versioning › "An unknown version is not served" (`v2`, and `v0` as invalid input). Verify: the test passes.
- [x] 6.6 api-versioning › "Health has no version", and local-stack › "Healthy API" and "Database down" still at `/api/health`. Verify: the tests pass.
- [x] 6.7 api-versioning › "API documentation has no version", and role-access › "API documentation is public only outside production". Also assert the OpenAPI document lists the `/api/v1/` business paths and `/api/health` (design D2). Verify: the tests pass in both environments.
- [x] 6.8 role-access › "No endpoint is left without an access rule": every versioned endpoint is covered, and start-up is refused without a rule. Verify: the test passes.
- [x] 6.9 role-access › "Every role against every endpoint" over the 13-row v1 table, plus "Each staff role reaches the staff console's landing data", "Staff role is refused the admin console's data" and "Tenant administrator is refused the staff console's data" at `/api/v1/`. Verify: the matrix covers every table row and fails if a row is missing, and the three named scenarios pass.
- [x] 6.10 role-access › "Request without a session", "Tampered session", "Unusable Authorization header", "Session signed with another key" and "Public endpoints need no session", at versioned paths. Verify: the tests pass at `/api/v1/`, and the public check covers `POST /api/v1/auth/sign-in` and `GET /api/health`.
- [x] 6.11 api-errors › "Unauthenticated request" (`instance` is `/api/v1/backoffice/home`), "Same code, same type and title", and "Unknown path" (`/api/v1/does-not-exist`, `instance` asserted). Verify: the tests pass.
- [x] 6.12 local-stack › "Compose healthcheck uses the unversioned path": a test reads `compose.yaml` and asserts the API healthcheck calls `API_HEALTH_PATH`. Verify: the test passes and fails if the healthcheck path changes. The scenario's other half, the API reported healthy in a running stack, is checked in the manual test (Workflow follow-up), not here.

## 7. Integration checks [main session]

- [x] 7.1 Grep the tree for `/api/` literals outside the allowed list. The allowed list is:
  - `api-paths.ts`;
  - health and docs paths;
  - tests about unversioned paths;
  - `problem-details.filter.spec.ts` fixtures;
  - the `/srv/api/main.js` stack-trace fixture in both consoles' `app/unexpected-error.test.tsx` (a file path, not an API path);
  - `compose.yaml`'s healthcheck;
  - the smoke script's `API_V1` line;
  - README;
  - ADRs, `openspec/changes/archive/` and `docs/ai-evidence/`.

  Verify: the grep output has no other hit (design Risks).
- [x] 7.2 Compare `expect(` counts per test file with `assertion-baseline.txt`. Verify: no file has fewer, and the diff of `apps/api/test/` changes only paths plus the new tests (design Risks).
- [x] 7.3 [main session, with the human's approval] Add one row to AGENTS.md's "Where to edit" table: console API clients and API tests build paths from `API_V1_BASE_PATH` in `packages/core/src/api/api-paths.ts`, and ADR-005 governs versions. Verify: the human approved the wording before the edit, and the diff touches only that row.
- [x] 7.4 Full run: build, typecheck, lint and every suite, per "Commands in this worktree". Verify: all pass, and `pnpm exec openspec validate aim-25-api-versioning --strict` passes.

## Workflow follow-up

- `/spec-review`, then the manual test from the main checkout's Compose stack:
  - run `scripts/smoke-local.sh`;
  - sign in on both consoles;
  - capture one application and take a referred case through recommendation and approval;
  - confirm the Compose API healthcheck reports healthy.
- Code review in fresh context: the reviewer agent runs `/code-review`. Add the security-reviewer, because the change touches the route-access audit and every endpoint's path. Add the design-reviewer only if a console screen changes (none is planned).
- `docs/ai-evidence/log.md` entry for AIM-25. The human does the ownership check and commits.
- `/opsx:archive`, then check what it changed in `openspec/specs/` (role-access, api-errors, local-stack and the new api-versioning). The solutions-architect adds the `/api/v1` base path to §3 and the delivery view in `docs/architecture/`.
- The human opens the PR from the template: `[AIM-25] Serve the staff API under /api/v1`. It's meant to merge before lane A (slice 4b) and lane B (AIM-10 harness).
