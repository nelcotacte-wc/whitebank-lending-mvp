# Tasks: AIM-26 Route the API case-sensitively and strictly

**Gate:** no code or test is written until the proposal-verifier returns APPROVE on this change (AGENTS.md step 2).

**Scope:** touch only `apps/api/src/main.ts`, `apps/api/src/bootstrap.ts`, `apps/api/test/support/test-app.ts`, the new test files named below, `docs/adr/005-api-versioning.md` and this change folder. Archive later updates `openspec/specs/api-versioning/spec.md`. No existing test is edited, skipped or loosened. No drive-by refactors.

**Dependencies:** none are added. If a task finds it needs one, stop and ask the human.

**Review rhythm:** the main session stops after each group and shows the human the diff and the group's verification output.

**Commands in this worktree** (`.claude/worktrees/explore-5`, branch `fix/AIM-26-strict-routing`):
- Install from the lockfile once: `pnpm install --frozen-lockfile`.
- Build: `pnpm turbo run build --filter=@whitebank-lending-mvp/api...`.
- API tests: `TEST_DB_NAME=whitebank_test_aim26 pnpm --filter @whitebank-lending-mvp/api test`. One file: `TEST_DB_NAME=whitebank_test_aim26 pnpm --filter @whitebank-lending-mvp/api exec jest <path>`.
- Lint and typecheck: `pnpm --filter @whitebank-lending-mvp/api lint` and `pnpm --filter @whitebank-lending-mvp/api typecheck`.
- PostgreSQL: ask the human before starting any Docker stack. Never run `docker compose up` without that go-ahead.

**Scenario references** use the spec folder and scenario name, for example api-versioning › "A mixed-case business path is not served".

## 1. Exact routing in the bootstrap and both entry points [backend-dev]

- [x] 1.1 In `apps/api/src/bootstrap.ts`, export a factory that returns an `ExpressAdapter` (from `@nestjs/platform-express`) whose router is exact before Nest sees it: `caseSensitive` and `strict` set on the router the adapter's constructor already created, plus the matching `case sensitive routing` and `strict routing` Express settings through the adapter's `set` (design D1, revised). Give it a doc comment that says why the Express settings alone come too late and that D3 guards the router properties. Verify: `bootstrap.spec.ts` shows the factory's adapter reports `{ caseSensitive: true, ignoreTrailingSlash: false }`; `typecheck` passes, and no `express` import or new dependency appears in `apps/api/package.json`.
- [x] 1.2 In `configureApp`, after the route-access audit and before the first `app.use`, refuse to continue when the adapter's route matching options aren't case-sensitive and strict. The error names the setting and the factory (design D3). Verify: a new unit spec beside the bootstrap (`apps/api/src/bootstrap.spec.ts`) shows that an app built with Nest's default adapter makes `configureApp` throw that error. The existing `route-access.e2e-spec.ts` audit cases still throw the audit's error, unedited.
- [x] 1.3 In `apps/api/src/main.ts`, pass the factory's adapter to `NestFactory.create(AppModule.forRoot(config), adapter, { ...APP_CREATE_OPTIONS, logger })`. Verify: a new spec, `apps/api/test/main-routing.e2e-spec.ts`, loads `main.ts` in isolation with `NestFactory.create` spied (as `config-secret.e2e-spec.ts` does). The spy records the adapter and rejects, with `process.exit` mocked, and the test asserts the recorded adapter reports case-sensitive, strict routing (design D4). `config-secret.e2e-spec.ts` passes unedited.
- [x] 1.4 In `apps/api/test/support/test-app.ts`, pass the factory's adapter to `moduleRef.createNestApplication(adapter, { ...APP_CREATE_OPTIONS, logger })`. Verify: the full API suite passes with no existing test edited. That includes the existing trailing-slash cases: `/api/` 404 in `api-errors.e2e-spec.ts`, `/api/v1/docs/` 404 in `api-versioning.e2e-spec.ts`, and `/api/docs/` 404 in production in `health-and-docs.e2e-spec.ts`.
- [x] 1.5 Run lint and typecheck for `apps/api`. Verify: both exit 0 with no warnings.

## 2. Scenario tests [qa-tester]

Written from the `api-versioning` delta's Scenarios only, in a new `apps/api/test/strict-routing.e2e-spec.ts` on `createTestApp`. The production scenarios use `createTestApp({ env: { NODE_ENV: 'production', JWT_SECRET } })` (design D5). Assertions use the shared path helpers and constants and state the mixed-case or trailing-slash variants as literals derived from them.

- [x] 2.1 Test api-versioning › "A mixed-case business path is not served": three variants, `instance` as sent, and the exact path still 200. Verify: the test passes. Check once by hand that it catches lenient routing: build the test app with Nest's default adapter and bypass the D3 refusal temporarily (otherwise the D3 error is what fails), see the test fail on the routing, then restore both.
- [x] 2.2 Test api-versioning › "A mixed-case sign-in never reaches the password check or the rate limit": advance the fake clock past the 60-second window first; six mixed-case attempts with correct and wrong passwords each 404 (none 401 or 429, no token); then a correct lower-case sign-in for the same email starts a session. Verify: the test passes.
- [x] 2.3 Test api-versioning › "A mixed-case admin path cannot reach admin data with a staff console session" and › "A mixed-case admin path is not served to an administrator either": 404 problem details with none of the landing fields; the exact admin path still 200 for Leo Santiago. Verify: the tests pass.
- [x] 2.4 Test api-versioning › "Mixed-case documentation paths are not served in production" and › "A mixed-case documentation path is not served outside production". Verify: the tests pass, and `/api/docs` is still shown outside production.
- [x] 2.5 Test api-versioning › "A mixed-case health path is not served". Verify: the test passes, and `/api/health` still answers 200.
- [x] 2.6 Test api-versioning › "A business path with a trailing slash is not served", › "Sign-in with a trailing slash starts no session" and › "Health with a trailing slash is not served". Verify: the tests pass, and each exact path still works.
- [x] 2.7 Test api-versioning › "Documentation with a trailing slash outside production" and › "Documentation with a trailing slash in production". Verify: the tests pass.
- [x] 2.8 Run the full API suite, lint and typecheck. Verify: all green, no existing test edited, skipped or loosened (`git diff --stat` shows only the files in Scope).

## 3. ADR and verification [main session]

- [x] 3.1 Add the 2026-11-29 amendment to `docs/adr/005-api-versioning.md` and update its status line (design D6). Verify: the amendment states the rule, the enforcement (factory and start-up refusal) and the docs exception, and says it replaces the 2026-11-28 consequence. R1 to R7 are unchanged (`git diff` shows additions only, plus the status line).
- [x] 3.2 Run `pnpm exec openspec validate aim-26-strict-routing --strict`. Verify: it passes.
- [x] 3.3 Manual check against a running API on this branch, with the human's go-ahead for any stack: `curl` `/api/v1/backoffice/home` (401 without a token), `/api/V1/backoffice/home` (404), `/api/v1/backoffice/home/` (404), `/api/health` (200), `/api/HEALTH` (404). Verify: the statuses match, and each 404 body is `application/problem+json` with code `NOT_FOUND`.

## Workflow follow-up

- /spec-review, then the reviewer agent (/code-review) and the security-reviewer agent, which this change needs because it touches the sign-in path and the routing contract. Repeat until each is clean.
- Write the AIM-26 entry in `docs/ai-evidence/log.md`.
- Hand the human suggested commits, one per layer, each with `[AIM-26]`: the planning documents (this change and ADR-005), then `apps/api`. The human commits.
- Archive (/opsx:archive) on the branch and check what it changed in `openspec/specs/api-versioning/spec.md`.
- The solutions-architect closes G-39 and updates its §15 row, the §9 "Path letter case" row, the §10 "must change before any exposure" list and the delivery view.
- Product analyst: AIM-26 status and "Change:" line in BACKLOG.md.
- Before the PR: if AIM-9 merged first, rebase and rerun the full API suite.
- Deadline Sun 29 Nov 18:00. If it can't be met, stop, tell the human, and leave G-39 as a documented limitation.
