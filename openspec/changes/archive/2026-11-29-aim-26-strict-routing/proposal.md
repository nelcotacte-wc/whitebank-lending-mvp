# Proposal: AIM-26 Route the API case-sensitively and strictly

## Why

The API matches paths without regard to letter case and ignores a trailing slash. That is Express's default, and it was true before versioning, so `/api/V1/backoffice/home` and `/api/v1/backoffice/home/` reach the same handler as `/api/v1/backoffice/home`. Nothing in the app depends on the path today: access rules, the route audit, the sign-in throttle and the production docs switch don't read it (ADR-005 amendment 2026-11-28, from the AIM-25 security review). But the PRD target's edge (§10) and any log or alert rule would match paths, and a case-sensitive rule there could be bypassed by changing the case. G-39 records this, and until now §9 and §10 have had to tell every future edge, proxy and log rule to match paths case-insensitively.

AIM-26 (BACKLOG.md, Should; a technical story with no PRD requirement, not one of the mvp-definition standards) closes G-39: the API answers only its exact paths, so a path rule written in the obvious way, lower case and without a trailing slash, can't be bypassed. It is a behaviour change for any caller that relies on the lenient matching, which is why AIM-25 left it out. The deadline is Sun 29 Nov 18:00; if it slips, G-39 stays a documented limitation.

## What Changes

- **Case-sensitive routing.** A path matches a route only with the route's exact letter case. `/api/V1/backoffice/home`, `/api/v1/Backoffice/home` and `/API/v1/auth/sign-in` answer 404 `NOT_FOUND` as a problem detail, like any other unknown path, with no session needed and no guard run. That covers the health check (`/api/HEALTH`) and the docs outside production (`/api/DOCS`) too. Parameter values, such as an application id, are matched as before. Letter case in the sign-in email (body, not path) is still ignored, as `staff-sign-in` requires.
- **Strict routing.** A path with a trailing slash no longer matches the route without it: `/api/v1/backoffice/home/` and `/api/health/` answer 404 `NOT_FOUND`.
  - **Decision: turn strict routing on.** Every caller was checked, and none sends a trailing slash:
    - the two consoles' API clients build every path from `API_V1_BASE_PATH` plus a literal with no trailing slash, and strip a trailing slash from `API_INTERNAL_URL`;
    - the API e2e helpers (`v1`, `apiPath`, `signIn`, `getStaffHome`) and every e2e spec use paths with no trailing slash;
    - the browser e2e preflight calls `/api/health`;
    - the Compose healthcheck calls `/api/health`;
    - `scripts/smoke-local.sh` calls `/api/health`, `/api/v1/auth/sign-in` and `/api/v1/<console>/home`;
    - Swagger outside production registers both `/api/docs` and `/api/docs/`, and serves its assets under a prefix that strict routing doesn't affect.

    The existing tests that send a trailing slash keep passing unchanged: `/api/` → 404 (`api-errors.e2e-spec.ts`), `/api/v1/docs/` → 404 (`api-versioning.e2e-spec.ts`) and `/api/docs/` in production → 404 (`health-and-docs.e2e-spec.ts`). `/api/docs/` outside production appears in `api-versioning.e2e-spec.ts` and `health-and-docs.e2e-spec.ts` only as a fallback when `/api/docs` redirects, which it doesn't, so no existing test checks it yet; the new scenario does. Nest builds its route paths without a trailing slash, so no controller route moves.
- **Tests run what production runs.** One function in the API bootstrap builds the Express adapter and makes the router it has just created case-sensitive and strict, before Nest registers any route. `main.ts` and the e2e test app both pass it to Nest. The bootstrap also refuses to start an app whose router is not case-sensitive and strict, just as it refuses to start one with a route that lacks an access rule.
- **Regression tests** from the backlog entry: mixed-case docs paths are 404 in production; a mixed-case sign-in answers 404 and never reaches the password check or the throttle; a mixed-case admin home called with a staff console token can't reach admin data.
- **ADR-005** gets a dated amendment (2026-11-29). It replaces the 2026-11-28 consequence ("routing is case-insensitive and ignores a trailing slash") with the new rule.
- **Nothing else changes.** No endpoint, role, status, migration, dependency or console change. Every path a caller uses today keeps working.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `api-versioning`: adds two requirements. "Paths match only in their exact letter case" carries the three regression scenarios from the backlog entry and covers health and the docs. "A trailing slash makes a different path" covers strict routing, including the one exception, the docs outside production. The existing requirement is unchanged. ADR-005, which the capability follows, holds the routing rule.

## Impact

**Modules:**

| Module | Change and why |
|---|---|
| `apps/api/src/bootstrap.ts` | Exports one factory for the Express adapter that makes the router the adapter has just created case-sensitive and strict, before Nest registers any route. `configureApp` refuses to continue if the app's router doesn't match that way (after the route-access audit, so the audit's own tests keep failing for the reason they test). |
| `apps/api/src/main.ts` | Passes the adapter from that factory to `NestFactory.create`. |
| `apps/api/test/support/test-app.ts` | Passes the same adapter to `createNestApplication`, so every e2e test runs the production routing. |
| `apps/api/src/bootstrap.spec.ts` | New unit spec: `configureApp` refuses an app built with Nest's default adapter. |
| `apps/api/test/` | Two new e2e specs: `strict-routing.e2e-spec.ts` for the new requirements' scenarios, and `main-routing.e2e-spec.ts`, which checks that `main.ts` hands Nest the configured adapter. No existing test is edited. |
| `docs/adr/005-api-versioning.md` | The 2026-11-29 amendment and the status line. |

`packages/*`, the consoles, `apps/e2e`, `compose.yaml` and `scripts/` don't change. The AGENTS.md "Where to edit" table doesn't change.

**Architecture (docs/architecture/):**
- **Read:** §1 (01-principles-and-scope), §9 (07-security), §10 (08-deployment-and-nfr), the gaps in 10-gaps-and-decisions.
- **Implements:** §9, the "path letter case" row: routing is exact, so no access rule, audit, throttle or docs switch depends on case, and no edge or log rule has to allow for it. §10 drops "edge, proxy or log rules that match paths case-insensitively" from the "must change before any exposure" list.
- **Gaps:** closes G-39. At archive, the solutions-architect updates the §9 row, the §10 list, G-39 and its row in §15, and the delivery view (AGENTS.md step 7). Opens none. G-40 (the sign-in throttle across versions) is unaffected.
- **Departure:** none.

**API:** a path that differs from a route only in letter case or a trailing slash now answers 404 `NOT_FOUND` instead of the route's response. Request and response bodies, status codes for exact paths, error codes, headers and roles are unchanged.

**Dependencies:** none added. `ExpressAdapter` comes from `@nestjs/platform-express`, already a dependency of `apps/api`, so `express` itself isn't imported.

**Database:** no change.

**Overlap with other work in flight:**
- AIM-9 (`feat/AIM-9-simulated-service-modes`) adds API tests and an admin endpoint in `apps/api`. As of its latest commit it touches none of this change's files and adds no route. Its new routes and tests get strict, case-sensitive routing once both are on main. Whichever branch merges second rebases and runs the full API e2e suite, so a trailing slash or mixed-case path in AIM-9's new tests fails there, not in production.
- AIM-28 and AIM-29 (UI/UX) touch only the frontends. The consoles' API clients are already compatible (see the caller check above).
