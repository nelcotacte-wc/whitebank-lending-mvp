# Tasks

Ticket AIM-35. Built on the shared branch after AIM-34, in its own commits (it is the first item cut). Delegate one group at a time: backend-dev for group 1 (apps/api, packages/base, packages/core), frontend-dev for group 2 (apps/admin, packages/ui), web-e2e for group 3, and the qa-tester writes tests from the Scenarios. Contracts first, then the implementation, then the pages, then the helpers. No code before the proposal-verifier returns APPROVE. Every Scenario gets a test. Never skip, delete or loosen a test. Do not edit BACKLOG.md or `docs/product/decisions.md`. E2E runs once, after all code, and only after the product owner says so. Do not touch the product owner's running stack: API database tests use a separate database or container.

## 1. API (backend-dev)

- [x] 1.1 Declare the contracts in `packages/core/src/api`: the users response (`id, displayName, email, role, console, isActive, authority`) and the credit policy response (product, rule set, scorecard projections with decimal-string money and rates, D2 and D3), plus the role-to-console rule if it is not already shared. Verify with unit tests for the types' shape and for the console mapping.
- [x] 1.2 In `packages/base`, add a read module: a users read method with an explicit column list over `staff_users` for the principal's tenant, left-joined to `approval_authorities` (never `password_hash` or `tenant_id`), a credit policy read using the existing newest-version repositories, and the whitelisting mappers including the typed `jsonb` projections (D2, D3). Verify with integration tests for the Scenarios "Users response fields", "Only the caller's tenant", "Credit policy response" and the seeded values (Rina Aquino up to 1000000.00, Ben Castro up to 250000.00, product PL v1 limits, rule set v1 bands 700 and 600 and grade minimums A 740 to E 0, scorecard v1 base 552); the left join to `approval_authorities` is on the staff user id; the 404 for a write method is checked as `application/problem+json`; the "inactive user" case inserts an inactive user in the API test, and with a key-set test per element.
- [x] 1.3 In `apps/api/src`, add the two controllers (D1) with `@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })`, register them, document both in Swagger, and update the README API table. Verify with API e2e tests: a new block per route in `apps/api/test/access.e2e-spec.ts` ("Tenant administrator reads both", "Staff roles are refused" for each of the four staff roles, "No session is refused", "There is no way to change data through these paths" for POST, PUT, PATCH and DELETE), the route-access audit ("Both routes are in the route-access audit") and "Swagger documents both"; run them against a separate test database, never the running e2e stack.

## 2. Admin console (frontend-dev)

- [x] 2.1 Add `getUsers` and `getCreditPolicy` to `apps/admin/lib/api-client.ts` with strict `zod` schemas in the style of the simulated-services calls. Verify with Vitest tests for a valid body, a missing field, an extra unexpected field and a 403.
- [x] 2.2 Add the Users and roles page (D4): header, "Read only", `DataTable` with an authority column, the inactive state in words, no secrets. Verify with Vitest tests for every Scenario of "The admin console lists users and roles, read only" at 1280 and 360 px (class level for the width) and "Header and label"; the seed has no inactive user, so "An inactive user reads as inactive" uses a stubbed users response.
- [x] 2.3 Add the Credit policy page (D4): product, rule set and scorecard panels, the grade rates, the named versions, the replay line, exact money. Verify with Vitest tests for every Scenario of "The admin console shows the credit policy in force, read only" at 1280 and 360 px and "Nothing to edit".
- [x] 2.4 Update the admin navigation (three links) and `ADMIN_ITEMS_NOT_IN_RELEASE` (the shared three plus "Editing users" and "Editing credit policy"), D5. Verify with Vitest tests for the console-shell Scenarios "Administrator navigation" and "The admin console lists its own items too" as AIM-35 words them, and the existing shell and frame tests passing unchanged except the admin list assertions the delta names.

## 3. E2E (web-e2e)

- [x] 3.1 Add an admin journey at 1280 and 360 px: Leo's navigation lists the three pages and each opens with its heading and "Read only"; Users and roles lists six users with no password text; Credit policy shows the three named versions and the replay line. Update the AIM-32 admin sign-in journey if it asserts the old navigation. Verify by typecheck, lint and the harness test; the journey runs only in the single e2e run.

## 4. Docs and review

- [x] 4.1 Update `docs/architecture/07-security.md` (§9, the two routes), `docs/architecture/09-delivery-view.md` (§13) and the README API table (the solutions-architect and documenter). Verify the documented routes match the Swagger.
- [x] 4.2 The security-reviewer checks the staff list and policy exposure in the single review round: the explicit column list and whitelist (no hash, session, token or tenant id), tenant scope, the 401 and 403 paths, the absence of any write path, and the `jsonb` projection.

## Workflow follow-up

- Proposal verification (proposal-verifier) before any code.
- The single full e2e run, the product owner's manual test and the single review round cover this change with AIM-32, AIM-33 and AIM-34.
- Archive AIM-32 first, then this change (its `console-shell` delta is written against main with AIM-32 applied). The product-analyst updates BACKLOG.md and decisions.md. A human commits and opens the PR.
- If the 08:00 stop cannot be met, revert these commits (split the shared-file hunks) and list AIM-35 as a deferral.
