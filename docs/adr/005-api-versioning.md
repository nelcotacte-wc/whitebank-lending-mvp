# ADR-005: API versioning

Status: Accepted (2026-11-28); amended 2026-11-28

## Context
The staff API serves two consoles, the staff console (backoffice) and the admin
console. Each console's server calls the API, and the API e2e tests call it too.
Today every route sits under the global prefix `/api` with no version
(`apps/api/src/bootstrap.ts`), so a breaking change to a request or response would
have to land in the API and both consoles in one step. AIM-25 asks for the staff API
under `/api/v1` so that a later breaking change can ship as v2 while the consoles move
over one at a time.

Two parts of the API are not business endpoints and are read by things other than the
consoles:
- `/api/health`, which the Compose healthcheck calls (`compose.yaml`);
- `/api/docs`, the API docs, public outside production and mounted outside Nest's
  handlers (ADR-002 R5).

NestJS 11, already in use, has built-in versioning (`app.enableVersioning`), so no new
dependency is needed.

Options considered:
- URI versioning (`/api/v1/...`): the version shows in every log line, problem detail
  and browser network tab, and needs nothing from callers beyond the path.
- Header or media-type versioning: keeps paths stable, but hides the version from logs
  and makes a wrong or missing header fail in ways that are harder to see.
- No versioning until a breaking change arrives: cheapest now, but the first breaking
  change would then have to move every path and break both consoles at once.

## Decision
- R1: The API uses URI versioning: business endpoints are served at `/api/v<n>/...`.
  - It uses Nest's built-in versioning (`VersioningType.URI`) with a default version of
    `1`, switched on in `apps/api/src/bootstrap.ts` beside the global prefix.
  - A route that declares no version is version 1. A controller or handler declares a
    version only when it differs from the default.
- R2: Health and the API docs are version-neutral: `/api/health` and `/api/docs` keep
  their paths, so the Compose healthcheck and any bookmark of the docs don't move.
  - Health is marked `VERSION_NEUTRAL`. The docs are mounted outside Nest's handlers
    and are not versioned.
  - Nothing else is version-neutral unless a later ADR says so.
- R3: Only a breaking change bumps the version. A breaking change is one that would
  make an existing caller fail or misread a response: a removed or renamed path, field
  or enum value; a field whose type, format or meaning changes; a new required input;
  or a changed status code or error code for the same situation. Adding an endpoint, an
  optional input or a response field is not breaking and stays in the current version.
- R4: When a new version ships, the old version stays served alongside it until both
  consoles have moved to the new one. It is then removed in its own change.
- R5: A business path with no version, or with a version the API doesn't serve,
  returns 404 as a problem detail, like any other unknown path. There is no fallback
  from an unversioned path to v1.
- R6: The version is part of the path for every other rule:
  - the route-access audit (ADR-002 R5) covers every versioned route and still refuses
    to start the API if one lacks an access rule;
  - a problem detail's `instance` carries the versioned path the caller used.
- R7: Callers don't hard-code the version. The consoles' API clients and the API e2e
  test helpers take the base path from one shared constant.

Deferred: `Deprecation` and `Sunset` response headers on an old version, and any
version negotiation. Revisit when a second version exists.

## Consequences
- Every business path changes once, from `/api/...` to `/api/v1/...`. Behaviour is
  otherwise unchanged. The change touches the API bootstrap, both consoles' API
  clients, the API e2e tests and the specs that state paths (role-access, local-stack,
  api-errors).
- A breaking change can ship as v2 without breaking a console that still calls v1.
- Serving two versions means two sets of handlers to keep correct and access-ruled
  until the old one is removed. R4 keeps that window short.
- Callers that use an unversioned path after the switch get a 404, not a redirect, so a
  missed call site fails loudly in tests rather than working by accident.

## Amendments

### 2026-11-28: sign-in throttle across versions (deferred) and case-insensitive routing
Both came from the security review of `aim-25-api-versioning`. Neither changes R1 to R7.

- Deferred, before a v2 sign-in ships: the sign-in throttle (ADR-002 R7) keys its budget by
  controller and handler as well as by email or address, so a v2 sign-in handler served
  next to v1 (R4) would get its own budget and double the attempts allowed. Before then,
  key the throttle by email and address only, so every version shares one budget, and test
  that alternating attempts between v1 and v2 reach the combined limit.
- Consequence: routing is case-insensitive and ignores a trailing slash. That is Express's
  default and was already true before this ADR, so `/api/V1/...` reaches the same handler
  as `/api/v1/...`. Access rules, the route audit, the sign-in throttle and the production
  docs switch don't depend on the path, so a different case bypasses none of them. Any
  future edge, proxy or log rule that matches paths must match them case-insensitively.
  Making routing case-sensitive is a behaviour change and is left to its own backlog item.
