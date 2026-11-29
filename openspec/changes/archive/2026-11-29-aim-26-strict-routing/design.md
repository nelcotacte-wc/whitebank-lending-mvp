# Design: AIM-26 Route the API case-sensitively and strictly

## Context

See proposal.md (Why). The routing rule goes into ADR-005 as its 2026-11-29 amendment. The requirements are the two ADDED requirements in the `api-versioning` delta.

What the code and libraries do today (checked 2026-11-29 on main `413a858`; installed versions: `@nestjs/core` and `@nestjs/platform-express` 11.2.12, `express` 5.2.1, `@nestjs/swagger` 11.4.8):
- `apps/api/src/main.ts` calls `NestFactory.create(AppModule.forRoot(config), { ...APP_CREATE_OPTIONS, logger })` with no adapter, so Nest builds a default `ExpressAdapter` around a fresh `express()`. `apps/api/test/support/test-app.ts` calls `moduleRef.createNestApplication({ ...APP_CREATE_OPTIONS, logger })` the same way. Both then call `configureApp` (`apps/api/src/bootstrap.ts`).
- `configureApp` runs the route-access audit first and throws if a route lacks an access rule. It then disables `x-powered-by`, sets the `api` prefix and URI versioning, and calls `app.use` for the request-id middleware and the request logger. It registers the JSON body parser, the validation pipe and shutdown hooks, and mounts Swagger outside production.
- Express 5 builds its application router lazily, the first time anything reads `app.router`. It passes `case sensitive routing` and `strict routing` to the router once, at that moment, and ignores later changes to those settings (`express/lib/application.js`). The first `app.use` reads it.
- `new ExpressAdapter()` calls `instance.use(...)` in its own constructor (to install its request and response hooks), so the router already exists, with both options off, by the time the constructor returns. Setting the two Express settings afterwards through the adapter's `set` changes nothing. This was found during implementation, and D1 was revised for it.
- The router (`router` 2.3, Express 5's) keeps the options as its own `caseSensitive` and `strict` properties and reads them each time a route or `use` layer is added. Nest's `ExpressAdapter.getRouteMatchingOptions()` and its middleware factory read the same two properties.
- Nest's `ExpressAdapter` supports both settings. Its `getRouteMatchingOptions()` reports `caseSensitive` and `ignoreTrailingSlash` from the live router, and Nest's middleware path matching uses them. When the router is strict, the adapter also registers a root middleware path without its trailing slash.
- Nest builds every route path with a leading slash and without a trailing one (`RoutePathFactory.create`), so `/api/health` and `/api/v1/applications` don't move under strict routing.
- Swagger, outside production only, registers `/api/docs`, `/api/docs/`, `/api/docs/index.html`, `/api/docs-json` and `/api/docs-yaml` as GET routes. It serves its assets with `useStaticAssets` under the `/api/docs` prefix, which strict routing doesn't affect. Its routes do follow case sensitivity.
- No module uses `MiddlewareConsumer.forRoutes` or `exclude`, and no app code reads the request path to decide anything. The problem-details filter and the request logger read `originalUrl` only to report it.
- Unknown paths already reach Nest's not-found handler and come back as a 404 `NOT_FOUND` problem detail (the `api-errors` spec). Guards run only on a matched route, so a path that matches no route never reaches the authentication guard, the access guard or the sign-in throttle guard.
- `apps/api/test/route-access.e2e-spec.ts` builds apps with Nest's default adapter (`appWith`) and calls `configureApp` on them only to assert that the route-access audit throws. `apps/api/test/config-secret.e2e-spec.ts` boots `main.ts` in isolation with `NestFactory.create` spied, passing every argument through.
- `apps/api` depends on `@nestjs/platform-express` but not on `express` directly.

## Goals / Non-Goals

**Goals:**
- Routing is case-sensitive and strict wherever the API runs: `main.ts`, every e2e test app, and any app that goes through `configureApp`.
- An app built without those settings refuses to start, so tests can't quietly run looser routing than production.
- The router is exact before Nest registers any route, so the result doesn't depend on the order of calls in `configureApp`.

**Non-Goals:**
- Changing any route, controller, guard, the throttle or the problem-details filter.
- Collapsing repeated slashes (`//api/v1/...`) or decoding percent-encoded path segments. Express's default handling of those stays as it is.
- Redirecting a mixed-case or trailing-slash path to the exact one. A redirect would keep the lenient behaviour visible to edge rules and hide a wrong caller (ADR-005 R5 prefers a loud 404).
- Touching the apps that `route-access.e2e-spec.ts` and `route-access-audit.spec.ts` build to exercise the audit and the guards. `route-access.e2e-spec.ts` does send requests to its default-adapter app (`appWith`), which never goes through `configureApp` and so routes leniently. That is harmless: those tests check that guards fail closed for an undecorated route, not how paths match.

## Decisions

### D1. One factory in the bootstrap builds a pre-configured Express adapter
`bootstrap.ts` exports a function that creates an `ExpressAdapter` and makes its router exact before returning it:
- It sets `caseSensitive` and `strict` to true on the router the adapter's constructor has already created (`adapter.getInstance().router`).
- It also sets the `case sensitive routing` and `strict routing` Express settings through the adapter's `set`, so the app's settings agree with its router.

`main.ts` passes the adapter as the second argument to `NestFactory.create`. `test-app.ts` passes it as the first argument to `createNestApplication`. `APP_CREATE_OPTIONS` stays as it is.

Why: the router exists once the adapter's constructor returns (see Context), so the Express settings alone come too late. Setting the router's own properties before Nest sees the adapter means every route Nest registers afterwards matches exactly, whatever Nest or `configureApp` does first. These properties are the ones Nest's adapter itself reads to report route matching options. D3 reads back the same properties the factory writes, so it catches an entry point that skips the factory, not a library change. If a later `router` or Nest version stopped honouring the properties, the Scenario e2e tests would fail (they send mixed-case and trailing-slash requests through the real app). One factory used by both entry points means the tests run the production routing.

Alternatives:
- Express settings through `adapter.set(...)` only (the original D1). This doesn't work: the adapter's constructor has already built the router. Rejected after implementation showed it.
- `app.set(...)` at the top of `configureApp`. Too late for the same reason. Rejected.
- `new ExpressAdapter(express().set(...))`. This is configured by construction and uses only public Express API, but it needs `express` as a direct dependency of `apps/api`, and adding a dependency needs the human's approval. Not taken now; it is the preferred follow-up if the human approves the dependency, and only the factory's body would change.
- Loading `express` through `@nestjs/platform-express`'s own resolution (a phantom dependency). Rejected: it hides a dependency the lockfile doesn't declare for `apps/api`.

### D2. Strict routing is on as well as case-sensitive routing
The proposal lists every caller, and none sends a trailing slash. With both settings on, a path rule at an edge or in a log only has to match the exact path. Case-sensitive only would still leave `/api/v1/auth/sign-in/` reaching sign-in, so G-39 would stay half open.

Alternative: case-sensitive only. That is the fallback if any caller had sent a trailing slash. The check found none.

### D3. `configureApp` refuses an app whose routing isn't exact
After the route-access audit and before any `app.use`, `configureApp` reads the adapter's route matching options. If routing isn't case-sensitive or still ignores a trailing slash, it throws an error that names the setting and points at the factory from D1. This follows the route audit's pattern: refuse to start rather than run looser than designed.

Why after the audit: `route-access.e2e-spec.ts` builds apps with Nest's default adapter and asserts that `configureApp` throws the audit's error. With the check placed second, those tests keep failing for the reason they test, and they don't need editing.

Alternative: rely on tests alone. The e2e suite runs `test-app.ts`, not `main.ts`, so a later edit that dropped the adapter from `main.ts` would pass every e2e test. The check plus D4 close that.

### D4. A test proves `main.ts` hands Nest the configured adapter
One new spec loads `main.ts` in isolation, as `config-secret.e2e-spec.ts` does, with `NestFactory.create` spied. The spy records the adapter it receives and then rejects, so `main.ts` stops before it opens a port or a database connection. `process.exit` is mocked. The test asserts that the recorded adapter reports case-sensitive, strict routing. It is a wiring test, not a Scenario test, so backend-dev writes it with D1 and D3. A unit test of D3's refusal goes with it.

Alternative: boot `main.ts` fully and send a mixed-case request. That needs a port and a database, and it duplicates the Scenario tests, which already run on the same adapter through `test-app.ts`. Rejected.

### D5. Scenario tests go in one new e2e file
The qa-tester writes the two requirements' scenarios in a new `apps/api/test/strict-routing.e2e-spec.ts` on `createTestApp` (and `createTestApp({ env: { NODE_ENV: 'production', JWT_SECRET } })` for the production scenarios, as `api-versioning.e2e-spec.ts` does). No existing spec is edited. That keeps the diff clear of AIM-9, which is adding API tests in the same folder.

For the sign-in scenario, the throttle's storage runs on the test app's fake clock. The test advances the clock past the 60-second window before the mixed-case attempts, so attempts from earlier tests in the file don't count. It then shows that six mixed-case attempts, more than the per-email limit of 5, leave a correct lower-case sign-in for the same email working. "Never reaches the password check" is shown by a wrong password answering 404, not 401, and a correct one starting no session.

### D6. ADR-005 gets a dated amendment, not an edit of the old one
A `2026-11-29` entry under "Amendments" states that routing is case-sensitive and strict, how it is enforced (the adapter factory and the start-up refusal), and the one exception (Swagger's `/api/docs/` outside production). It says this replaces the consequence in the 2026-11-28 entry and that the case-insensitive advice for edge, proxy and log rules no longer applies. The status line becomes "amended 2026-11-28, 2026-11-29". The 2026-11-28 text stays as the record of what was true then, which matches how ADR-001 and ADR-003 carry amendments. R1 to R7 don't change.

## Risks / Trade-offs

- [A caller outside the repo (a bookmark, a script or a tester's tool) uses a different case or a trailing slash] → It now gets a 404 problem detail that names the path it sent. Every caller in the repo was checked (proposal). The README's addresses are already exact.
- [AIM-9 merges new routes or tests that use a trailing slash or a mixed-case path] → They would fail the e2e suite after both land. Whichever branch merges second rebases and runs the full API e2e suite before the PR. AIM-9's latest commit adds no route.
- [A Nest or Express upgrade changes when the router is created or how the adapter reports its options] → The Scenario e2e tests send real mixed-case and trailing-slash requests and fail in CI before the upgrade ships. D3 and D4 catch an entry point that stops using the factory, not a library change.
- [A path rule written against the raw request target] → The API routes on the parsed path; a `#fragment` or an absolute-form target (`http://host/api/...`) still reaches the route, while today's request log and problem `instance` record the raw target (security review). The ADR-005 amendment says rules must match the parsed path. Logging the parsed path means changing the request logger and the problem-details filter, outside this change's scope, so it is recorded as a gap at archive.
- [The docs exception: `/api/docs/` still shows the docs outside production] → Swagger registers that path itself. The docs are public outside production only and absent in production (ADR-002 R5), where `/api/docs/` is 404 like everything else. Stated in the spec and the ADR amendment, not hidden.
- [Parameter values: an application id sent in upper case] → Routing doesn't decide this. Path parameters match any characters, as before, and what the handler does with the value is unchanged. No scenario is added, because the behaviour doesn't change.
- [Deadline: Sun 29 Nov 18:00] → The change is small: three source files, three new test files (`bootstrap.spec.ts`, `main-routing.e2e-spec.ts`, `strict-routing.e2e-spec.ts`) and the ADR. If it isn't merged-ready by then, the branch is left unmerged and G-39 stays a documented limitation, as the backlog entry says.

## Migration Plan

No data or schema change. The API image builds and deploys as usual. The consoles, Compose healthcheck and smoke script need no change. Rollback is reverting the commit. Local runs need the worktree's dependencies installed from the lockfile, and the e2e suite needs PostgreSQL on its own `TEST_DB_NAME` (for example `whitebank_test_aim26`). Starting a Docker stack for that waits for the human's go-ahead.
