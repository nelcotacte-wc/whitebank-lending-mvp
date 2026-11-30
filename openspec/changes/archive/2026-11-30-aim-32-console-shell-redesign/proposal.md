# Proposal: Console shell and screen redesign (slice 1 of 2)

## Why

The consoles have no shared frame today. Each page draws its own header, "Sign out" lives only on the landing page, and an unknown address shows Next's default 404. A Claude Design redesign (seven pages, about 90 artboards at 1280 px and 360 px, kept outside git) gives every core feature a screen and fixes these gaps. AIM-28 deferred the 248 px sidebar shell as a follow-up (its design D14), and the manual test (AIM-24) found that the New application screen has no way back (F-2), so this is that follow-up, widened to the redesign.

The redesign is large, so it is planned as two slices (AGENTS.md: one OpenSpec change and one PR per slice). This change is slice 1: the shell and every screen except the case page. Slice 2 is the case page (four tabs, the "Next step" panel per role, the decision record).

Ticket: AIM-32 (new; the product-analyst adds the BACKLOG.md entry. This change does not edit BACKLOG.md).

## Assumptions

Three assumptions are built into this change. (a) was CONFIRMED by the product owner on 2026-11-30; (b) and (c) are still parked, built as written and cheap to revert (`docs/product/decisions.md`; design, Open Questions):
- (a) CONFIRMED (2026-11-30): the staff landing page is removed and "/" opens the case list; the admin console lands on Simulated services.
- (b) The items not in this release are always shown in the sidebar, under the heading "Not in this release": three in the staff console and five in the admin console (two more: "User management" and "Product, rule and scorecard settings").
- (c) The landing page's sentence naming the five simulated services is replaced on signed-in pages by the shell's "Prototype: services are simulated" label, and the full sentence moves to the sign-in pages.

## What Changes

- **Shell.** A shared frame for every signed-in page in both consoles: a 248 px sidebar (brand and console name, the "Prototype: services are simulated" label, role-filtered navigation, a group headed "Not in this release" that lists what is not built, the signed-in name and role, "Sign out"). Under 768 px it becomes a top bar with a Menu button that opens the navigation. Sign-in pages, and the views shown when the session cannot be read, have no shell.
- **Session read.** The shell reads the session once per page through the existing landing-data endpoints. When that read fails, the page shows today's views without the shell: sign-in for a 401, "not allowed" with "Back to sign-in" for a 403, and the "not reachable" or error view, with "Try again", otherwise.
- **Landing (assumption (a)).** The staff console no longer has a separate landing page: after sign-in a staff user lands on the case list, and the admin console lands on Simulated services. The sidebar carries "who is signed in", "Sign out" and the items not in this release that the landing page carried. **BREAKING** for the `role-access` landing requirement and for the browser journeys that read the landing page.
- **Page header.** One header pattern for every page: context line (role and name), H1, one primary action. The "Prototype" label moves from the page headers to the shell.
- **Case list.** Table on desktop and cards on phone with the same fields, "All cases" and "Booking exceptions" tabs for the loan operations roles, per-role empty states, the list notice. Row content and wording do not change.
- **New application.** The same form and rules in the new layout, with a visible "Back to cases" link and a Cancel that leaves without submitting (closes manual-test finding F-2).
- **Back and the sign-in page (manual-test finding F-1).** A signed-in user who opens a sign-in address is sent to the console's first page (the session is checked with the API, so an expired cookie shows the form and cannot loop), and Back after sign-in or sign-out does not show the form or a signed-in page. New staff-sign-in requirement and browser journeys.
- **Admin console framing.** The Simulated services page says these are simulation controls for demos and testing only, turned off in production (`SIM_CONTROLS_ENABLED`); the admin shell's "Not in this release" group also lists "User management" and "Product, rule and scorecard settings" (assumption (b)). No new feature.
- **Sign-in and admin screens.** Redesigned sign-in for both consoles and the admin Simulated services page (cards, shared change log, warning banner), keeping the confirmation and the existing messages. Each sign-in page gains a line saying the services are simulated and nothing connects to a real provider (assumption (c)).
- **Page states.** A branded "Page not found" view (new) inside the shell, for a signed-in browser. A signed-out browser is still taken to sign-in for any address. The generic error, "not allowed", "Case not found" and "not reachable" views are redrawn with the same wording. A loading skeleton replaces the plain "Loading…" line for the case list, the case page and the admin Simulated services page.
- **Confirmation dialog.** The shared dialog is restyled (Cancel first and focused, refusing actions in the destructive style). Each action's wording belongs to slice 2.
- **Customer site placeholder.** Unchanged, as on main. Restyling it needs Tailwind and the UI package wired into `apps/web`, a new dependency and config that need the human's approval; it is listed as a known difference (design D13).

Not changed: any API, database, business rule, role permission, money rule or status, and the consoles' `proxy.ts`. The case page's own layout is left for slice 2, except that it renders inside the new shell.

## Capabilities

### New Capabilities
- `console-shell`: the shared frame of both consoles (sidebar and phone top bar, navigation per role, the "Not in this release" group, sign-out and identity placement, the page header, what a page shows when the session read fails, the branded not-found view).

### Modified Capabilities
- `role-access`: REMOVED "Each role lands on a console page that shows who is signed in", replaced by ADDED "Each role lands on the first page of its console, inside the shell". MODIFIED "The current role and status are checked on every request" and "A user cannot open another role's console pages" (the root address or any console page instead of the landing page; strings kept).
- `staff-sign-in`: MODIFIED "Staff sign in to a console with email and password", "Sessions expire" and "Staff can sign out" (the case list or the root address instead of the landing page). ADDED "The sign-in pages say the services are simulated" (assumption (c)).
- `console-ux`: MODIFIED "Error pages offer a way back" (a session refused for this console gets the bare "not allowed" view; no session still goes to sign-in; unexpected errors also offer "Back to cases") and "Lists fit at desktop width and links are easy to tap at phone width" ("Badge and back link do not touch" reworded: the "Prototype" label sits once in the shell; the loading skeleton per page, including the admin console).
- `loan-applications`: MODIFIED "The application form shows what is wrong and where" (adds the way back and Cancel) and "The case page shows the whole case clearly" (its landing Scenario now starts from the root address).
- `browser-journeys`: REMOVED "Each seeded role signs in and lands on its console in the browser", replaced by ADDED "Each seeded role signs in and lands on the first page of its console in the browser" (case list or Simulated services inside the shell; adds the not-found journey). MODIFIED "Signing in to the wrong console is refused in the browser" and "Unauthorized actions are refused in the browser, from the UI and by direct navigation" (the root address instead of the landing page).

## Impact

- Code: `packages/ui/src` (new Shell, PageHeader, Skeleton, NotFoundView, DataTable and card list, Tabs; restyled ConfirmDialog, ErrorView, NotAllowedView, EmptyState, SignInForm; no colour token changed, one shadow token added for the confirm dialog); `apps/backoffice/app` and `apps/admin/app` (a `console-frame.tsx`, a `(console)/layout.tsx`, a root `not-found.tsx` and a root `error.tsx` backstop each; loading views, including a new `cases/[id]/loading.tsx`; list, new application, sign-in); `apps/web` is unchanged (design D13).
- Tests: the existing Vitest suites that read the landing page, the "Available now" list, header links, the "Prototype" label and `main` structure, the root `api-unavailable`, `unexpected-error` and `session-flow` suites, and the Playwright journeys in `apps/e2e` (sign-in, unauthorized, the case-list helpers). They are updated to the new spec wording, each changed assertion traced to a delta, never skipped or weakened.
- One new dependency, `@radix-ui/react-select` in `packages/ui` (the styled Applicant list; approved by the product owner on 2026-11-30). No other dependency. Fonts are already self-hosted. No migration, no API change, no new environment variable.
- Architecture: implements the staff shell row in `docs/architecture/09-delivery-view.md` (§13) and the "one staff shell" line in §3 (`02-context-and-containers.md`). It builds the shell that G-46 (`docs/architecture/10-gaps-and-decisions.md`, "Staff shell with navigation deferred") asked for; G-46 is already closed for the backlog by AIM-32, and task 6.2 carries the journey check G-46 says moved with the shell (schedule scroll region, a bare `/cases` after a return). It opens no gap. The solutions-architect updates the delivery view and G-46's row at archive.
- Departures: D14 (AIM-28) had the sidebar leave out link names the page already shows, to keep one link per name. This change removes the landing page instead, which removes the duplication at its source (assumption (a); D14's rule is the fallback in design D12). The drawer breakpoint is 768 px (the design), not 860 px (D14).
