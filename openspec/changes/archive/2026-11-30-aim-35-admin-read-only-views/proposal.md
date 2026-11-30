# Proposal: Admin console, users and credit policy (read only)

## Why

The admin console shows one thing today: the simulated services. The PRD gives the tenant administrator more jobs (users, roles, product, rule and scorecard settings), and the MVP builds none of them, so the console reads as a simulation switchboard. Two read-only pages close most of that gap without any editing: who can sign in and what each role may do, and which credit policy versions the decisions use. Editing stays out of scope and is labelled "not in this release".

Ticket: AIM-35 (BACKLOG.md and `docs/product/decisions.md` are updated by the product-analyst, not by this change). It rides on the same branch, PR, review round and e2e run as AIM-32, AIM-33 and AIM-34, in its own commits, built after AIM-34. PR title: "[AIM-32][AIM-33][AIM-34][AIM-35] Add the console shell, redesign every screen, paginate the case list and show admin settings read-only". It is the first item cut: if it is not merged with a green e2e run by Tue 1 Dec 08:00, its commits come out and it is listed as a deferral.

## What Changes

- **API.** Two admin-only `GET` endpoints, `/api/v1/admin/users` and `/api/v1/admin/credit-policy` (paths from `API_V1_BASE_PATH`, ADR-005), tenant-scoped, for the tenant administrator only. Staff roles get 403 `ROLE_NOT_ALLOWED`, no session gets 401, exactly as for the simulated-services endpoints. They read existing tables: no migration, no write path, no new dependency.
- **Users and roles page.** Each staff user's name, email, role, console and active status. For approvers, the authority limit and the grades they may approve. Never a password, hash, session or tenant id.
- **Credit policy page.** The versions in force, by name: the product (amount and tenor limits, auto-approval limit, rates by grade, processing fee), the rule set (knockouts, referral triggers, decision bands) and the scorecard (points and grade bands), with a line saying each decision records these versions and can be replayed. Money as exact strings (ADR-001).
- **Both pages are labelled "Read only"** and open with the shell's page header.
- **Admin navigation.** The sidebar lists Simulated services, Users and roles and Credit policy. The admin shell's "Not in this release" group lists the shared three and, in place of "User management" and "Product, rule and scorecard settings", "Editing users" and "Editing credit policy". This changes the AIM-32 admin addition (assumption (b)); AIM-35 carries the delta, so the AIM-32 text stays as written and is superseded here.

Not changed: any write path, any role or permission, the decision engine, the seed, the case consoles, or the simulated services page.

## Capabilities

### New Capabilities
- `admin-read-only-views`: the admin console's Users and roles page, Credit policy page and the two admin endpoints that feed them.

### Modified Capabilities
- `role-access`: adds the endpoint rule for the two admin endpoints.
- `console-shell`: the admin navigation lists the two new pages, and the admin's "Not in this release" items change. (`console-shell` is created by AIM-32; this delta is written against main with AIM-32 applied, and AIM-32 is archived first.)

## Impact

- Code: `packages/core/src/api` (response contracts), `packages/base` (a read module with explicit-column queries over `staff_users`, `approval_authorities`, `loan_products`, `loan_product_grade_rates`, `rule_sets`, `scorecards`), `apps/api/src` (two controllers, the route-access audit, Swagger), `apps/admin` (api-client functions, two pages, the navigation), `packages/ui` (`ADMIN_ITEMS_NOT_IN_RELEASE`, small presentational pieces if needed), `apps/e2e`.
- Tests: API e2e (`apps/api/test/access.e2e-spec.ts` matrix plus a read spec) for success, a staff role refused, no session, a write attempt, no secret fields and tenant scope; Vitest for both pages at 360 and 1280 px.
- No migration, no new dependency, no new environment variable.
- Architecture: implements the admin API and console parts of §2 and §4 (`02-context-and-containers.md`, `03-components-and-integrations.md`) over the data of `04-data.md`, and navigation inside the admin shell (G-46, closed by AIM-32, is unchanged). It updates §9 (the security table) in `docs/architecture/07-security.md` and the admin rows of `docs/architecture/09-delivery-view.md` (§13), and the README API table. It opens no G-n.
- Review: the security-reviewer joins the single review round because the change exposes the staff list and the policy.
