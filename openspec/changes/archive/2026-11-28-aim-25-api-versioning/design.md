# Design: AIM-25 Version the staff API under /api/v1

## Context

See proposal.md (Why). The binding rules are in ADR-005 (Accepted 2026-11-28). The requirements are in the `api-versioning` spec and the MODIFIED deltas for role-access, api-errors and local-stack.

What the code does today (explorer sweep, 2026-11-28, on main `098e444`, which includes slice 3):
- `apps/api/src/bootstrap.ts` defines `API_PREFIX = 'api'` and `API_DOCS_PATH = 'api/docs'`. `configureApp` runs the route-access audit, then `setGlobalPrefix('api')`, and mounts Swagger at `api/docs` outside production. `main.ts` and the e2e test app (`apps/api/test/support/test-app.ts`) both call `configureApp`, so tests route exactly as production does. Nothing calls `enableVersioning`.
- Controllers serve 13 routes, the same 13 rows as the role-access table:
  - `auth`: sign-in.
  - `health`.
  - `backoffice` and `admin`: one landing route each.
  - `applications`: form-options, capture, list, detail and replay, plus slice 3's recommendation, approval-decision, offer and offer-acceptance.
- Only `applications.controller.ts` imports `API_PREFIX`, to build the `Location` header by hand (`/api/applications/<id>`, :188). Its OpenAPI description repeats that path (:166).
- No route is registered outside a Nest controller. The simulated adapters, slice 3's e-signature included, expose no HTTP routes.
- The route-access audit (`apps/api/src/access/route-access-audit.ts`) walks every controller in the `ModulesContainer` and checks each handler that has `PATH_METADATA`. It labels routes `Controller.method` and never reads the prefix or the path, so versioning metadata doesn't change what it checks.
- The problem-details filter (`packages/core/src/http/problem-details.filter.ts:59`) sets `instance` from `originalUrl` without the query string. It already reports the full mounted path, so a versioned call reports `/api/v1/...` with no code change. An unknown route is already a 404 `NOT_FOUND` problem.
- Each console has one `lib/api-client.ts`. The base URL comes from `API_INTERNAL_URL` and has no path. Each call states a literal `/api/...` path: 11 in backoffice (4 of them from slice 3), 2 in admin. Server Actions and route handlers go through the client and state no paths.
- Console tests that assert URLs:
  - backoffice: `lib/api-client.test.ts` (14 lines), plus `app/session-flow.test.tsx`, `app/api-unavailable.test.tsx` and `app/wrong-console.test.tsx`;
  - admin: `lib/api-client.test.ts`, plus the same three `app/` tests.
- Both consoles depend on `@whitebank-lending-mvp/core` and import only its framework-free `./api` subpath. The package root pulls in Nest, so the consoles can't use it.
- API e2e: 22 spec files and 3 support files under `apps/api/test/` contain 245 `/api` occurrences. They include an access matrix keyed by strings such as `'GET /api/applications/:id'`, exact `instance` asserts (`api-errors`), and the OpenAPI path keys and docs 404 list (`health-and-docs`). The support files build paths inline (`decision-support.ts`, `applications.ts`, `test-app.ts`); no path helper exists yet.
- `packages/core/src/http/problem-details.filter.spec.ts` feeds arbitrary paths to the filter as unit fixtures. They aren't routes, so they stay as they are.
- Code comments state paths in `packages/core/src/api/` (`contracts.ts`, `applications.ts`, `review.ts`), five `packages/base` DTOs and `packages/ui/src/components/application-form.tsx`.
- Other places that state paths:
  - `scripts/smoke-local.sh` builds paths inline, including `$API_URL/api/$console/home`;
  - the README has its address table, endpoint rows and prose mentions;
  - `compose.yaml` states only `/api/health`;
  - ADR-002 R5 states only `/api/docs`.

## Goals / Non-Goals

**Goals:**
- One switch decides the version for every business route. A new controller is v1 without doing anything.
- One place states each path prefix, shared by the API, both consoles and the API tests.
- The existing tests prove the same behaviour at the new paths, and new tests prove the routing rules.

**Non-Goals:**
- Running two versions side by side. Nothing is v2 yet; ADR-005 R4 covers that when it happens.
- Changing the audit, the guards, the filter or any response body.
- Rewriting archived change folders or the AI evidence log, which record what was true at the time.

## Decisions

### D1. Nest URI versioning in `configureApp`, not a longer global prefix
`configureApp` calls `app.enableVersioning({ type: VersioningType.URI, defaultVersion: API_DEFAULT_VERSION })` next to `setGlobalPrefix(API_PREFIX)`. Nest's default `v` prefix gives `/api/v1/...`. Because `main.ts` and the e2e test app both go through `configureApp`, the tests route exactly as production does.

Alternative considered: `setGlobalPrefix('api/v1', { exclude: ['health'] })`. It's a one-line change, but it can't serve one controller at v1 and another at v2, which ADR-005 R4 needs. It also hides health's special case in an exclude list instead of on the controller. Rejected.

### D2. Health is version-neutral on the controller; the docs stay outside Nest
`HealthController` becomes `@Controller({ path: 'health', version: VERSION_NEUTRAL })`, so it answers at `/api/health` only. `/api/v1/health` is a 404 (`api-versioning` scenario "Health has no version"). Swagger is mounted on the HTTP adapter by `SwaggerModule.setup`, which ignores the global prefix and versioning, so `/api/docs` and `/api/docs-json` keep their paths. The OpenAPI document lists the versioned business paths (`/api/v1/auth/sign-in`) and `/api/health`. The updated `health-and-docs` e2e test asserts both, so if the Swagger module behaves otherwise, that test shows it before review.

### D3. Path constants live in `packages/core/src/api/api-paths.ts`
A new framework-free module, re-exported from `packages/core/src/api/index.ts`:

```ts
export const API_PREFIX = 'api';
export const API_DEFAULT_VERSION = '1';
export const API_V1_BASE_PATH = '/api/v1';      // built from the two above
export const API_HEALTH_PATH = '/api/health';
export const API_DOCS_PATH = '/api/docs';
```

- `bootstrap.ts` imports `API_PREFIX` and `API_DEFAULT_VERSION` from here and stops defining its own. Its `API_DOCS_PATH` (no leading slash, as `SwaggerModule.setup` takes it) is derived from the shared one, so each path is stated once.
- Both `lib/api-client.ts` files build each call as `` `${API_V1_BASE_PATH}/applications` `` and so on.
- The API e2e support gets a small `v1(path)` helper built on `API_V1_BASE_PATH`. Every spec uses it, including the access matrix keys. Tests that are *about* an unversioned path (the 404 cases, health, docs) keep literal unversioned paths or use `API_HEALTH_PATH` / `API_DOCS_PATH`. That's the point of those tests.
- `scripts/smoke-local.sh` can't import TypeScript, so it states `API_V1="/api/v1"` once at the top.

The name says v1 on purpose. A single `API_BASE_PATH` that later changed to v2 would move both consoles and every test at once, which is what ADR-005 R4 rules out. When v2 exists, `API_V2_BASE_PATH` is added, and each console switches the calls it has moved.

Alternative: `packages/contracts`. Neither console depends on it, and it holds ports, not HTTP paths. Rejected.

### D4. The `Location` header uses the shared base path
`applications.controller.ts` sets `Location` to `` `${API_V1_BASE_PATH}/applications/${id}` ``. It's the only path the API writes into a response, and the versioning switch can't see a hand-built string. If the applications controller ever gets a v2, that version builds its own header. Deriving the version from the request was considered and rejected as more machinery than one call site needs.

### D5. The route-access audit stays as it is and gains a test
The audit checks handlers, not paths, so it covers versioned routes without a change (role-access delta, "No endpoint is left without an access rule"). The unit spec (`route-access-audit.spec.ts`) gains two cases:
- a controller with an explicit `version: '2'` and no access rule is reported;
- a `VERSION_NEUTRAL` controller with a rule passes.

The existing e2e check that the API refuses to start with an undecorated route moves to a versioned test controller.

### D6. Problem details need no code change
`instance` already comes from `originalUrl`. The e2e asserts change to the versioned paths, and the new 404 tests assert `instance` for an unversioned path (`api-versioning`) and for `/api/v1/does-not-exist` (`api-errors`).

### D7. Gate, base and re-inventory before any code
The branch carried only uncommitted planning documents (BACKLOG.md, ADR-005, this change) until slice 3 reached main. With no commits on the branch, it was fast-forwarded to main (`098e444`), and there was no history to merge or rewrite. The explorer then re-ran the inventory (Context), because slice 3 added endpoints, client calls and e2e files.

The role-access delta's endpoint table is rebuilt from the merged main spec, with every business row at `/api/v1/`, before the specs are archived. The same holds if slice 4b or the AIM-10 harness lands first.

### D8. One PR, API and consoles together
API and consoles change in the same PR and the same Compose build, so no deployed console ever calls a path the API no longer serves. A console call left on an old path would get a 404 problem at run time. The console unit tests assert every client URL, so a missed path fails there first.

## Risks / Trade-offs

- [Slice 4b or AIM-10 adds `/api/...` literals after the inventory] → Task 1.4 redid the sweep on slice 3's main. If a lane lands first, this branch takes main again and the sweep is repeated. Task 7.1 greps the whole tree for `/api/` literals outside the allowed list before review. After this change lands, AGENTS.md's "Where to edit" points new client code and tests at `API_V1_BASE_PATH` (task 7.3), so later slices start from the constant.
- [Swagger lists unversioned paths, or moves `/api/docs-json`] → The updated `health-and-docs` e2e test asserts both. If it fails, fix the setup (for example Swagger's `useGlobalPrefix` option) without changing the docs path.
- [Unversioned business paths now give 404 where they gave 401 or 403] → Intended (ADR-005 R5). No path leaks information: the 404 is the same with or without a session. The tests that expected 401 or 403 move to versioned paths and keep their assertions.
- [A big mechanical diff in the e2e tests hides a weakened assertion] → Tasks change path literals only. The reviewer compares assertion counts per file before and after (task 7.2). No test is deleted, skipped or loosened.
- [The role-access table goes stale if a lane adds endpoints before this merges] → Task 1.5 rebuilt it on slice 3's main; it is rebuilt the same way if main moves. The verifier and reviewer check it against the merged controllers.

## Migration Plan

Local Compose only (A-21). Build and start the stack as usual; the API and both consoles change together. Rollback is reverting the PR. There's no data or migration to undo.

## Open Questions

None that would change the specs or tasks. Whether Swagger needs an extra option to list versioned paths is answered by the test in task 6.7 (D2).
