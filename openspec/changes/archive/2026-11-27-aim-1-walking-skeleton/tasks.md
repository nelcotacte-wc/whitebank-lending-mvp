# Tasks: AIM-1 Walking skeleton

Dependencies: the product owner approved Groups A and B in design.md D10 on 2026-11-27. Anything outside those lists needs asking first.

Scenario references use the spec file and scenario name, for example staff-sign-in › "Wrong password". Agent hints in brackets say which project agent owns the task.

## 1. Workspace scaffold [implementer]

- [x] 1.1 Create the eight workspaces, each with `package.json` named `@whitebank-lending-mvp/<name>` and the scripts `build`, `lint`, `test`, `typecheck` (and `dev` for apps):
  - `apps/api`, `apps/backoffice`, `apps/admin`, `apps/web`
  - `packages/core`, `packages/contracts`, `packages/base`, `packages/ui`

  Internal dependencies use `workspace:*`. Verify: `pnpm -r ls --depth -1` lists all eight.
- [x] 1.2 Add `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, decorators enabled for Nest packages) and per-workspace tsconfigs that extend it. Verify: `pnpm typecheck` passes on the empty workspaces.
- [x] 1.3 Extend `turbo.json` with `dev` (persistent, no cache) and `typecheck`. Add root scripts `dev` and `typecheck`. Tighten `engines.node` to `>=22.9`. Verify: `pnpm build` and `pnpm typecheck` run all eight workspaces through turbo.
- [x] 1.4 Install the Group A packages and the approved Group B packages (design D10) with pnpm into the workspaces that use them. Verify: `pnpm install --frozen-lockfile` succeeds on a fresh `node_modules`, and no package outside D10 appears in any `package.json`.
- [x] 1.5 Add the shared ESLint flat config per standards §13 (or the `tsc --noEmit` fallback if lint packages were declined) and wire `lint` in every workspace. Verify: `pnpm lint` exits 0 with zero warnings.

## 2. Shared contracts: packages/core and packages/contracts [backend-dev]

- [x] 2.1 In packages/core, define the closed sets and their tables: `Role`, `Console`, `CONSOLE_ROLES`, role labels ("Loan officer" …), and `ProblemCode` with its status, title and type per code (design D6). Verify: a unit test asserts every code has a status, title and `/problems/<kebab-code>` type, and every role belongs to exactly one console.
- [x] 2.2 Add the framework-free API types subpath `@whitebank-lending-mvp/core/api`: `SignInRequest`, `SignInResponse`, `ConsoleHome`, `ProblemDetails`, `Role`, `Console` and role labels. Verify: a test or lint rule confirms the subpath imports nothing from `@nestjs/*`, `typeorm` or `next`.
- [x] 2.3 Add the `Clock` interface and a system clock. Add the ADR-001 money helper (decimal.js) and the `numeric` ↔ decimal transformer. Verify with unit tests:
  - Round-trip of "1000000.00" and "1.2000".
  - Rejection of JS numbers and non-numeric strings.
  - Half-up rounding to the centavo.
- [x] 2.4 Add the `@Public()` and `@Access({ console, roles })` decorators and the deny-by-default `AccessGuard` (design D3). Verify with unit tests:
  - No metadata → `ROLE_NOT_ALLOWED`.
  - Console mismatch → `ROLE_NOT_ALLOWED`.
  - Role outside `roles` → `ROLE_NOT_ALLOWED`.
  - `@Access` with no principal on the request → denied, so a wrong guard order fails closed.
  - Matching console and role → allowed.
  - `@Public` → allowed without a principal.
- [x] 2.5 Add the domain error base class with `ProblemCode`, the global problem-details exception filter, the validation `exceptionFactory` (422 with `errors[]`), the malformed-JSON → 422 mapping, the 404 mapping, and the 500 fallback (design D6). Verify with unit tests:
  - Each error kind gives `application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, `code` and `requestId`.
  - The 500 body has no stack or message from the original error.
- [x] 2.6 Scaffold packages/contracts with an `index.ts` and a README line saying the first port arrives in AIM-3. Verify: `pnpm --filter @whitebank-lending-mvp/contracts build` passes.

## 3. Database: schema, entities and modules in packages/base [backend-dev]

- [x] 3.1 Add the TypeORM data source options factory (reads `DB_*`, `synchronize: false`, migrations path), shared by the API and the `prepare-database` command. Verify: a unit test builds options from a sample env without connecting.
- [x] 3.2 Write the first migration (design D7):
  - The seven tables with `tenant_id NOT NULL` FKs, CHECK constraints and unique indexes, including `lower(email)`.
  - The `forbid_update_delete()` trigger on `loan_products`, `loan_product_grade_rates` and `rule_sets`.
  - A `down` that drops everything in reverse order.

  Verify: migrations run up and down cleanly on `whitebank_test`.
- [x] 3.3 Add entities and one Nest module per feature (`tenancy`, `staff`, `applicants`, `products`, `rule-sets`) with intent-named repository methods. Money and rate columns use the core transformer. Verify: `pnpm --filter @whitebank-lending-mvp/base typecheck` and build pass.
- [x] 3.4 Set up the Jest database test harness:
  - `globalSetup` runs migrations on `whitebank_test`.
  - A per-suite helper truncates the seeded tables and re-seeds.
  - The connection comes from `DB_*` test variables documented in the README.

  Verify: an empty smoke test connects and passes.
- [x] 3.5 Test the schema constraints. Verify these tests pass:
  - seed-data › "Record without a tenant is refused".
  - seed-data › "Editing rule set v1 is refused".
  - seed-data › "Deleting the product version is refused".
  - The CHECK constraints refuse an unknown role, an unknown grade, a `customer_ref` not starting with `SYN-`, and min amount > max amount.

## 4. Seed and prepare-database command [backend-dev]

- [x] 4.1 Add `seed-ids.ts` (fixed UUIDs) and the seed data module, per mvp-definition §3 and design D8:
  - Tenant WhiteBank.
  - The six staff with emails on `whitebank.test`.
  - Authorities for Rina (1000000.00, A–C) and Ben (250000.00, A–C).
  - Applicants `SYN-0001`…`SYN-0006`.
  - Personal loan v1 with its rates, and rule set v1.

  Verify: the module exports data only, with no I/O, and a unit test checks there are six staff, six applicants and five grade rates.
- [x] 4.2 Implement `runSeed(dataSource, { demoPassword, environment })`:
  - One transaction.
  - `INSERT … ON CONFLICT DO NOTHING` for every row.
  - Passwords hashed with the shared bcrypt function (cost 12).
  - Refuses `production` before opening a transaction.

  Verify: tests in 4.4.
- [x] 4.3 Add `apps/api/src/cli/prepare-database.ts`: validate config, run pending migrations (each in its own transaction), run the seed, exit 0. On failure, log the failing step without secrets and exit non-zero. Add the API scripts `migrate`, `seed` and `prepare-database` calling the same functions. Verify: running `prepare-database` twice against `whitebank_test` exits 0 both times, and `migrate` and `seed` each run alone.
- [x] 4.4 Write seed integration tests. Verify these pass:
  - "Seeded staff exist with their roles"
  - "Seeded passwords are stored only as hashes" (no plain text in `password_hash`; `bcrypt.compare` with the demo password is true)
  - "Approver authorities"
  - "Applicants exist"
  - "Product limits and pricing" (exact strings)
  - "Rule set v1 content"
  - "Tenant id on every record"
  - "Second run is a no-op" (row counts and full row snapshots, including password hashes, equal after the second run)
  - "Seed in production mode" (non-zero exit, message, zero rows)

## 5. API: configuration, errors, sign-in and access [backend-dev]

- [x] 5.1 Add the config schema in `apps/api/src/config/`:
  - Required `DB_*` and `JWT_SECRET` (at least 32 characters).
  - `SESSION_TTL_MINUTES` (1–60, default 30).
  - `NODE_ENV`.
  - The console public URLs.
  - Refuse the `.env.example` placeholder secret in production.
  - Error messages name the variable and never print its value.

  Verify with unit tests: local-stack › "Missing JWT secret" and "Placeholder secret in production"; out-of-range TTL is refused.
- [x] 5.2 Write `main.ts` and the root module:
  - Global prefix `api`.
  - `ValidationPipe` with 422 (standards §9).
  - The problem-details filter.
  - Request-id middleware and request logging (method, route, status, duration, request id; no bodies or headers).
  - `enableShutdownHooks()`.
  - No CORS.
  - Swagger at `/api/docs` outside production.
  - The unknown-error log entry holds the error's name, message and stack only.

  Verify with integration tests:
  - role-access › "API documentation is public only outside production": 200 without a session in development, 404 in production.
  - The 500 log entry contains no query parameters.
- [x] 5.3 Add `GET /api/health` (`@Public`): 200 with the database up, 503 `DEPENDENCY_UNAVAILABLE` when the database is unreachable. Verify: integration tests local-stack › "Healthy API" and "Database down".
- [x] 5.4 Implement `staff-auth` in packages/base:
  - Sign-in service per design D4: normalised email, dummy-hash compare for unknown users, `INVALID_CREDENTIALS`, `CONSOLE_NOT_ALLOWED` with the right console's URL.
  - JWT signing and verification per D2, with the injected `Clock`.
  - The global authentication guard: re-reads the user; maps errors to `AUTHENTICATION_REQUIRED`, `SESSION_INVALID` and `SESSION_EXPIRED`.

  Verify: unit tests for claim content (no personal data), pinned algorithm, issuer and audience, and the dummy-hash path.
- [x] 5.5 Add `POST /api/auth/sign-in` (`@Public`, sign-in DTO) with the throttler guard. The throttler tracker key is the normalised email (5 per 60 s, `Retry-After`, `TOO_MANY_SIGN_IN_ATTEMPTS`). Verify: tests in 5.8.
- [x] 5.6 Add `GET /api/backoffice/home` and `GET /api/admin/home` with `@Access` per the design D3 table, returning `ConsoleHome` with the `upcoming` list. Register both global guards in order: authentication, then access. Verify: tests in 5.9.
- [x] 5.7 Write the route-metadata test: walk every registered route and fail when a handler has neither `@Public` nor `@Access`, or when `@Access.roles` is not a subset of `CONSOLE_ROLES[console]`. Verify: role-access › "No endpoint is left without an access rule" passes, and fails when a temporary undecorated test route is registered in the test module.
- [x] 5.8 Write sign-in integration tests. Verify these pass:
  - staff-sign-in › "Loan officer signs in to the staff console"
  - "Every seeded staff role can sign in to its console"
  - "Email is matched without regard to letter case"
  - "Wrong password"
  - "Unknown email gets the same answer as a wrong password"
  - "Inactive user cannot sign in"
  - "Loan officer tries the admin console"
  - "Tenant administrator tries the staff console"
  - "Missing password and malformed email"
  - "Password too long" (73 bytes, including a multi-byte case)
  - "Unknown console"
  - "Sixth attempt in a minute is refused"
  - "Another account is not blocked"
  - "The limit lifts after the window" (throttler time controlled in the test)
  - "No password material in responses"
  - "Sign-in failure is logged without secrets" (captured logger output contains neither the submitted password nor a token)
- [x] 5.9 Write access integration tests. Verify these pass:
  - role-access › "Request without a session"
  - "Tampered session"
  - "Session signed with another key"
  - "Public endpoints need no session"
  - "Each staff role reaches the staff console's landing data"
  - "Staff role is refused the admin console's data"
  - "Tenant administrator is refused the staff console's data"
  - "Every role against every endpoint" (`it.each` over the D3 table × six users)
  - "User deactivated during a session"
  - "Role changed during a session"
  - staff-sign-in › "Expired session is refused by the API" (injected clock)
- [x] 5.10 Write error-shape integration tests. Verify these pass:
  - api-errors › "Unauthenticated request"
  - "Same code, same type and title"
  - "Missing required field"
  - "Unexpected field"
  - "Body that is not valid JSON"
  - "Unknown path"
  - "Database unavailable during a request" (data source destroyed mid-test; 500 `INTERNAL_ERROR`; response `x-request-id` equals the logged entry's id; no stack or SQL in the body)

- [x] 5.11 Fix the two defects the QA pass found, and accept JSON bodies only (design D6, added after review):
  - Map body-parser client errors (too large, invalid JSON) to 422 `VALIDATION_FAILED`, not 500.
  - Refuse an own `__proto__`, `constructor` or `prototype` key with 422.
  - Create the app with body parsers off and register only the JSON parser, in `main.ts` and in the test harness.

  Verify with tests:
  - The two failing QA tests now pass, unchanged.
  - api-errors › "Body larger than the API accepts".
  - api-errors › "Form-encoded sign-in is refused".
  - role-access › "Unusable Authorization header".
  - The full API suite is green.

- [x] 5.12 Stop publishing the sign-in limit (design D5, added after spec review): `SignInThrottlerGuard` overrides `setResponseHeader` so only `Retry-After` is sent. Verify with a test: staff-sign-in › "Sign-in responses do not publish the limit"; the full API suite stays green.

## 6. Consoles and shared UI [frontend-dev]

- [x] 6.1 Read the installed Next.js version's bundled docs for the request interception file, `cookies()`, Server Actions and route handlers, and note any difference from design D11 in the change before building. Verify: the note exists, or "no difference" is recorded in the AI log entry.
- [x] 6.2 Set up packages/ui: Tailwind CSS 4 theme tokens, the shadcn/ui primitives in use (Button, Input, Label, Card, Alert), and `cn()`. Then add:
  - `SignInForm`: react-hook-form + Zod, inline field errors, submit disabled while pending, shows the API problem `detail`.
  - `LandingView`: name, role label, "Sign out", the "Not built yet" list with no links.
  - `NotAllowedView`: role label, no page data, "Back to sign-in".
  - `RoleLabel`.

  Verify with Vitest + Testing Library:
  - Field errors render from a 422 `errors[]`.
  - The 401, 403 `CONSOLE_NOT_ALLOWED` and 429 messages render.
  - `LandingView` shows the name and role (role-access › "Loan officer lands on the staff console" and "Tenant administrator lands on the admin console" at component level).
  - Upcoming items render as "Not built yet" without links (role-access › "Not-yet-built features are labelled").
  - `NotAllowedView` shows the role and none of the page data (role-access › "Page whose data the API refuses").
- [x] 6.3 In apps/backoffice, add:
  - `lib/session-cookie.ts`: cookie name `wb_backoffice_session`; HttpOnly, SameSite=Lax, Path=/, Max-Age from `expiresAt`, Secure from `COOKIE_SECURE`.
  - `lib/api-client.ts`: `API_INTERNAL_URL`, bearer from the cookie, problem details → typed `ApiProblem`.

  Verify with unit tests:
  - The cookie options include `httpOnly: true` (the automated half of staff-sign-in › "Session token not readable by page scripts").
  - The client sends `Authorization: Bearer` and maps 401, 403 and 422 bodies.
- [x] 6.4 In apps/backoffice, add:
  - The sign-in page and Server Action: send `console: "backoffice"`, set the cookie, redirect to `/`.
  - `/session/end` route handler.
  - The landing page: server-side `GET /api/backoffice/home`. 200 → `LandingView`; 401 `SESSION_EXPIRED` → `/session/end?reason=expired`; other 401 → `/session/end?reason=ended`; 403 → `NotAllowedView`.
  - The sign-in page's message from a fixed reason map; unknown reasons show nothing.
  - The sign-out Server Action.
  - `proxy.ts` (no cookie → `/sign-in`).
  - `loading.tsx` and `error.tsx`.

  Verify with Vitest tests:
  - staff-sign-in › "Console asks the user to sign in again": 401 `SESSION_EXPIRED` → redirect target, and the sign-in page shows "Your session expired. Sign in again."
  - role-access › "Console says the session ended": 401 `SESSION_INVALID` → `ended`, and the page shows "Your session ended. Sign in again."
  - An unknown `reason` value renders no message.
  - role-access › "Signed-out user opens a console page": no cookie → `/sign-in`.
  - staff-sign-in › "Sign out of the staff console" (the automated half): the sign-out action deletes `wb_backoffice_session` and redirects to `/sign-in`.
- [x] 6.5 Repeat 6.3–6.4 in apps/admin with `wb_admin_session`, `console: "admin"` and `GET /api/admin/home`. Verify: the same tests pass for the admin app, plus role-access › "Loan officer opens the admin console" (no admin cookie → sign-in; `CONSOLE_NOT_ALLOWED` message rendered from the API problem).
- [x] 6.6 Make apps/web a single static page stating the customer site is outside this MVP, with no sign-in or forms. Verify: a Vitest render test covers local-stack › "Customer site placeholder".

- [x] 6.7 Pin down the console's behaviour when the API is unreachable (design D11, added after spec review; the behaviour already exists). Verify with tests in apps/backoffice and apps/admin: role-access › "API unavailable while opening a console page" (network failure and timeout → the message, no page data, no redirect, cookie kept).

## 7. Docker Compose and run docs [implementer]

- [x] 7.1 Add `.env.example`:
  - Dev-only values, each commented: `DB_*`, a placeholder `JWT_SECRET` of at least 32 characters, `SESSION_TTL_MINUTES=30`, `SEED_DEMO_PASSWORD`, `COOKIE_SECURE=false`.
  - Console public URLs and `POSTGRES_HOST_PORT=5433`.

  Add `.dockerignore`. Verify: no real secret appears, and `.env` stays git-ignored.
- [x] 7.2 Add multi-stage Dockerfiles for api, backoffice and admin (turbo prune → frozen install → build → slim non-root runtime). Next.js uses `output: 'standalone'`. Verify: `docker compose build` succeeds from the repository root.
- [x] 7.3 Add `compose.yaml` per design D9:
  - The `postgres` service with an init script creating `whitebank_test`.
  - One-shot `prepare-database`.
  - `api`, `backoffice` and `admin` with health checks and `depends_on` conditions.
  - The `env_file` long syntax.
  - Consoles receive no secrets.
  - `NODE_ENV=development` set explicitly on `api` and `prepare-database`.

  Verify: `docker compose config` shows no `JWT_SECRET` in the backoffice and admin services, and shows `NODE_ENV=development` on api and prepare-database.
- [x] 7.4 Add `scripts/smoke-local.sh` (bash + curl):
  - Wait for health.
  - Sign in each seeded user through the API.
  - Check each landing endpoint returns 200, the two cross-console 403s, and both `/sign-in` pages return 200.
  - Exit non-zero on any failure.

  Verify: it passes against a running stack and fails when the API is stopped.
- [ ] 7.5 Write the root README:
  - Prerequisites (Docker Compose v2.24 or later, Node 22.9 or later, pnpm through corepack).
  - The one command, and the console and API addresses.
  - The seeded accounts and demo password.
  - Reset with `down -v`.
  - Port overrides.
  - How to run `pnpm dev` and `pnpm test` against the Compose database.
  - What is simulated or not built yet.
  - Known limitations: JWT not revocable before expiry; per-email throttle; in-memory throttler store; cross-site sign-out through GET `/session/end`; `COOKIE_SECURE=false` over plain HTTP in the local run; TRUNCATE not blocked by the immutability trigger; manual-only page checks.

  Verify: every command in the README is run as written during 8.1–8.3.

## 8. Integration checks and item records

- [x] 8.1 Clean-clone run:
  1. `git clone` the branch into a temporary folder with no `.env`.
  2. Run `docker compose up --build`.
  3. Run `scripts/smoke-local.sh`.

  Verify: local-stack › "Clean clone to signed-in user" passes; record the output in the AI log entry.
- [ ] 8.2 Restart and failure checks. Verify, and record the results:
  - local-stack › "Restart keeps one copy of the seed": `down`, then `up`, then the smoke script, then a count of `staff_users` = 6.
  - "Reset to a fresh seed": `down -v`, then `up`.
  - "API starts only after migrations and seed succeed": run `prepare-database` with `NODE_ENV=production` overridden; confirm `api`, `backoffice` and `admin` do not start and the log names the refusal.
- [x] 8.3 Root tasks: with the Compose `postgres` running, run `pnpm build`, `pnpm lint` and `pnpm test` from the root. Verify: local-stack › "Root tasks pass"; each exits 0 and turbo lists all eight workspaces.
- [ ] 8.4 Manual browser check, at 360 px and 1280 px, in the backoffice (as Paolo Tan) and the admin console (as Leo Santiago). Verify each item below and record the results in the AI log entry:
  - role-access › "Landing page at phone width": name, role and sign-out visible with no horizontal scroll.
  - staff-sign-in › "Session token not readable by page scripts": `document.cookie` in devtools does not show the session cookie, and local storage is empty.
  - staff-sign-in › "Sign out of the staff console": sign-out leads to sign-in, and reopening `/` goes back to sign-in.
- [x] 8.5 Write ADR-002 "Staff sign-in and sessions" in `docs/adr/`. It covers JWT in an httpOnly console cookie with a bearer header to the API, the claims, the per-request user re-read, console separation, the per-email throttle, the public API docs outside production, and the stated limitations (no revocation, per-email lock-out, in-memory throttler, cross-site sign-out through GET `/session/end`, TRUNCATE not blocked by the immutability trigger). Verify: the ADR cites D1–D5 and the proposal-verifier accepts it in the next review.
- [x] 8.6 Update product docs. Verify: each file shows the change in `git diff`.
  - `docs/product/brief.md` assumptions log:
    - A-22: Ben Castro's grades A–C.
    - A-23: the loan operations supervisor is its own role, not a flag on loan operations (prd-analysis suggested a flag).
  - `docs/product/mvp-definition.md` §9: resolve the "Open: sign-in mechanism" line by pointing to ADR-002.
  - `docs/product/decisions.md`: a dated entry for sign-in.
  - `BACKLOG.md` AIM-1: Status and `Change: openspec/changes/aim-1-walking-skeleton`.
- [x] 8.7 Draft the AIM-1 entry in `docs/ai-evidence/log.md`: task and context, what Claude produced, how it was verified (8.1–8.4 outputs), what was corrected. Leave the ownership check for the human. Verify: the entry follows the AIM-0 entry's headings.

## 9. Fixes from the code, security and design reviews (design D13)

Order: 9.1–9.5 [backend-dev] and 9.6 [frontend-dev] in parallel, then 9.7 [implementer], then 9.8 [qa-tester], then 9.9.

- [x] 9.1 [backend-dev] Signing key per D13:
  - An unset or empty `JWT_SECRET` outside production means a random 32-byte key per process, plus a start-up log line that never shows the key.
  - Production refuses to start without `JWT_SECRET`.
  - The old published value (`dev-only-placeholder-jwt-secret-change-me`) is refused in every mode.

  Verify with updated config unit tests covering each case.
- [x] 9.2 [backend-dev] Token lifetime: verification rejects a token with no numeric `exp`, or with `exp - iat` over 60 minutes, as `SESSION_INVALID`. Verify with unit tests in session-token.service.spec.
- [x] 9.3 [backend-dev] Add a per-address sign-in ceiling: a second named throttler keyed on the request IP, 60 per 60 s, checked before the password, still sending only `Retry-After`. Verify: existing throttle tests stay green.
- [x] 9.4 [backend-dev] Limited database login:
  - A shared `ensureAppRole` in packages/base/src/database, used by `prepare-database` (as the owner, before migrating) and by the test harness. It creates or updates `DB_APP_USER` with LOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE and NOINHERIT, and sets `DB_APP_PASSWORD`.
  - A new migration granting `whitebank_app` SELECT on the AIM-1 tables. Do not edit the first migration.
  - The API config reads `DB_APP_USER` and `DB_APP_PASSWORD`.
  - The test harness keeps an owner connection for reset and seed, and runs the app as the limited login.

  Verify: base and API suites green, and `prepare-database` still exits 0 twice.
- [x] 9.5 [backend-dev] API hardening and code quality (D13):
  - `x-powered-by` disabled.
  - Health check moved into a service in packages/base.
  - `MAX_EMAIL_LENGTH`, `MAX_PASSWORD_BYTES` and the shared messages defined once in `@whitebank-lending-mvp/core/api`.
  - Structured JSON logging (Nest `ConsoleLogger` with `json: true`; constant messages plus fields).
  - `Environment` moved to core, and `SeedOptions.environment` typed with it.
  - Seed rows typed with `QueryDeepPartialEntity`.
  - `RiskGrade` used in `RuleSetDefinition`.
  - The money transformer refuses values with more decimal places than the column.
  - Validation pipe as a subclass; the misplaced comment moved.
  - Sign-in DTO moved to `packages/base/src/staff-auth/dto/` without `!:`.
  - Route audit covers inherited handlers, uses flat helpers, and gives empty roles their own message.
  - HTTP status constants instead of literals.
  - `main.ts` catches start-up failures, logs them and exits 1.
  - Dummy-hash test asserts cost 12.
  - A comment explaining why `./testing` ships in the base build.

  Verify: unit tests for the transformer, the dummy hash and the route audit; lint, typecheck and all suites green.
- [x] 9.6 [frontend-dev] Consoles and shared UI (D13):
  - The sign-in form treats an `undefined` action result as success.
  - The landing error view shows the API message, the "Request id" and a "Try again" control.
  - Consoles send `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY` and `Referrer-Policy: same-origin`, with `poweredByHeader: false`.
  - Accessibility:
    - an `h1` on every page;
    - a "Prototype: services are simulated" label on sign-in and the landing header;
    - focus kept on submit;
    - `role="list"` and an empty state on the landing list;
    - `motion-reduce` on the spinner.
  - A touch-height token and a `Badge` primitive used by `RoleLabel`.
  - HTTP status constants in the API clients.
  - `passWithNoTests` removed from the three apps.
  - The admin session-cookie test name fixed.

  Verify: ui, backoffice, admin and web build, lint, typecheck and tests green.
- [x] 9.7 [implementer] Workspace and stack (trimmed for time, see D13 "Deferred"):
  - All internal dependencies `workspace:*` (then `pnpm install`).
  - Unused dependencies removed: `@whitebank-lending-mvp/contracts` from api, `tw-animate-css` from ui.
  - `.env.example`: `JWT_SECRET` empty, with a comment; `DB_APP_USER=whitebank_app` and `DB_APP_PASSWORD` added.
  - `compose.yaml`: every port bound to `127.0.0.1`, and the API and `prepare-database` get the `DB_APP_*` values (keep the `env_file` approach).
  - `scripts/smoke-local.sh` checks that every published port is on `127.0.0.1`.
  - README: a short note on the random key per start (sign in again after a restart), loopback-only ports and the app login.

  Verify: a clean-copy `docker compose up --build` reaches healthy and the smoke script passes.
- [x] 9.8 [qa-tester] Scenario tests for the scenarios added after review:
  - local-stack:
    - "No JWT secret outside production"
    - "Missing JWT secret in production"
    - "Published example secret is refused"
    - "API login cannot change the schema"
    - "API login reads what it needs"
  - seed-data: "The API's database login cannot change published versions"
  - staff-sign-in:
    - "Many different emails from one address"
    - "Session without a valid lifetime is refused"
    - "Successful sign-in in the console shows no error"
  - role-access:
    - "Unexpected error on a console page"
    - "API unavailable while opening a console page" (the "Try again" control)
    - "Console pages cannot be framed"
    - "Responses do not name the server software"

  "Published ports are loopback only" is checked by the smoke script in 9.7.

  Verify: every listed scenario is named in a passing test.
- [x] 9.9 Re-run root `pnpm build`, `pnpm lint` and `pnpm test`, and a clean-copy Compose run with the smoke script. Then one re-review round with the reviewer, security-reviewer and design-reviewer agents; fix blocking findings only, and record the rest as follow-ups (no new hardening in AIM-1). Verify: all green, and no blocking finding open.

## Workflow follow-up

- Run /spec-review, the manual test, /code-review, and the security-reviewer (this change touches sign-in, roles, config and dependencies) until each is clean.
- The human writes the ownership check, commits one commit per layer (groups 1–8), and opens the PR `[AIM-1] Seeded staff sign in to a console that runs with one command`.
- Archive the change after merge so the five capabilities land in `openspec/specs/`.
