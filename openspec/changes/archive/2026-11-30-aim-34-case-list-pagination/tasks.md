# Tasks

Ticket AIM-34. Built on the shared branch (`feat/AIM-32-console-shell-redesign`) after AIM-33, in its own commits. Delegate one group at a time: backend-dev for groups 1 (apps/api, packages/base, packages/core), frontend-dev for group 2, web-e2e for group 3, and the qa-tester writes the tests from the Scenarios. Contracts first, then the implementation, then the console, then the helpers. No code before the proposal-verifier returns APPROVE. Every Scenario gets a test. Never skip, delete or loosen a test. Do not edit BACKLOG.md or `docs/product/decisions.md` (the product-analyst does). E2E runs once, after all code, and only after the product owner says so.

## 1. API (backend-dev)

- [x] 1.1 Declare the contract in `packages/core/src/api`: `limit` (optional integer 1 to 100, `@Type(() => Number)`) and `cursor` (optional `@IsUUID`) on the list query DTO, and a small pure `nextLink(path, limit, cursor, view)` that builds the relative `Link` value from validated inputs only (D4). The path comes from the shared `API_V1_BASE_PATH` constant. Verify with unit tests for the DTO rules (0, 101, "many", a non-uuid cursor, two `cursor` parameters) and for `nextLink`.
- [x] 1.2 Add the keyset read in `packages/base/src/applications`: a repository method returning the caller's cases after a cursor case with `limit + 1` rows, comparing against the cursor row inside the SQL statement (D1), and a read-service method that resolves the cursor with `findOneBy({id, tenantId})` and raises `ValidationFailedError` naming `cursor` when it is not found (D6). The plain list with neither input stays as today. Verify with integration tests for the Scenarios "First page", "Next and last page", "A last page that is exactly full", "Neither input behaves as before", "Pages stay stable while cases arrive", "A case that leaves the view between pages", "Cases created in the same millisecond are not skipped" (rows that tie on `created_at` and rows within one millisecond).
- [x] 1.3 Add the exceptions scan (D3): batches of 100 with the same keyset query, `toBookingException` per row, the three stop rules, the 500-row bound, the cursor rule. Verify with integration tests for "Exceptions in pages" and "A short page that still has a next page" (filtered-out booked-and-paid rows between failures; following the links returns every exception once), "Approver and administrator" and "An empty page that still has a next page". The scan reads one row past the bound with a single extra read per request, not a second query per batch.
- [x] 1.4 In `apps/api/src/applications`, set the `Link` header from the controller with `@Res({passthrough: true})` when the service says more exists, document `limit`, `cursor` and the header in Swagger (`@ApiQuery`, response header), and update the API docs. Verify with API e2e tests (`apps/api/test`) for every Scenario of "A page cursor and limit are checked" ("Unknown cursor", "Another tenant's case as cursor", "Malformed cursor", "Limit out of range", "Repeated cursor", "A cursor outside the caller's view still continues the list", "Tenant administrator still cannot list"), creating more than 20 cases with the owner-connection helpers, and with `pnpm --filter` build, lint and the route-access audit passing.

## 2. Consoles (frontend-dev)

- [x] 2.1 In `apps/backoffice/lib/api-client.ts` add `listApplicationsPage({view, cursor, limit})` returning `{items, next}`: read the `Link` header, take only the `cursor` value, check it is a uuid (D7). Verify with Vitest tests for a header with a cursor, no header, a malformed header and a non-uuid cursor, and with `api-client.test.ts` otherwise unchanged.
- [x] 2.2 Add `PageLinks` to `packages/ui` (nav "Case pages", "Show older cases", "← Back to newest", 44 px tall, arrow not in the name). Verify with Vitest tests for each combination and the phone width.
- [x] 2.3 Rebuild `cases/page.tsx` and the list views: ask for 20, read `searchParams.cursor` (uuid shape), render `PageLinks` under the table and the cards on the All cases and Booking exceptions tabs, show "newest first", no total, and turn the API's 422 on a cursor into the "page of cases is not available" view with "Back to newest". Verify with Vitest tests for every Scenario of "The consoles show the case list 20 at a time, newest first" (including "Phone cards page the same way" and "A page that is no longer available") and the loan-booking Scenarios "The Booking exceptions tab pages" and "An empty page that still has a next page", and the existing list suites passing unchanged.

## 3. E2E helpers (web-e2e)

- [x] 3.1 Make `apps/e2e/helpers/cases.ts` (`caseEntries`, `countCases`, `caseRows`, `expectCaseCountTwice`, `expectApplicantState`) and the fresh-stack checks (`harness/fresh-stack.ts`, `selfcheck/fresh-stack.selfcheck.ts`) follow "Show older cases" until it is gone, which the journeys `capture.spec.ts`, `duplicates.spec.ts` and `unhappy-paths.spec.ts` rely on (D8), and add the journey for "Older cases in the browser" at 1280 px. Verify by typecheck, lint and the harness test; the journeys run only in the single e2e run.

## 4. Docs and review

- [x] 4.1 Update the API section of the README and the case list rows of `docs/architecture/09-delivery-view.md` (§13) and M2 in `03-components-and-integrations.md` (the solutions-architect). Verify the documented request and header match the Swagger.
- [x] 4.2 The security-reviewer checks the cursor (tenant scope, the same answer for unknown and foreign ids, a cursor outside the role view, the `Link` header built from validated inputs only, the 422 shapes) in the single review round, with the reviewer and the design-reviewer.

## Workflow follow-up

- Proposal verification (proposal-verifier) before any code.
- The single full e2e run, the product owner's manual test, and the single review round cover this change together with AIM-32 and AIM-33.
- Archive the change on the branch after AIM-32 and AIM-33. The product-analyst updates BACKLOG.md and decisions.md. A human commits and opens the PR.
