# Design

## Context

See proposal.md for why. What is true today (main with AIM-32 and AIM-33 applied):

- `GET /api/v1/applications` (`apps/api/src/applications/applications.controller.ts`, `@Get()`, staff roles) calls `ApplicationReadService.listForView`. The plain list reads `listInStatuses(tenantId, statuses, CASE_LIST_LIMIT)` and the Booking exceptions read does the same for `BOOKING_FAILED` and `BOOKED`, both with `take: 200` and `order {createdAt: DESC, id: DESC}` (`packages/base/src/applications/applications.repository.ts`). The role's view is an SQL `status IN (…)` (`case-views.ts`). Nothing tells the caller that rows were cut off.
- The query DTO has only `view` (`list-applications-query.dto.ts`); the global pipe rejects unknown keys with 422 `VALIDATION_FAILED` (`StrictValidationPipe`), so `limit` and `cursor` must be declared there. `transform` is on but there is no `@Type`, so `limit` needs `@Type(() => Number)`.
- Booking exceptions are filtered after the read: `toBookingException` (`booking-read-rules.ts`) drops a `BOOKED` case whose latest payout succeeded. So a page of exceptions can be shorter than the rows read.
- `applications.id` is a uuid; `created_at` is `timestamptz` (microseconds in Postgres, milliseconds in a JS `Date`).
- The existing index is `applications_tenant_status_idx ON applications (tenant_id, status, created_at DESC)`. It has no `id`.
- The consoles call the API from the server (`apps/backoffice/lib/api-client.ts`), whose `callWithResponse` returns the `Response`, so a response header can be read. The case list page and views are in `apps/backoffice/app/(console)/cases/` and the e2e helpers count rows in `apps/e2e/helpers/cases.ts`.

## Goals / Non-Goals

**Goals:**
- A reader can reach every case, a page at a time, without skipped or repeated rows, while the queue changes.
- No breaking change: callers that send neither input get today's answer.
- A cursor can never reach another tenant, and an unusable cursor gets one answer.

**Non-Goals:**
- A total count, a page-size choice in the consoles, or page numbers.
- Pagination of the case page (AIM-33's tabs deal with its length).
- Changing the order, the role views, the case summary fields or any index.

## Decisions

### D1. Keyset pagination, with the last case id as the cursor
The order stays `created_at DESC, id DESC`. A request with a `cursor` first checks that the case exists in the caller's tenant (`SELECT 1 FROM applications WHERE id = $cursor AND tenant_id = $tenant`); if not, it answers 422 (D6). It then returns the caller's cases strictly after that case, comparing against the cursor row inside the same SQL statement:

`tenant_id = $t AND status IN (…) AND (created_at, id) < (SELECT created_at, id FROM applications WHERE id = $cursor AND tenant_id = $t) ORDER BY created_at DESC, id DESC LIMIT limit + 1`

- The cursor row's `created_at` is never brought into JavaScript. The entity maps `created_at` to a JS `Date` (milliseconds), while Postgres `now()` stores microseconds; a `Date` passed back as a parameter would be rounded down, and a row from the same millisecond but a later microsecond could be skipped. Comparing in SQL keeps full precision, and the id breaks ties. A test inserts rows that share a `created_at` and rows within one millisecond.
- One extra row (`limit + 1`) tells the server whether an older page exists, without a count. It is dropped before the answer.
- Offset pagination is rejected: while someone reads, cases arrive at the top and cases leave a role's view as they change status, so an offset skips or repeats rows. The cursor keeps its place because it names a position in the order.
- A cursor case that has since left the caller's view is still a valid position (the case still exists in the tenant), so the list continues from there (D6).

### D2. The existing index is kept, and no migration is added
`applications_tenant_status_idx (tenant_id, status, created_at DESC)` lets Postgres find a tenant's rows by status quickly, but `status IN (several)` is not one ordered pass over it, and it has no `id` for the tie-break, so Postgres sorts the matching rows. At the MVP's scale (hundreds of cases) that is trivial. A covering index `(tenant_id, created_at DESC, id DESC)` would give one ordered pass at large scale; it is a new migration, which needs the human's approval, and is left as a follow-up (listed in Risks). The product owner's brief said to use the existing index; this records that the existing index serves the query but not in a single ordered scan.

### D3. Booking exceptions: scan in batches, page by what is returned
The plain list reads `limit + 1` rows in SQL. The exceptions list cannot, because a read row may not be an exception. It scans the `BOOKING_FAILED` and `BOOKED` rows of the caller's view in batches of 100 with the same keyset query, applies `toBookingException` to each, and stops when one of three things happens:
1. it has `limit + 1` exceptions: the page is the first `limit`, the cursor is the id of the last exception returned, and a `Link` is sent;
2. the rows run out: the page is what it found, and no `Link` is sent;
3. it has scanned 500 rows (the scan bound) and a further row exists (the scan reads one row past the bound to know): the page is what it found (possibly fewer than `limit`, even empty), the cursor is the id of the last row scanned, and a `Link` is sent so the reader can carry on.
With neither input the exceptions list keeps reading up to 200 rows and then filtering, as today, and sends no `Link`. This adds to the existing requirement that every failed booking appears in the exceptions list (loan-booking): paging only splits that list into pages, it never drops an exception. A page can be short, and "is there more" is answered by the `Link` header, never by the page length. The consoles show "Show older cases" whenever the API sent a `Link`. Following the `Link`s until none is sent returns every exception exactly once, which the API e2e tests check with filtered-out rows mixed in. The scan bound keeps one request from reading a tenant's whole history.

### D4. The next page is a `Link` header; the body does not change
`Link: </api/v1/applications?limit=20&cursor=<id>>; rel="next"`, with `&view=booking-exceptions` when that view was asked for. It is a relative reference (RFC 8288 allows one) built from the shared `API_V1_BASE_PATH` constant (ADR-005 R6 and R7), never from the request URL, plus the already validated inputs. The body stays the same array, so no caller breaks (ADR-005 R3: adding an optional input and a response header is not breaking). It is set the way `Idempotent-Replayed` is, with `@Res({passthrough: true})`. Swagger gets `@ApiQuery` for both inputs and a documented response header. The consoles read the API from the server, so no CORS exposure is needed; a future browser client would need `Access-Control-Expose-Headers: Link`.

### D5. Defaults
With no `limit` the answer is up to 200 cases, as today, even when a `cursor` is sent. The consoles always send `limit=20`. A `limit` of 1 to 100 is accepted; anything else is 422.

### D6. The cursor is checked, and what that reveals
Validation: `limit` is `@Type(() => Number) @IsInt @Min(1) @Max(100)`; `cursor` is `@IsUUID`. Both are optional. A malformed value fails in the DTO with 422 and the field named. A well-formed id that matches no case in the caller's tenant raises the same `ValidationFailedError` with `cursor` as the field, so unknown and other-tenant ids look identical.
A cursor that names a case in the caller's tenant but outside the caller's role view is accepted, because the case may have left the view since the previous page (the situation this design exists for). The cost, accepted and flagged for the security-reviewer: a caller who guesses a same-tenant uuid can tell from 200 versus 422 that it exists, and can see which of their own cases are older than it. No field of that case is returned, and uuids are not guessable. The administrator is still refused by the access guard (403). No new throttle is added: the list is already behind sign-in and the role guard, and a repeated `cursor` parameter arrives as an array and fails `@IsUUID` with 422.

### D7. Consoles: 20 per page, links built by the console
`api-client` gets `listApplicationsPage({view, cursor, limit})` returning `{items, next}`. It reads the `Link` header, takes only the `cursor` value out of it, checks it is a uuid, and returns it. The console builds its own link, `/cases?cursor=<id>` (plus `&view=booking-exceptions`), and never follows the API's URL. The page reads `searchParams.cursor`; the API's 422 for a cursor becomes a page that says that page of cases is not available with "Back to newest", not the generic error view. A new `PageLinks` component in `packages/ui` draws one navigation, "Case pages", under the table and the phone cards (they show the same rows): "Show older cases" when `next` is set, and "← Back to newest" on any page after the first (the arrow follows console-ux "Back links show an arrow"). Both links are at least 44 px tall. A visible line says the list is newest first. The existing client-side `newestFirst` sort is kept; it only sorts within a page. No total is shown. A page of exceptions that holds none but has a `Link` shows "No booking exceptions on this page yet" with "Show older cases", so an empty page never looks like the end. The "newest first" line is plain text next to the list; the table keeps its accessible name "Cases, newest first" so the e2e locators are unchanged.

### D8. E2E
The e2e suite itself creates more than 20 cases (it reaches APP-1024), so `apps/e2e/helpers/cases.ts` (`caseEntries`, `countCases`, `caseRows`, `expectCaseCountTwice`, `expectApplicantState`) follows "Show older cases" until it is gone, and the fresh-stack checks count across pages. The API e2e tests (`apps/api/test`) need more than 20 cases, which the seed does not provide (six applicants, one open case each), so they insert rows through the owner connection (`support/applications.ts` helpers) or close cases first. The users of the helpers are `journeys/capture.spec.ts`, `duplicates.spec.ts`, `unhappy-paths.spec.ts`, `harness/fresh-stack.ts` and `selfcheck/fresh-stack.selfcheck.ts`. No journey otherwise depends on list size.

## Risks / Trade-offs

- [Large-scale performance of the ordered read] → D2: fine at MVP scale; a covering index `(tenant_id, created_at DESC, id DESC)` is a follow-up migration that needs approval.
- [A short or empty exceptions page with a `Link`] → D3: the `Link` says whether there is more; the scan bound is 500 rows; tests cover filtered-out rows between exceptions.
- [A cursor reveals that a same-tenant uuid exists] → D6: accepted, documented, checked by the security-reviewer.
- [The 200 default stays for callers that send nothing] → deliberate (non-breaking); the consoles are the callers that change.
- [The e2e count helpers] → D8: they follow the pages; the browser-journeys delta names it.
- [Two requests for one list could differ if a case arrives between them] → by design: the cursor keeps the second page consistent with the first (tested).

## Migration Plan

No migration. One set of commits on the shared branch, separate from AIM-32 and AIM-33 so they can be reverted or dropped on their own. The API change is backward compatible, so rollback is reverting the commits.

## Open Questions

- Whether to add the covering index as a follow-up migration once the product owner approves one.
