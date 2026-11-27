# Design: AIM-1 Walking skeleton

## Context

See proposal.md (Why). The repository holds only the pnpm workspace, Turborepo and OpenSpec. `apps/` and `packages/` are empty and `openspec/specs/` is empty, so nothing exists to stay compatible with. These constraints shape the design:

- **AGENTS.md:** enforcement lives in the API and database; synthetic data only; no secrets or personal data in logs; no new dependency without asking.
- **ADR-001:** `numeric(15,2)` amounts and `numeric(7,4)` percent rates; decimal.js through one helper; amounts travel as strings.
- **The code standards** (`.claude/skills/code-standards`).
- **The product owner's choices for this item:** JWT through `@nestjs/jwt`, passwords through `bcryptjs`, no passport, and `@nestjs/throttler` on sign-in.
- **No dev environment (A-21):** Docker Compose is the deployment.

## Goals / Non-Goals

**Goals:**
- One request path that later items reuse unchanged: browser → Next.js server → API → guards → service → PostgreSQL.
- Authorization that fails closed. A new endpoint without an access rule is refused at runtime and caught by a test.
- A seed that is safe to run on every start.
- Schema foundations later items extend with new migrations, never by editing this one.

**Non-Goals:**
- Refresh tokens, server-side token revocation, password change or reset, SSO and MFA.
- Enforcing approval authority (AIM-5). AIM-1 only stores it.
- Simulated services and their fixtures for the seeded applicants (AIM-3). The scorecard version is also AIM-3; rule set v1 here holds only the rules.
- Browser end-to-end automation. Playwright is still an open dependency decision. Page-level scenarios are covered by component tests plus a recorded manual check.
- Multi-tenant routing. One bank per deployment (prd-analysis A-12), though every row still carries `tenant_id`.

## Decisions

### D1. Where the token lives: an httpOnly cookie on the console, a bearer header from the console's server to the API

```
 browser                     Next.js server (backoffice :3001 / admin :3002)         API :3000
 -------                     -----------------------------------------------         ---------
 POST form (Server Action) -> signIn action --- POST /api/auth/sign-in {email,
                                                password, console} -------------->  verify, sign JWT
                              <------------------------- {accessToken, expiresAt, user}
 <- Set-Cookie wb_<console>_session=<JWT>; HttpOnly; SameSite=Lax; Path=/;
    Max-Age=<lifetime>; Secure (when COOKIE_SECURE=true)
 GET /  ------------------->  page reads cookie (server only)
                              GET /api/backoffice/home
                              Authorization: Bearer <JWT> ---------------------->  guards -> 200 / 401 / 403
 <- HTML (landing, sign-in redirect, or "not allowed" view)
```

- **The browser never talks to the API and never sees the token.** The cookie is httpOnly, and the console's server is the only thing that reads it and turns it into an `Authorization: Bearer` header. The API reads bearer headers only and never reads cookies.
- **Why not an API-set cookie with the browser calling the API directly:**
  - The API would need CORS with credentials.
  - The API would need its own CSRF protection.
  - Cookies are scoped by host, not port, so the API's cookie would also be sent to both consoles on `localhost`.
- **Why not a bearer token held in the browser:**
  - In localStorage, any XSS can read it.
  - In memory, it is lost on refresh, and the spec requires that scripts cannot read the token.
- **CSRF:**
  - The API is immune because a bearer header is never sent automatically.
  - On the consoles, the session cookie is `SameSite=Lax`.
  - All writes are Server Actions, and Next.js rejects a Server Action whose `Origin` doesn't match the host.
- **Two consoles on one host:** cookie names differ per console (`wb_backoffice_session`, `wb_admin_session`), so signing in to one never overwrites the other.
- **Sign-out** deletes the cookie. The JWT itself stays valid until it expires (at most 60 minutes) because there is no revocation list. This is accepted and documented: the token never left the server side of the console, and the guard re-reads the user on every request (D2).
- **Expired or invalid session:**
  - The landing page's API call returns 401. The page maps the problem code to a reason: `SESSION_EXPIRED` → `expired`; `SESSION_INVALID` and `AUTHENTICATION_REQUIRED` → `ended`. It redirects to the route handler `/session/end?reason=<reason>`, which deletes the cookie (Server Components cannot) and redirects to `/sign-in?reason=<reason>`.
  - `/sign-in` looks the reason up in a fixed map: `expired` → "Your session expired. Sign in again."; `ended` → "Your session ended. Sign in again.". Any other value shows no message. Text from the query string is never rendered.
  - `/session/end` is a GET that deletes the cookie, so another site can sign a user out by linking to it. This is accepted: it causes nothing worse than a sign-in prompt. ADR-002 records it.

### D2. Token content and checks

- **Claims:** `sub` (user id), `tid` (tenant id), `role`, `aud` (`whitebank-backoffice` or `whitebank-admin`), `iss` (`whitebank-lending-api`), `iat`, `exp`. No name, email or other personal data.
- **Signing:** HS256 with `JWT_SECRET`, at least 32 characters, or a random per-process key when it is unset outside production (D13). Verification pins `algorithms: ['HS256']`, `iss`, and `aud` to one of the two known values.
- **Lifetime:** `SESSION_TTL_MINUTES`, default 30, allowed range 1–60. Checked at start-up (local-stack spec).
- **Per-request check:** the authentication guard re-reads the user by `sub` and `tid` on every request. It refuses with 401 `SESSION_INVALID` if the user is missing or inactive, if the stored role differs from the token's role, or if the role may not use the token's console.
  - Cost: one primary-key lookup per request.
  - Gain: deactivation and role changes take effect immediately, which keeps "no refresh token" acceptable.
- **Error mapping:**
  - Expired token → 401 `SESSION_EXPIRED`.
  - Any other verification failure (malformed token, bad signature, wrong algorithm or issuer, unknown audience, unknown role) → 401 `SESSION_INVALID`.
  - No `Authorization` header → 401 `AUTHENTICATION_REQUIRED`. A header that is present but not `Bearer <jwt>` (for example `Basic …` or an empty `Bearer`) → 401 `SESSION_INVALID`.
- **Clock:** verification and signing take the time from an injected clock (`Clock` in packages/core), so expiry tests don't wait.

### D3. How roles map to routes

Roles and consoles are closed sets (`as const` objects with derived unions, persisted as strings) in packages/core:

```
Role    = loan_officer | approver | loan_operations | loan_operations_supervisor | tenant_admin
Console = backoffice | admin

CONSOLE_ROLES = {
  backoffice: [loan_officer, approver, loan_operations, loan_operations_supervisor],
  admin:      [tenant_admin],
}
```

- **Every handler declares one of two decorators:**
  - `@Public()`.
  - `@Access({ console, roles })`. `roles` must be a subset of `CONSOLE_ROLES[console]`, which a unit test checks for every route.
- **Two global guards run in order:**
  1. **Authentication** (packages/base `staff-auth`; needs JWT and the database). Skipped for `@Public()`. Otherwise it sets `request.principal = { userId, tenantId, role, console }` or throws 401 (D2).
  2. **Access** (packages/core; pure Nest metadata).
     - Deny by default: a non-public handler without `@Access` is refused with 403 `ROLE_NOT_ALLOWED`. This should never happen: a route audit (`auditRouteAccess` in apps/api) walks every registered route and fails if a handler has neither decorator or names roles outside its console. `configureApp` runs it, so the API refuses to start, and a test runs it too.
     - If `principal.console !== access.console` or `principal.role ∉ access.roles`: 403 `ROLE_NOT_ALLOWED`.
- **Record-level and authority checks** (who may see which case, approval limits) are not guards. They belong in services inside transactions (standards §9). They start in AIM-2 and AIM-5.

**Access table for this change.** The role-access spec's "every role against every endpoint" test is driven by this table.

| Endpoint | Public | Console | Roles allowed |
|---|---|---|---|
| `POST /api/auth/sign-in` | yes | — | — |
| `GET /api/health` | yes | — | — |
| `GET /api/backoffice/home` | no | backoffice | loan_officer, approver, loan_operations, loan_operations_supervisor |
| `GET /api/admin/home` | no | admin | tenant_admin |
| `GET /api/docs`, `/api/docs-json` | yes, outside production only | — | — |

**The API docs are a stated public exception.** Swagger is mounted on Express, outside Nest's handlers, so the guards and the route-metadata test never see it. It is therefore listed explicitly:
- In the role-access spec.
- In this table.
- In a test that checks `/api/docs` returns 200 outside production and 404 in production.

The Compose run is development (D9), so the judges see the docs. They describe endpoints and contain no data.

Both `home` endpoints return `{ user: { id, displayName, role }, console, upcoming: [{ key, label, item }] }`. `upcoming` lists the not-yet-built features shown as "Not built yet" on the landing page:
- **Backoffice:** "Case list" AIM-2, "Referral review" AIM-4, "Approvals" AIM-5, "Booking" AIM-7.
- **Admin:** "Simulated service controls" AIM-9.

The list is the same for every staff role in AIM-1; per-role lists come with the features.

**Pages mirror the API, they don't replace it:**
- The Next.js request interception file (`proxy.ts` in Next.js 16; confirm in the installed version's docs) only redirects to `/sign-in` when the console's cookie is missing.
- Every page then calls its API endpoint server-side. 401 → sign-in; 403 → the `NotAllowedView` with the user's role label and a "Back to sign-in" link; 200 → render.
- A user from the other console never has this console's cookie, so they land on sign-in. Signing in there returns 403 `CONSOLE_NOT_ALLOWED` (D4).

### D4. Sign-in

**`POST /api/auth/sign-in`**, body `{ email, password, console }`. Validated by a class-validator DTO: email format, max 254 characters; password non-empty, max 72 bytes in UTF-8 (`@MaxLength` counts characters, so a small byte-length validator is used); console in `Console`. Unknown fields are rejected.

bcrypt ignores everything after 72 bytes. Rejecting longer passwords keeps the system from silently accepting a password that only matches on its first 72 bytes.

**Flow:**
1. Normalise the email (trim, lower-case).
2. Look up the user by `lower(email)`. This is unique across the deployment (one bank per deployment), so sign-in needs no tenant input.
3. Always run `bcrypt.compare`. When the user is missing, compare against a fixed dummy hash, so an unknown email takes as long as a wrong password.
4. If the user is missing, inactive, or the password is wrong: 401 `INVALID_CREDENTIALS`, all with one message: "The email or password is incorrect."
5. Valid, but `role ∉ CONSOLE_ROLES[console]`: 403 `CONSOLE_NOT_ALLOWED`. The message names the right console, for example: "This account uses the staff console at http://localhost:3001." The console URLs come from config.
6. Otherwise sign the JWT (D2) and return `{ accessToken, expiresAt, user: { id, displayName, role } }`.

**Hashing:** bcryptjs with cost 12, a named constant. Seed hashing uses the same function.

### D5. Rate limiting sign-in

- `@nestjs/throttler` applies to the sign-in route only: limit 5, TTL 60 s.
- **The tracker key is the normalised email, not the IP.** Every sign-in reaches the API from a console's server, so the IP is the same container for every user. An IP key would make one person's typos lock out everyone. A per-email key limits guessing against one account and leaves other accounts alone, which is what the spec asks for.
- The guard subclass overrides `getTracker`. A request without a usable email falls back to the IP; it fails validation with 422 anyway.
- 429 responses carry `Retry-After` and code `TOO_MANY_SIGN_IN_ATTEMPTS`.
- **No `X-RateLimit-*` headers.** The throttler's default `X-RateLimit-*` headers would publish the limit on every attempt. `setHeaders: false` would also drop `Retry-After`, because the throttler sets both under the same switch. So `SignInThrottlerGuard` overrides `setResponseHeader` and lets only `Retry-After` through.
- Storage is a small in-memory fixed-window store (`ClockThrottlerStorage` in apps/api) that reads time from the injected `Clock`, so "the limit lifts after the window" is tested without waiting. It is correct for the single API instance Compose runs. More than one instance would need a shared store (Risks).

### D6. Errors

- **One global exception filter** in packages/core maps to RFC 9457 with `Content-Type: application/problem+json`.
- **Domain errors** are specific classes (`InvalidCredentialsError`, `ConsoleNotAllowedError`, …) carrying a `ProblemCode`.
- **Fixed codes:**

| Code | Status |
|---|---|
| `VALIDATION_FAILED` | 422 |
| `AUTHENTICATION_REQUIRED` | 401 |
| `SESSION_INVALID` | 401 |
| `SESSION_EXPIRED` | 401 |
| `INVALID_CREDENTIALS` | 401 |
| `ROLE_NOT_ALLOWED` | 403 |
| `CONSOLE_NOT_ALLOWED` | 403 |
| `NOT_FOUND` | 404 |
| `TOO_MANY_SIGN_IN_ATTEMPTS` | 429 |
| `DEPENDENCY_UNAVAILABLE` | 503 |
| `INTERNAL_ERROR` | 500 |

- **Problem body fields:**
  - `type` is a stable relative URI per code: `/problems/<kebab-code>`.
  - `title` is fixed per code.
  - `instance` is the request path.
  - The body also carries `code` and `requestId`.
  - Validation failures add `errors: [{ field, message }]`.
- **Validation:** `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, errorHttpStatusCode: 422, exceptionFactory })`. The factory flattens class-validator errors into `errors`.
  - A malformed JSON body (Express's body-parser `SyntaxError`, which arrives as a 400) is mapped to 422 `VALIDATION_FAILED`, matching the spec's "invalid input returns 422".
- **Bodies are JSON only.**
  - The app is created with Nest's body parsers off, and only the JSON parser is registered, at its 100 kB default limit. A form-encoded or other body is not parsed, so it fails validation with 422.
  - Body-parser's client errors (invalid JSON, too large) are http-errors objects, not Nest exceptions. The filter maps them through the same status table (413 → 422 `VALIDATION_FAILED`) and does not log them as unhandled.
  - The validation pipe also refuses an own `__proto__`, `constructor` or `prototype` key with 422 before transformation, since class-transformer would otherwise drop it silently.
- **Unknown errors** → 500 `INTERNAL_ERROR` with a fixed detail.
  - The log gets the error's `name`, `message` and `stack` with the request id, and never the raw error object. A TypeORM `QueryFailedError` carries `parameters`, which on sign-in include the email.
  - Nothing internal goes in the response.
- **Request id:** middleware takes `x-request-id` when it is a valid UUID, otherwise generates one. It returns the id in the response header and uses it as the log correlation id.
- **Logging** uses Nest `Logger`, recording method, route, status, duration and request id. Bodies and headers are never logged, so passwords and tokens cannot leak.

### D7. Data model (first migration)

All ids are `uuid`. Every table except `tenants` itself has `tenant_id uuid NOT NULL REFERENCES tenants(id)`. Every table has `created_at timestamptz NOT NULL DEFAULT now()`. `staff_users.updated_at` is set by the service on every update, through TypeORM `@UpdateDateColumn`. There is no database trigger for it.

| Table | Columns and constraints |
|---|---|
| `tenants` | `code` unique, `name` |
| `staff_users` | `email`, `display_name`, `role` (CHECK in Role values), `password_hash`, `is_active` (default true), `updated_at`. Unique index on `lower(email)`. |
| `approval_authorities` | `staff_user_id` unique FK, `max_amount numeric(15,2)` CHECK > 0, `grades text[]` CHECK non-empty and ⊆ {A,B,C,D,E} |
| `applicants` | `customer_ref` (CHECK `LIKE 'SYN-%'`, unique per tenant), `full_name`, `date_of_birth date`, `employment_type` (CHECK employed \| self_employed), `employer_name` nullable |
| `loan_products` | `code`, `version int`, `name`, `min_amount`, `max_amount`, `auto_approval_limit` (all `numeric(15,2)`), `min_tenor_months`, `max_tenor_months int`, `processing_fee_rate numeric(7,4)`. Unique (`tenant_id`, `code`, `version`). CHECKs: min ≤ max, auto limit within the amount range, tenor within 1–360. |
| `loan_product_grade_rates` | PK (`loan_product_id`, `grade`), `grade` CHECK in A–E, `monthly_add_on_rate numeric(7,4)` CHECK > 0 |
| `rule_sets` | `loan_product_id` FK, `version text`, `definition jsonb`. Unique (`loan_product_id`, `version`). |

- **Immutability:** one trigger function `forbid_update_delete()` raises an exception `BEFORE UPDATE OR DELETE` on `loan_products`, `loan_product_grade_rates` and `rule_sets` (seed-data spec). Row triggers don't fire on `TRUNCATE`, so test clean-up still works. That also means a database owner can still `TRUNCATE` these tables. This is a known limitation: the application never issues `TRUNCATE`, and only the tests do.
- **Money and rates** map through the ADR-001 `numeric` ↔ decimal.js transformer in packages/core. Entities never hold a JS `number` for money.
- **Rule set v1 `definition`:** limits that are ratios are decimal strings in fields named `maxRatio` and `maxVariance`; for example `"0.40"` means 40%. This differs on purpose from product rates, which ADR-001 R1 stores as percent (`"1.6000"`). Neither is money. The field names carry the unit so AIM-3 cannot misread one as the other.
- **v1 is final.** AIM-3 owns the decision engine. If it needs a different shape, it adds rule set v2 rather than changing v1, which the seed-data spec and the trigger both forbid.

```json
{
  "knockouts": [ { "id": "age", "minAge": 21, "maxAge": 65 }, { "id": "sanctions" }, { "id": "existing_default" } ],
  "referralTriggers": [ { "id": "dti", "maxRatio": "0.40" }, { "id": "income_mismatch", "maxVariance": "0.15" },
                        { "id": "thin_file" }, { "id": "above_auto_limit" }, { "id": "refer_band" } ],
  "bands": { "approveMinScore": 700, "referMinScore": 600 },
  "grades": [ { "grade": "A", "minScore": 740 }, { "grade": "B", "minScore": 700 }, { "grade": "C", "minScore": 600 },
              { "grade": "D", "minScore": 560 }, { "grade": "E", "minScore": 0 } ]
}
```

- **Entities and modules** live in packages/base, one Nest module per feature: `tenancy`, `staff` (users and authorities), `staff-auth` (sign-in, token, authentication guard), `applicants`, `products` (product versions and rates), `rule-sets`. Migrations go in `packages/base/src/migrations/`, hand-written; `synchronize` is false everywhere.

### D8. Keeping the seed repeatable

**Fixed identity.** Every seeded row has a constant UUID in `packages/base/src/seed/seed-ids.ts`. The tenant, users, applicants, product and rule set are always the same ids, so tests, docs and later items can refer to them.

**Insert only, never update:**
- Each insert is `INSERT … ON CONFLICT DO NOTHING` (TypeORM `.orIgnore()`), and the whole seed runs in one transaction.
- A second run therefore creates nothing and changes nothing. This includes password hashes: a new bcrypt salt would otherwise rewrite them.
- It also fits the immutability rule. Product v1 and rule set v1 are never edited; a change means a new version and a new seed row.

**Trade-off:**
- Changing `SEED_DEMO_PASSWORD` later does not change existing users. `docker compose down -v` resets, and the README says so.
- A user an admin edits (in later items) keeps the edit across restarts, which is the right behaviour for a demo.

**Ordering and safety:**
- The `prepare-database` command runs pending migrations (each in its own transaction), then the seed. The API also has separate `migrate` and `seed` scripts (standards §13) that call the same two functions.
- It refuses to seed when `NODE_ENV=production` and exits non-zero before opening a transaction.

**Where the seed values come from.** mvp-definition §3 and prototype-analysis §2–4, with these additions:
- Leo Santiago (the prototype's tenant administrator).
- `SYN-0001`…`SYN-0006` customer references.
- Synthetic dates of birth and employment that fit each applicant's intended flow.
- Ben Castro's grades A–C. mvp-definition gives only his amount (assumption A-22, added to the brief).

### D9. Docker Compose

`compose.yaml` at the root, project name `whitebank-lending`:

| Service | Image / build | Depends on | Host port | Health |
|---|---|---|---|---|
| `postgres` | `postgres:16-alpine`, named volume, init script creating `whitebank_test` | — | `${POSTGRES_HOST_PORT:-5433}` | `pg_isready` |
| `prepare-database` | api image, command `node dist/cli/prepare-database.js` (the image is a flat `pnpm deploy` of the API) | postgres healthy | — | one-shot, `restart: "no"` |
| `api` | `apps/api/Dockerfile` | prepare-database completed successfully | 3000 | `GET /api/health` |
| `backoffice` | `apps/backoffice/Dockerfile` (Next.js `output: 'standalone'`) | api healthy | 3001 | `GET /sign-in` |
| `admin` | `apps/admin/Dockerfile` | api healthy | 3002 | `GET /sign-in` |

**Clean clone, no `.env`:**
- Superseded in part by D13: each service now gets an explicit `environment:` list instead of the whole env file, and every port is bound to `127.0.0.1`.
- `api` and `prepare-database` use the long `env_file` syntax: `[{ path: .env.example, required: true }, { path: .env, required: false }]`. A real `.env` overrides the placeholders when present. This needs Compose v2.24 or later, which the README states.
- `environment:` then overrides the connection host and port for the container network (`DB_HOST=postgres`, `DB_PORT=5432`). It also sets `NODE_ENV=development` explicitly on `api` and `prepare-database`, so no image default can turn on production mode.
- Development mode means the seed runs and the API docs are served (D3). It no longer means a known signing key: see D13. The Dockerfile runtime stage does not set `NODE_ENV`.
- The consoles get only `API_INTERNAL_URL=http://api:3000`, `COOKIE_SECURE=false` and their public URLs. They never receive `JWT_SECRET` or database credentials.

**`.env.example`** holds dev-only values, each commented as such:
- `JWT_SECRET`: empty (D13). The API then uses a random key per process.
- `SEED_DEMO_PASSWORD`: the demo password the README prints.
- The database credentials.

This is a deliberate exception to standards §12 ("`.env.example` with no values"): a clean-clone, one-command run needs values. Since D13 the exception no longer covers the signing key, and the database values are reachable only from this machine.

**Images:**
- Each Dockerfile is multi-stage:
  1. `turbo prune @whitebank-lending-mvp/<app> --docker`.
  2. `pnpm install --frozen-lockfile` on the pruned lockfile (pnpm through corepack, version from `packageManager`).
  3. `turbo build --filter=<app>`.
  4. A slim `node:22-alpine` runtime, running as the non-root `node` user.
- `.dockerignore` excludes `node_modules`, build output, `.env`, `.git` and `.turbo`.

**Local development without Compose:**
- `pnpm dev` runs the API and consoles on the host against the Compose `postgres` service (`docker compose up -d postgres`).
- The API's dev script loads `.env.example`, then `.env` if present, through Node's `--env-file` and `--env-file-if-exists`. This needs Node 22.9 or later, so the root `engines` field is tightened to match. No dotenv or `@nestjs/config` is needed.
- Config is validated at start-up by a class-validator schema in `apps/api/src/config/`.

### D10. Dependencies

**Named by the product owner for this item:** `@nestjs/jwt`, `bcryptjs`, `@nestjs/throttler`.

**Group A: the reference stack in `openspec/config.yaml`,** or a package those parts require to run:
- API: `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/typeorm`, `@nestjs/swagger`, `reflect-metadata`, `rxjs`, `typeorm`, `pg`, `class-validator`, `class-transformer`, `decimal.js`.
- Web: `next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `react-hook-form`, `zod`.
- Tooling and tests: `typescript`, `jest`, `vitest`.

**Group B: not named anywhere.**

The product owner approved Groups A and B in full on 2026-11-27, after the proposal review. Any package outside these lists still needs asking.

| Purpose | Packages | If declined |
|---|---|---|
| API tests | `@nestjs/testing`, `supertest`, `@types/supertest`, `ts-jest`, `@types/jest` | No integration tests through Nest's DI; would have to boot the app by hand and use `fetch`. |
| API build and watch | `@nestjs/cli` | `tsc -b` plus `node --watch` in two processes. |
| Type definitions | `@types/node`, `@types/react`, `@types/react-dom` | None; strict TypeScript needs them. |
| shadcn/ui runtime | `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `@radix-ui/react-slot`, `@radix-ui/react-label`, `tw-animate-css` | Hand-written Tailwind primitives in packages/ui. |
| Form resolver | `@hookform/resolvers` | A small local `zodResolver` adapter. |
| Web tests | `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`, `@vitejs/plugin-react` | No component tests; page scenarios become manual-only. |
| Lint (standards §13) | `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-config-next`, `globals` | `lint` runs `tsc --noEmit` only until approved. |

Not added: passport, `@nestjs/config`, dotenv, helmet, cookie-parser (the API reads no cookies), Playwright, `server-only`.

### D11. Console apps (backoffice and admin)

The two consoles have the same structure, and the shared parts live in packages/ui:

```
app/sign-in/page.tsx           sign-in form (react-hook-form + Zod), shows API problem messages
app/sign-in/actions.ts         Server Action: validate, call API, set cookie, redirect to /
app/session/end/route.ts       deletes cookie, redirects to /sign-in?reason=...
app/(console)/page.tsx         landing: server-side GET /api/<console>/home -> LandingView | NotAllowedView | redirect
app/(console)/actions.ts       signOut Server Action
app/(console)/loading.tsx, error.tsx
lib/api-client.ts              the one typed API client: base URL from API_INTERNAL_URL, bearer from cookie,
                               problem details -> typed ApiProblem
lib/session-cookie.ts          cookie name and options (HttpOnly, SameSite=Lax, Secure per COOKIE_SECURE, Max-Age)
proxy.ts                       cookie present? else redirect /sign-in (convenience only)
```

- **packages/ui** provides `SignInForm`, `LandingView` (name, role label, sign-out, "Not built yet" list), `NotAllowedView`, `RoleLabel`, and the shadcn primitives they use. All of them are responsive from 360 px, use semantic elements and labelled inputs.
- **Shared types** for the API requests and responses (`SignInRequest`, `SignInResponse`, `ConsoleHome`, `ProblemDetails`, `Role`, `Console`, role labels) come from a framework-free subpath export, `@whitebank-lending-mvp/core/api`. That keeps the Next.js bundles free of NestJS.
- **apps/web** is one static page saying the customer site is out of the MVP's scope. It is not in Compose.

**Checked against the installed Next.js 16.4 docs (task 6.1).** D11 holds, with these notes:
- `proxy.ts` exports `proxy(request)` and `config.matcher`; `middleware.ts` is deprecated.
- `cookies()` is async, and may set or delete only in Server Actions and route handlers, which is why `/session/end` is a route handler.
- `searchParams` is a Promise in pages.
- Server Actions compare `Origin` with `Host` or `X-Forwarded-Host`. A request with no `Origin` is allowed with a warning.
- `error.tsx` receives `retry`, not `reset`.
- Because the console route has `loading.tsx`, a `redirect()` on the landing page streams: HTTP 200 with a meta refresh and a client-side redirect, not a 307. The browser still lands on `/sign-in?reason=…`, but a scripted check must follow the redirect rather than expect a 307.
- **`NotAllowedView` takes the API problem's `detail`**, which names the role, because a 403 body carries the role only there.
- **API unreachable.** The console's API client gives up after 10 seconds and maps a network failure or timeout to 503 `DEPENDENCY_UNAVAILABLE`. The landing page then shows "The service is not reachable. Try again shortly." with no page data. It keeps the cookie and does not redirect, because the session itself is still valid (role-access "API unavailable while opening a console page").

### D12. Testing approach

**Test runners and database:**
- API, core and base use Jest; the consoles and ui use Vitest.
- API integration tests use supertest against the Nest app on a real PostgreSQL database, `whitebank_test`, created by the Compose init script.
- Jest `globalSetup` runs the migrations once. Each suite truncates the seeded tables and re-runs the seed.

**Test seams:**
- An injected `Clock` drives the expiry tests.
- The throttler storage is reset between tests.
- An `it.each` over the D3 access table × the six seeded users covers "every role against every endpoint".
- A route-metadata test fails on any handler without `@Public` or `@Access`.

**Scenarios that cannot be automated without Playwright,** checked by hand at the end and recorded in the AI evidence log:
- Phone and desktop width.
- The cookie not being readable from page scripts.
- The sign-out navigation.

Each of these also has the closest automated test: cookie options asserted in a unit test, the sign-out action tested for deleting the cookie and redirecting to `/sign-in`, and view rendering tested with Testing Library.

**The clean-clone scenario** is covered by `scripts/smoke-local.sh` (bash and curl, no new dependency):
- It waits for health.
- It signs in each seeded user through the API.
- It checks each console's landing endpoint for 200, the cross-console 403s, and that both sign-in pages answer 200.
- It is run against a fresh `git clone` into a temporary folder.

### D13. Fixes from the code, security and design reviews

Decided by the product owner after the AIM-1 reviews. Each item adds or changes a scenario in the specs.

- **Signing key (security finding 1).**
  - The published placeholder let anyone forge a session, because Compose runs in development mode.
  - Now an unset or empty `JWT_SECRET` outside production means the API generates a random 32-byte key at start and logs that sessions end on restart, without printing the key.
  - Production refuses to start without `JWT_SECRET`. The old published value is refused in every mode, and `.env.example` leaves `JWT_SECRET` empty.
  - Cost: everyone signs in again after an API restart.
- **Token lifetime (security finding 4).** Verification also rejects a token with no numeric `exp`, or whose `exp - iat` exceeds 60 minutes, with 401 `SESSION_INVALID`.
- **Per-address sign-in ceiling (security finding 5).**
  - A second named throttler, keyed on the request IP, allows 60 sign-in attempts per 60 seconds across all emails. It runs before the password check, like the per-email limit.
  - Behind a console every attempt shares the console's address, so this is a global ceiling for one console, which is acceptable for an MVP. The README says so.
- **Limited database login (security finding 3).**
  - The API connects as `whitebank_app`: not a superuser, owns nothing, and has only the privileges the API needs. In AIM-1 that is SELECT on the tables it reads.
  - `prepare-database` runs as the owner. Before migrating, it creates or updates that login from `DB_APP_USER` and `DB_APP_PASSWORD`.
  - Grants live in a new migration, not the applied first one. Every later migration grants what its feature needs.
  - The test harness keeps an owner connection for set-up, and runs the app as the limited login.
- **Network exposure (security finding 2).**
  - Every published port is bound to `127.0.0.1`.
  - The API and `prepare-database` get the `DB_APP_*` values. Per-service `environment:` lists are deferred (see "Deferred").
- **Hardening headers (security finding 6).**
  - Consoles send `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, and `poweredByHeader: false`.
  - The API disables `x-powered-by`.
- **Successful sign-in (design finding 1).** The form treats an `undefined` action result as success, because Next resolves a redirecting Server Action to `undefined`, so no error is shown.
- **Console error states (code finding 6, design finding 3).** The landing page's error view shows the API's message, the request id when there is one, and a "Try again" control.
- **Code quality.** These follow the code-standards sections the reviewer cited:
  - money columns refuse values with more decimal places than the column instead of rounding them (ADR-001);
  - structured JSON logs;
  - shared limits and messages defined once in `@whitebank-lending-mvp/core/api`;
  - `Environment` moved to core;
  - `RiskGrade` used in the rule-set type;
  - the health check moved into a service;
  - the validation pipe subclassed instead of patched;
  - the sign-in DTO moved to `packages/base/src/staff-auth/dto/`;
  - the route audit covers inherited handlers;
  - unused dependencies removed;
  - `workspace:*` everywhere;
  - `passWithNoTests` removed from the apps;
  - a stronger dummy-hash test.
- **Accessibility.**
  - An `h1` on every page.
  - A "Prototype: services are simulated" label on sign-in and in the header.
  - Focus kept on submit.
  - `role="list"` and an empty state on the landing list.
  - Reduced-motion on the spinner.
  - A touch-height token and a `Badge` primitive.
- **Component files in packages/ui keep shadcn's kebab-case.** This is an accepted exception to standards §1.
- **Deferred:**
  - Moving the near-identical console code into a shared module waits for a third console (core rule 11).
  - The 5 moderate transitive `pnpm audit` advisories are accepted: none is reachable from request input.
  - Trimmed for time by the product owner:
    - Per-service `environment:` lists in Compose: `postgres` still receives the unused placeholder values from `.env.example`. They are local-only and the ports are loopback-only.
    - Passing the demo password and tokens to curl on stdin in the smoke script.
  - After this, the re-review fixes blocking findings only; anything else becomes a follow-up item.
- **Follow-ups from the re-review.** No reviewer reported a blocking finding in the code. Each of these is low or non-blocking and is left for a later item:
  - Token lifetime: also reject an `iat` in the future, and cap `exp - now` at 60 minutes. This is defence in depth, since it needs the signing key.
  - Per-address sign-in ceiling: key it on a trusted client address passed on by the console before any exposure beyond localhost. It is listed in ADR-002 Consequences.
  - App login password: send a pre-hashed SCRAM verifier, so a failed `CREATE` or `ALTER ROLE` can't write the password to the Postgres log.
  - The `api` container still receives the owner login through `env_file`. Fix it together with the deferred per-service environment lists.
  - "Sign in to continue." and the `'unknown'` request-id fallback are still copied in a few files.
  - `./testing` ships in the base build, and so in the API image.
  - Sign-in form: the error alert isn't linked to the fields; the loading pages lost `role="status"`.
  - Running `build` and `typecheck` in one turbo call can race on `.next/types`. The root scripts run them separately.

## Risks / Trade-offs

- **[JWT cannot be revoked before expiry]** → Lifetime capped at 60 minutes (default 30). The guard re-reads the user on each request, so deactivation and role changes apply at once. The token never reaches the browser's scripts. Recorded as a limitation in the README and the ADR.
- **[Per-email rate limit lets someone lock a known account out for 60 seconds]** → Short window, and demo-only accounts. Listed as a limitation. A shared store plus an IP dimension (with a trusted forwarded-for header from the consoles) is the follow-up if the app ever runs beyond one instance.
- **[In-memory throttler storage]** → Correct only for one API instance, which is what Compose runs. Documented.
- **[`.env.example` carries working dev values]** → Needed for one-command start. The signing key is no longer one of them (D13). The database credentials remain, mitigated by loopback-only ports and the API's limited login (D13).
- **[Rule set v1 shape is decided before the engine that reads it (AIM-3)]** → v1 stays as it is. If AIM-3 needs another shape it adds v2, keeping the immutability rule intact.
- **[Seeding domain tables before their features exist]** → The product owner asked for the full §3 seed in AIM-1. The tables carry only what §3 states plus identity fields; behaviour columns come with their features.
- **[Large first change: eight workspaces at once]** → Tasks are grouped by layer, with one commit per layer, and each group lands its own tests.
- **[`proxy.ts` naming or Server Action behaviour differs in the installed Next.js]** → The frontend task starts by reading the installed version's bundled docs (standards §10).
- **[bcryptjs is pure JavaScript and slower than native bcrypt]** → Cost 12 takes roughly a quarter second per check, which is acceptable for sign-in and the six seed hashes. The rate limit caps abuse.
- **[Ports 3000–3002 or 5433 already in use on a judge's machine]** → The README names the ports and how to override the Postgres host port. The console ports are fixed in this item.

## Migration Plan

This is the first deployment, so there is no data to migrate.
- **Roll forward:** `docker compose up --build`.
- **Roll back:** `docker compose down -v` and check out the previous commit.
- **Later schema changes** are new migrations; this one is never edited after it is committed.

## Open Questions

None.
