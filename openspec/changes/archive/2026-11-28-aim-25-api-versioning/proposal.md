# Proposal: AIM-25 Version the staff API under /api/v1

## Why

Every business route sits under `/api` with no version today. A breaking change to a request or a response would have to land in the API and both consoles at once. AIM-25 (BACKLOG.md, Must technical story; no PRD requirement and not one of the mvp-definition standards) puts the business endpoints under `/api/v1`, so that a later breaking change can ship as v2 while each console moves over in its own time. ADR-005 (`docs/adr/005-api-versioning.md`) records the rule.

The change is cheapest now, while there are a handful of endpoints, and costlier with every slice. It is sequenced after slice 3 (AIM-4 + AIM-5 + AIM-6), because slice 3 edits the console API clients and the API e2e tests that this change rewrites. Slice 3 is now on main (`098e444`). This branch was fast-forwarded to it before any commit, and the inventory and the role-access table were redone against it (tasks group 1). It is meant to merge before slice 4b and the AIM-10 browser harness, which are being built on main in parallel.

## What Changes

- **BREAKING (for callers of the API, not for users):** every business endpoint moves from `/api/<path>` to `/api/v1/<path>`. That covers sign-in, the two console landing endpoints, and the applications endpoints, including slice 3's recommendation, approval-decision, offer and offer-acceptance. An unversioned business path, or one with a version the API doesn't serve, answers 404 `NOT_FOUND` as a problem detail, with no fallback to v1. Both consoles move in this same change, so no user-visible behaviour changes.
- **Unchanged paths:** `/api/health` and `/api/docs` keep their paths (version-neutral), so the Compose healthcheck and the docs link don't move.
- **One switch in the API bootstrap:** Nest's built-in URI versioning with a default version of 1, beside the existing global prefix. The health controller is marked version-neutral.
- **One shared base-path constant** in the framework-free part of `packages/core` (`@whitebank-lending-mvp/core/api`). Both console API clients and the API e2e test helpers import it, so no client or test hard-codes `/api/v1`.
- **The `Location` header after a capture** now carries the versioned path. It is built by hand today, so the switch alone wouldn't change it.
- **Unchanged guarantees:** the route-access audit still refuses to start the API if any versioned route lacks an access rule. A problem detail's `instance` carries the versioned path the caller used.
- **Docs and scripts:** the README address and endpoint tables, and `scripts/smoke-local.sh`, use the versioned paths.
- **Nothing else changes.** No behaviour changes beyond paths: no new endpoint, role, status, migration or dependency.

## Capabilities

### New Capabilities
- `api-versioning`: business endpoints are served under a version in the path (`/api/v1/`). Unversioned and unknown-version business paths are 404 problem details. Health and the API docs have no version.

### Modified Capabilities
- `role-access`: the endpoint table states `/api/v1/` paths (health stays `/api/health`). The access-rule scenario says the start-up audit covers every endpoint at every version it serves. The table was rebuilt from main after slice 3, so it carries slice 3's four endpoints (task 1.5).
- `api-errors`: the unauthenticated-request scenario states a versioned path and that `instance` carries the version segment. The unknown-route requirement names unversioned and unknown-version business paths, and its scenario uses `/api/v1/does-not-exist`.
- `local-stack`: the health requirement states that `/api/health` carries no version, so the Compose healthcheck is unchanged, and adds a scenario for that.

## Impact

**Modules:**

| Module | Change and why |
|---|---|
| `apps/api` | `src/bootstrap.ts`: turn on URI versioning (default version 1) beside `setGlobalPrefix`. `src/health/health.controller.ts`: version-neutral. `src/applications/applications.controller.ts`: build the `Location` header from the shared constant. `test/`: the e2e helpers and every e2e spec use the shared constant (25 files: 22 specs and 3 support files); new tests for the api-versioning scenarios. |
| `packages/core` | `src/api/`: one new framework-free module exporting the versioned base path and the unversioned health and docs paths, re-exported from the `./api` subpath the consoles already import. |
| `apps/backoffice`, `apps/admin` | `lib/api-client.ts` in each builds paths from the shared constant instead of `/api/...` literals; their unit tests assert the versioned URLs. No page, Server Action or UI change. |
| `scripts/smoke-local.sh` | Calls the versioned sign-in and landing paths. It's a shell script, so it can't import the constant; the path is stated once at the top. |
| `docs`, `AGENTS.md` | README address and endpoint tables. ADR-005 (Accepted 2026-11-28) records the rule. One row in AGENTS.md's "Where to edit" points console API clients and API tests at the shared constant; the main session adds it after the human approves the wording (task 7.3). |

`packages/base`, `packages/contracts`, `packages/ui` and `apps/web` don't change, apart from stale path wording in code comments, which is updated where it states a path (tasks 3.7 and 4.3).

**Architecture (docs/architecture/):**
- **Read:** §1 (01-principles-and-scope), §2–§3 (02-context-and-containers), §9 (07-security), §10–§11 (08-deployment-and-nfr).
- **Implements:**
  - §3: consoles still call the one API over REST JSON with a bearer token; only the base path changes.
  - §9: the "start-up audit of every route" control keeps covering every route, now at its versioned path. No public endpoint is added; the public set stays sign-in, health and the docs outside production.
  - §10: the Compose start order and healthcheck are unchanged.
  - §11 LND-NFR-016 (API-first, modular): a versioned contract lets the API change without breaking its callers.
- **Departure:** none. The architecture doesn't state an API versioning scheme yet. This change adds one, recorded in ADR-005, without contradicting any section. At archive, the solutions-architect adds the `/api/v1` base path to §3 and to the delivery view (AGENTS.md step 7).
- **Gaps:** closes none and opens none. G-9 (two consoles vs one shell) is unaffected; both consoles move together.

**API:** every business path gains `/v1`. Request and response bodies, status codes, error codes, headers (other than `Location`'s path) and roles are unchanged.

**Dependencies:** none added. Versioning is built into `@nestjs/common` 11, already in use.

**Database:** no change.

**Overlap with other work in flight:**
- Slice 3 (AIM-4 + 5 + 6) is on main and is included: its endpoints, console client calls and e2e files move like the rest.
- Slice 4b (lane A) and the AIM-10 browser harness (lane B) are being built on main in parallel. This change is meant to merge first. Each lane then rebases or merges onto it and uses `API_V1_BASE_PATH` for its new client calls and tests. If either lane lands first, this branch takes main again and moves that lane's paths the same way before review.

**Non-negotiables exercised:** business rules and roles stay enforced in the API (the access audit still blocks start-up); errors say what happened (404 problem details for unversioned paths); tests cover success, invalid input (unversioned and unknown version) and unauthorized calls at the new paths. None is weakened, and no test is deleted or skipped: path literals in tests are replaced, not removed.

**Out of scope:** a v2 of anything; deprecation or sunset headers (deferred by ADR-005); version negotiation by header or media type; redirects from unversioned paths; any change to request or response bodies.
