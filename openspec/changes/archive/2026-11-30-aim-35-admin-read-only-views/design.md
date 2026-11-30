# Design

## Context

See proposal.md for why. What is true today (main with AIM-32, AIM-33 and AIM-34 applied):

- The admin console has one page, Simulated services (`apps/admin/app/(console)/page.tsx`). Its navigation is hard-coded in `apps/admin/app/console-shell.tsx` (a single link) and its "Not in this release" items come from `ADMIN_ITEMS_NOT_IN_RELEASE` (`packages/ui/src/components/items-not-in-release.ts`). The API's admin home lists no features.
- The admin API pattern is `apps/api/src/simulated-services/simulated-service-modes.controller.ts`: `@Controller('admin/simulated-services')`, a class-level `@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })`, Swagger 401 and 403, and a wrapper object in the body. The route-access audit (`apps/api/src/access/route-access-audit.ts`) fails any route that declares no access. Staff roles get 403 `ROLE_NOT_ALLOWED`; no session gets 401 `AUTHENTICATION_REQUIRED`.
- Users: `staff_users` (`packages/base/src/staff/staff-user.entity.ts`) holds id, tenant_id, email, display_name, role, `password_hash` (bcrypt, `select: false`), is_active and timestamps. There is no salt, token, session or lockout column; sessions are signed tokens, not rows. Approver authority is `approval_authorities` (one row per approver: `max_amount numeric(15,2)`, `grades text[]`). The application role can read both tables, so the explicit column list in a query is the only guard against selecting the hash.
- Credit policy: `loan_products` (code, integer version, amount and tenor limits, auto-approval limit, `processing_fee_rate` as a percent), `loan_product_grade_rates` (monthly add-on rate per grade, percent), `rule_sets` (version, a `jsonb` definition) and `scorecards` (append-only, `jsonb` definition). "In force" means the newest version; there is no `is_active` and no effective date (`products.repository.ts`, `rule-sets.repository.ts`, `scorecards.repository.ts`). A decision record stores the product, rule set and scorecard it used, and a replay reproduces it (`decision-record.entity.ts`, `GET …/decision-record/replay`).
- Money is returned as decimal strings (ADR-001). The seed holds six users, two approvers (Rina Aquino up to 1000000.00, Ben Castro up to 250000.00, both for grades A, B and C), one product (PL v1), rule set v1 and scorecard v1.

## Goals / Non-Goals

**Goals:**
- Two read-only admin pages and the two API endpoints behind them, exposing only the fields shown.
- The same authorisation as the simulated-services endpoints, with the route-access audit and the role matrix covering both.

**Non-Goals:**
- Any write path, edit form, user management or policy editing.
- Showing a decision's own versions (the case page already does), the history of old versions, or effective dates.
- A new table, migration, dependency or environment variable.

## Decisions

### D1. Two small controllers in the existing admin pattern
`AdminUsersController` (`admin/users`) and `AdminCreditPolicyController` (`admin/credit-policy`), each with the class-level `@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })`, one `@Get()` and the Swagger 401 and 403 decorators, registered in `app.module.ts` with the simulated-services controller. Paths come from `API_V1_BASE_PATH` (ADR-005). No route accepts another method, so a POST, PUT, PATCH or DELETE gets the existing 404 problem detail. The route-access audit and the role matrix in `apps/api/test/access.e2e-spec.ts` get a block per route.

### D2. Users: an explicit column list, a whitelisted mapper
A read repository method selects only `id, display_name, email, role, is_active` from `staff_users` for the principal's tenant (`WHERE tenant_id = $tenant`), left-joined to `approval_authorities` for `max_amount` and `grades`. `password_hash` and `tenant_id` are never selected. The mapper builds each element from named fields: `id, displayName, email, role, console, isActive, authority`. `console` comes from the role (the same role-to-console rule the sign-in uses); `authority` is `{ maxAmount, grades }` with the amount as an exact decimal string for an approver and `null` for anyone else. Order: display name ascending. A test asserts the exact key set of every element and that no value looks like a hash, so a future column cannot leak by accident.

### D3. Credit policy: a typed projection of what is in force
The service reads the newest product (code `PL`) with its grade rates, and the newest rule set and scorecard, with the repositories the decision pipeline already uses, so the page shows what a new decision would use. The two `jsonb` definitions are not returned as stored. A projection with named fields is built from them (rule set: the knockouts, the referral triggers, the approve and refer score bands and the grade minimums; scorecard: the base points and the points per factor; the grade bands, which are the lowest score for each grade, come from the rule set's `grades` because the scorecard definition has none, and the page shows them with the scorecard), so a new key added to a definition later does not reach the page unless the projection names it. The product's money fields and rates are decimal strings. The processing fee is a rate (a percent), not an amount. The exact field names follow the stored shapes in `seed-data.ts`; the contract in `packages/core/src/api` fixes them. "In force" is the newest version because the data has no effective dates; the page says the versions by name.

### D4. The pages
- `apps/admin/app/(console)/users/page.tsx` and `credit-policy/page.tsx`, server components that read through `apps/admin/lib/api-client.ts` (`getUsers`, `getCreditPolicy`, with strict `zod` schemas like the simulated-services calls) and use the same session-ended and failure handling as the Simulated services page.
- Each opens with `PageHeader` ("Tenant administrator · <name>", the page's H1) and shows a "Read only" label beside the heading (a neutral pill, words not colour). The Credit policy page adds the line "Every decision records the product, rule set and scorecard versions it used, so it can be replayed."
- Users and roles uses the shared `DataTable` (table from 1024 px, cards below) with the columns Name (the email beneath it), Role, Status and Authority, in one group per console under "Staff console" and "Admin console" headings with counts (staff first, the API's order within a group, no empty group; there is no Console column); an approver's authority reads "Up to ₱1,000,000.00 · grades A, B, C". Credit policy reads top to bottom as product, rules, score: three jump links (a nav named "Policy sections", wrapping on a phone) lead to three `CasePanel`s. The product panel has its facts in a row from lg and the grade rates as five `GradeBadge` tiles; the rule set panel has a Knockouts card and a Referral triggers card (side by side from lg, each trigger with its limit pill) and the decision bands drawn as one scale of Decline, Refer and Approve segments, each named in words; the scorecard panel has the base points, the recommended amount, five lowest-score tiles and a grid of factor cards (three columns from lg, two from md, one on a phone) with signed points, a real minus in the destructive colour and ratio conditions built from the response's `bound`. Money goes through the existing `Money` formatter from the exact strings.
- No control that changes data: no form, input or edit button. "Editing users" and "Editing credit policy" appear only in the shell's group.

### D5. Navigation and the not-built items
`console-shell.tsx` lists Simulated services (`/`), Users and roles (`/users`) and Credit policy (`/credit-policy`), marking the current page. `ADMIN_ITEMS_NOT_IN_RELEASE` becomes the shared three plus "Editing users" and "Editing credit policy". The brief said the admin items "become" these two; this change reads that as replacing the two AIM-32 added ("User management" and "Product, rule and scorecard settings"), and keeps the shared three, because the admin console is still not the customer site or a real provider. Both items are text, not links.

### D6. Security
- The users endpoint exposes the staff list (names and emails) to the tenant administrator only, for the administrator's own tenant. Staff roles get 403; an unauthenticated request gets 401; there are no new throttles because the endpoints sit behind sign-in and the role guard.
- The response is built from a whitelist, so a hash, session, token or tenant id cannot appear (D2). The credit policy exposes thresholds and scorecard points to the administrator; that is the brief's product choice, and nothing in the policy tables is a secret.
- The endpoints are read-only and the application database role needs no new grant (it can already read these tables).
- The Next pages are dynamic and answered with no cache, so no staff list is stored by a shared cache.

### D7. Cut line and the AIM-32 text
AIM-35 is the first item cut. Its commits are separate; its `console-shell` delta supersedes AIM-32's two admin scenarios ("Administrator navigation" and "The admin console lists its own items too"), which stay as AIM-32 wrote them. If AIM-35 is cut, reverting its commits leaves AIM-32's admin text and behaviour intact. Hunks in shared files (`packages/ui/src/index.ts`, `apps/admin/app/console-shell.tsx`, the e2e helpers) are split with `git add -p`. The delta is written against main with AIM-32 applied, so AIM-32 is archived first; `openspec validate` reports it as written against a spec that does not exist yet.

## Risks / Trade-offs

- [Leaking a secret through a new column] → D2: explicit select, a whitelist mapper and a key-set test.
- [The `jsonb` projection drifts from the stored shape] → D3: the contract names the fields, and a test reads the seeded v1 values through it.
- [Exposing thresholds] → D6: a recorded product choice, admin only.
- [Pulling AIM-35 out] → D7: separate commits and the shared-file hunks listed.
- [Time] → first item cut; nothing else depends on it.

## Migration Plan

No migration. Rollback is reverting the AIM-35 commits; the API change is additive.

## Open Questions

- Whether the shared three "Not in this release" items should stay in the admin group (D5 keeps them).
