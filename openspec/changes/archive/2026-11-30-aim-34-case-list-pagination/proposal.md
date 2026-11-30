# Proposal: Paginate the case list with a cursor

## Why

`GET /api/v1/applications` stops at 200 rows (`CASE_LIST_LIMIT`, `packages/base/src/applications/case-views.ts`) and says nothing, so case 201 and older can never be seen, and the consoles draw every row at once. The product owner's manual test raised this as question Q-1. This item closes it for real: the list is read a page at a time, with a cursor, and the consoles show 20 per page.

Ticket: AIM-34 (BACKLOG.md and `docs/product/decisions.md` are updated by the product-analyst, not by this change). It rides on the same branch, PR and single review and e2e round as AIM-32 and AIM-33, in its own commits, so it can be pulled out. PR title: "[AIM-32][AIM-33][AIM-34] Add the console shell, redesign every screen and paginate the case list". Hard stop: merged by Tue 1 Dec 08:00.

## What Changes

- **API, non-breaking (ADR-005 R3).** `GET /api/v1/applications` accepts two optional inputs, `limit` (1 to 100) and `cursor` (a case id). The response body stays the same array. When older cases remain, a `Link: <…>; rel="next"` header names the next page. With neither input the answer is as today (up to 200, no `Link`). Swagger documents both inputs and the header.
- **Keyset, not offset.** The order stays `created_at DESC, id DESC`. The cursor is the id of the last case on the page. The server reads that case (in the caller's tenant), then returns the cases after it. The queue changes all the time and cases leave a role's view as they move, so an offset would skip or repeat rows; a cursor does not.
- **A checked cursor.** A cursor that is unknown, from another tenant, or malformed, and a `limit` outside 1 to 100, answer 422 `VALIDATION_FAILED` naming the field. Unknown and other-tenant ids answer identically.
- **Booking exceptions** (`?view=booking-exceptions`) page the same way. Because the exceptions are filtered after the read, a page can hold fewer than `limit` while more may follow; the `Link` header, not the page length, says whether there is more (design D3).
- **Consoles.** The case list and the Booking exceptions tab show 20 per page, as a table and as phone cards. "Show older cases" goes to the next page; "Back to newest" returns to the first. The page says the list is newest first. No total count. The case page is not paginated.
- **E2E.** The `apps/e2e` case-count helpers follow "Show older cases", because the suite itself creates more than 20 cases.

Not changed: roles, what each role may see, the order, the case summary fields, the case page, any status or money rule, the existing index or any migration.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `loan-applications`: adds "The case list is read a page at a time", "A page cursor and limit are checked" and "The consoles show the case list 20 at a time, newest first".
- `loan-booking`: adds "The booking exceptions list pages the same way".
- `browser-journeys`: adds "Browser journeys count cases across pages".

## Impact

- Code: `packages/core/src/api` (the query contract and the `Link` helper), `packages/base/src/applications` (query DTO, repository keyset query, read service, the exceptions scan), `apps/api/src/applications` (controller, Swagger, headers), `apps/backoffice/lib/api-client.ts` and `apps/backoffice/app/(console)/cases` (page, list views, links), `packages/ui` (a small `PageLinks` component), `apps/e2e/helpers/cases.ts`.
- Tests: API e2e (`apps/api/test`) for first, next and last page, a bad and a foreign-tenant cursor, a limit out of range, stable pages while cases arrive and cases leaving the view; Vitest for the links; the e2e helpers.
- No new dependency, migration or environment variable. The existing index `applications_tenant_status_idx` is not changed (design D2).
- Architecture: updates the case list rows of `docs/architecture/09-delivery-view.md` (§13) and M2 "case views" in `03-components-and-integrations.md`. It opens no G-n and closes manual-test question Q-1.
- Review: the security-reviewer joins the single review round, because the cursor is user input.
