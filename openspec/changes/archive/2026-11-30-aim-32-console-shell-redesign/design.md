# Design

## Context

See proposal.md for why. What is true today (main at ff48667):

- No shell. Root layouts in `apps/backoffice` and `apps/admin` render only `<html>` and the fonts. Each page draws its own `<main>` and header. There is no `(console)/layout.tsx`, and no `app/error.tsx` at either app root: the only error boundary is `(console)/error.tsx`.
- Staff "/" is a landing page (`LandingView`): name, role, "Sign out", an "Available now" list of links the API returns for the role, a "Planned features" card, and the sentence that names the five simulated services and says nothing connects to a real provider. The API's planned list is empty for both consoles. The admin "/" wraps the Simulated services section in the same `LandingView`.
- The landing pages read the session through `getConsoleHome` (`GET /api/v1/backoffice/home`, `GET /api/v1/admin/home`) and branch on the answer: 401 redirects to `/session/end`, 403 shows `NotAllowedView` ("Back to sign-in"), anything else shows `ErrorView`. The API client turns an unreachable API or a timeout into a 503 with "The service is not reachable. Try again shortly."
- `proxy.ts` in each console redirects every address without the session cookie to `/sign-in`, except the sign-in page, `/session/end` and static assets.
- The case list, the New application page and the case page each show the "Prototype: services are simulated" label (`PrototypeLabel`) in their own header, next to a "Back to …" link.
- The case list page links "New application" itself, and offers the loan operations roles a "Case list views" navigation with "Cases" and "Booking exceptions".
- No `not-found.tsx` anywhere. One `(console)/loading.tsx` per app shows "Loading…".
- `packages/ui` has the primitives and tokens (self-hosted fonts, Tailwind 4 `@theme`). It lacks a shell, a page header, a skeleton, a table and a tabs component.
- The e2e helpers scope their locators to the `main` region, and many Vitest suites assert link names, headings and the `md` (768 px) breakpoint.

The redesign pages live outside git, in a folder next to the repo ("WhiteBank redesign (offline)"), as seven bundled HTML files. Their ids (for example 3.01, 6.07) are cited in the tasks. They show what to build, not code to copy: they are a picture of intended screens, and the tokens and wording rules in `docs/product/claude-design-brief.md` stay as they are.

## Goals / Non-Goals

**Goals:**
- One shell and one page header used by every console page, so each later page (including slice 2's case page) inherits them.
- Every string the specs and browser tests assert stays as it is unless a delta in this change says otherwise. Any test assertion that changes traces to a named delta.
- No API, database or dependency change, and no colour token change (one shadow token, `--shadow-overlay`, is added for the confirm dialog, see D13). No change to `proxy.ts`.

**Non-Goals:**
- The case page layout: its four tabs, "Next step" panel, outcome banner, progress row and decision record (slice 2). It renders inside the shell here, unchanged inside.
- Tab counts on the case list ("All cases (5)"). They need a second API call for the booking exceptions count. The tabs keep their current names, "All cases" and "Booking exceptions" (the design also says "All cases").
- Search, notifications, KPI tiles and any other control with nothing behind it.
- New confirmation wording for case actions (slice 2).

## Decisions

### D1. The shell is one component in `packages/ui`, drawn by a console frame in each app
`Shell` takes the console name, the navigation links, the user's name and role, the sign-out action and the items not in this release. Each app has one server component, `ConsoleFrame` (`apps/<console>/app/console-frame.tsx`), that reads the session once (the `getConsoleHome` call the landing page makes today), draws `Shell` around its children on success, and draws the failure views of D10 otherwise. Two places render it: each app's `(console)/layout.tsx`, for every console page, and each app's root `app/not-found.tsx` (D8), which sits outside `(console)`. The sign-in and `/session/end` routes sit outside `(console)`, so they get no shell. A browser with no session cookie never reaches the frame: `proxy.ts` redirects it to sign-in first, for every address including one with no page. That is role-access's "no session → sign-in" rule, and it is unchanged.
- Alternative: wrap each page by hand. Rejected: that is today's duplication.

### D2. The landing page goes away and "/" opens the first page (assumption (a), gated)
Staff "/" redirects to `/cases`. In the admin console "/" already hosts Simulated services, so it stays the first page there, without the `LandingView` wrapper. `LandingView`, its "Available now" list and the "Back to the console home" link are removed. Identity, "Sign out" and the items not in this release move into the shell.
- Why: the design lands staff on their case list, and a landing page that only repeats the sidebar adds a click and a second place that says the same things.
- Alternative (D14 of AIM-28): keep the landing page and have the sidebar omit link names the page already shows. Not chosen for the primary path; it is the fallback in D12.
- Cost: `role-access`, `staff-sign-in`, `loan-applications` and `browser-journeys` change (see the deltas), and the tests that read the landing page are rewritten.
- This rests on assumption (a), which waits for the product owner. Tasks 2.3 to 2.5 and the landing parts of 6.1 and 6.2 do not start until (a) is confirmed (tasks.md, Gate).

### D3. Navigation comes from the role, with the API as the gate
The links the API returns for a role today (`Case list` for all staff roles, plus `New application` for the loan officer) stay the source for the staff navigation, and the admin navigation is the one link "Simulated services". The shell only reflects what the API allows. The server still refuses the page for any other role.
- This keeps one source for "what may this role open", rather than a second role table in the UI.

### D4. The items not in this release are fixed labels in the shell (assumption (b), open)
The three items in the design ("Customer site", "Real credit bureau and KYC/AML", "Real core banking and payouts") are a constant in the shell props, listed as text under one group heading, "Not in this release". The heading carries the label, so each item has no tag of its own. The design calls this group "Planned"; it is renamed because the mechanics put real providers out of scope, and "Planned" would read as a commitment. The API's planned list is empty today, and filling it would be an API change.
- This departs from the old rule "when none are planned, the section is not shown". The new rule is in the `role-access` and `console-shell` deltas. AGENTS.md asks for limitations to be labelled, and these three are the standing ones.
- Alternative: read the API's list and show nothing while it is empty. Rejected: the shell would then have nothing that says what is not built.
- Rests on assumption (b), still open. If the product owner rejects it, the group is dropped from the shell and the "Items not in this release are labelled" and "Not-yet-built features are labelled" Scenarios are revised before archive, and the code from task 1.2 is reverted.

(Added 2026-11-30, with assumption (b): the admin shell's group also lists "User management" and "Product, rule and scorecard settings", the administrator's features the PRD describes and the MVP does not build. The staff console keeps the three items. The shell takes the list as a prop, so each console passes its own.)

### D5. The phone menu is React state, not a dialog library
Below 768 px (`md`, the breakpoint the tests and e2e helpers already use) the side panel becomes a top bar. The "Menu" button has `aria-expanded` and `aria-controls`. Escape closes the menu and returns focus to the button. A route change closes it. No new dependency. The 860 px of D14 is not used.

### D6. Duplicate link names are handled by landmarks, not by omission
The side navigation is a `nav` named "Main", outside `main`. A page's own primary action (for example "New application" on the case list, "Back to cases" on error pages) stays inside `main`. The e2e helpers already scope to `main`, so a name that appears in both places does not make a locator ambiguous. The one place that read the whole page (the sign-in journey's "Available now" list) goes with the landing page.
- Risk: a test that finds a link by name on the whole page now sees two. Mitigation in the tasks: grep every `getByRole('link'` in `apps/e2e` and the Vitest suites, and scope each to `main` or `nav`.

### D7. Page header, table, tabs, skeleton and not-found view are shared components in `packages/ui`
`PageHeader` (context line, H1, one action), `DataTable` with the card list at phone width, `Tabs` (the existing "Case list views" navigation, moved), `Skeleton`, and `NotFoundView` built from the existing `ErrorView`. The case list keeps its row content, caption "Cases, newest first" and table-to-card switch at 768 px, so the journeys' locators keep working.
- The `CasePanel` card in the design is also used by the case page, so it is created in slice 2 (it is only copied from `[id]/panel-card.tsx` today).

### D7a. The case list tabs keep their names
The tabs are "All cases" and "Booking exceptions", as today and as in the design. The design's counts are not adopted (they need a second API call). Visual change only.

### D7b. The "Prototype" label moves from the page headers to the shell
`PrototypeLabel` leaves the case list, New application and case page headers and is drawn once by the shell. The `console-ux` Scenario "Badge and back link do not touch" measured an 8 px gap between that label and a "Back to …" link; once the label leaves the page there is nothing to measure, so the delta keeps the Scenario name and rewords it: the label appears once per page, in the shell, outside `main`. The page-level tests that look for the label inside a page are rewritten to that Scenario and to console-shell "Prototype label on every page". No other case page assertion changes.

### D8. Not found and loading
`app/not-found.tsx` at the root of each console renders `ConsoleFrame` around `NotFoundView`. Next.js renders the root `not-found.tsx` inside the root layout only, outside `(console)/layout.tsx`, so it cannot rely on that layout for the shell; it gets the shell by rendering the same `ConsoleFrame`, which does its own session read. It renders only for a signed-in browser: `proxy.ts` sends every cookie-less address to sign-in before routing, so a signed-out browser never sees it (no proxy change). With a cookie the API refuses, the frame's D10 views apply. The link goes to the first page: "Back to cases" in the staff console, "Back to simulated services" in the admin console. No page calls `notFound()` today; if one does later, the root boundary replaces the `(console)` subtree, so the shell is still drawn once. Case-level 404s from the API keep going through `problemView` ("Case not found").
`loading.tsx` renders `Skeleton` blocks in the shape of the page it stands in for:
- staff `(console)/loading.tsx`: the case list (page header, tabs row, placeholder rows), which also covers the New application page;
- staff `(console)/cases/[id]/loading.tsx` (new): the case page (case header and panel placeholders);
- admin `(console)/loading.tsx`: the Simulated services page (page header and placeholder service cards), the admin console's only page.

All three use the same `Skeleton` style. The text "Loading…" stays as a visually hidden line in a polite status region, so the existing check for it still holds. Loading boundaries sit inside `(console)/layout.tsx`, so the shell is drawn around them.

### D9. Slices and the files the work touches
Order the work so each group passes its tests before the next starts: shared components first (`packages/ui`), then the console frame in both apps and the landing removal, then the screens, then not-found and loading, then the journeys. The group order and the gate on assumption (a) are in tasks.md.

### D10. The console frame handles a failed session read itself
`(console)/error.tsx` sits inside `(console)/layout.tsx` in the route tree, so it cannot catch a failure in the layout. The frame therefore catches the session read's `ApiProblem` and renders the answer itself, without the shell. The frame is not an access boundary: the page segment still runs and the API authorises every page call with the same token, so only data this session is already allowed to see can reach the browser. A role or console mismatch is a 401 (ADR-002 R4), reusing today's landing-page branches and strings:

| Session read answers | The frame renders | Spec |
|---|---|---|
| 200 | `Shell` around the page | console-shell "Signed-in pages sit in a shell" |
| 401 (`AUTHENTICATION_REQUIRED`, `SESSION_INVALID`, `SESSION_EXPIRED`) | redirect to `/session/end?reason=…`, then sign-in with the session message, as today | role-access "Console says the session ended", staff-sign-in "Console asks the user to sign in again" |
| 403 | `NotAllowedView` with the API's detail and "Back to sign-in", bare | console-ux "Session refused for this console", console-shell "Session refused for this console" |
| API not reachable or no answer in 10 s (the client's 503) | `ErrorView` with "The service is not reachable. Try again shortly." and "Try again"; the session cookie is kept | role-access "API unavailable while opening a console page" |
| 5xx or any other answer | `ErrorView` with the API's message, "Request id" and "Try again" | role-access "Unexpected error on a console page" |

- "Try again" reloads the address the user opened. A layout is not given the pathname, so the frame renders a small client control that reloads the current address, rather than a link to "/".
- In the staff console the 5xx `ErrorView` also offers "Back to cases" (console-ux "Unexpected error has two ways forward"). The unreachable view offers both too (artboard 6.02). The admin console offers "Try again" only, as today. The staff root `app/error.tsx` also offers "Back to cases" (console-ux "Unexpected error has two ways forward").
- A non-API error (a bug) in the frame is rethrown, as `loadHome` does today. Since `(console)/error.tsx` cannot catch it, each app gets a root `app/error.tsx` as a backstop: the bare `ErrorView` with "Something went wrong while loading this page. Try again." and a retry, the same as `(console)/error.tsx`. No `global-error.tsx` is needed: the root layout has no data call.
- A shared App Router layout does not re-render on client-side navigation, so the frame's session read runs on full loads and refreshes. Each page keeps its own 401, 403 and 5xx handling for the case where the session ends mid-visit. The security-reviewer checks what page data reaches the browser in the 5xx case.
- The frame makes no other data call, so it adds one request per page (the same one the landing page makes today).

### D11. The sign-in pages carry the full simulation statement (goes with assumption (c))
Assumption (c) drops the landing page's sentence that names the five simulated services and says nothing connects to a real provider. The shell's short label covers signed-in pages, but the sign-in pages have no shell. Each sign-in page therefore shows one plain line, below the form, saying the credit bureau, KYC/AML, core banking, e-signature and disbursement services are simulated and nothing connects to a real provider (staff-sign-in delta). It is plain text, not an alert. If the product owner rejects (c), this line and its requirement can be dropped, or kept, independently of the rest.

### D12. Fallback if assumption (a) is rejected
If the product owner keeps the landing page:
- "/" stays a landing page, rendered inside the shell by the same `(console)/layout.tsx`. It keeps the identity block, "Sign out" and the "Available now" list.
- Duplicate link names are handled one of two ways, chosen with the product owner: the sidebar leaves out link names the landing page already shows (AIM-28 design D14's omission rule), or locators are scoped by landmark (D6) and the sign-in journey's whole-page read of "Available now" is scoped to `main`.
- The old `role-access` requirement "Each role lands on a console page that shows who is signed in" and the old `browser-journeys` requirement "Each seeded role signs in and lands on its console in the browser" stay.
- This text is not enough to build the fallback. Before apply, the change needs its own delta revision, re-verified by the proposal-verifier:
  - `role-access`: revert the REMOVED "Each role lands on a console page that shows who is signed in" and the ADDED "Each role lands on the first page of its console, inside the shell" (keep the old requirement, or MODIFY it for the shell and for (b) and (c)); revert the landing wording in the MODIFIED "The current role and status are checked on every request" and "A user cannot open another role's console pages".
  - `browser-journeys`: revert the REMOVED and ADDED landing requirements (keeping the "Unknown address shows the not-found page" Scenario in a requirement of its own); revert the MODIFIED "Signing in to the wrong console is refused in the browser" and "Unauthorized actions are refused in the browser, from the UI and by direct navigation".
  - `staff-sign-in`: revert the MODIFIED "Staff sign in to a console with email and password", "Sessions expire" and "Staff can sign out". The ADDED "The sign-in pages say the services are simulated" follows (c), not (a).
  - `loan-applications`: revert the MODIFIED "The case page shows the whole case clearly".
  - `console-shell`: rewrite "Navigation shows only what the role may open" if the omission rule is chosen.
  - `tasks.md`: replace 2.3 to 2.5 and the landing parts of 6.1 and 6.2.

### D13. Known differences from the design
The product owner chose to leave existing tests as they are. Where a test pins behaviour that differs from an artboard, the code follows the test and the difference is listed here. A later change can revise the test and the spec together.

| Difference | Artboard | What the code does | Test that pins it |
|---|---|---|---|
| Table headers | normal case, 12.5px bold (3.01) | uppercase, `text-xs`, `tracking-wide` | `cases/lists.components.test.tsx` "shows the case list headers in small uppercase, at least 11 px, and a soft row hover" |
| Table row hover | `bg-background` | `hover:bg-accent-soft` | same test |
| Table markup | grid of rows | a `<table>` with `hidden md:table` | `cases/page.test.tsx`, `cases/cases.scenarios.test.tsx`, `cases/booking-exceptions.test.tsx`, `cases/booking-exceptions.scenarios.test.tsx` |
| Confirm dialog buttons on a phone | wrapping row | stacked (`flex-col`, `sm:flex-row`), Cancel first | `packages/ui/src/confirm-dialog.test.tsx` "Cancel first on screen at every width" |
| Confirm dialog role | `alertdialog` | `dialog` | about 115 tests that query `role=dialog` (for example `cases/[id]/confirmations.scenarios.test.tsx`) |
| Not-allowed message | plain paragraph (6.03, 6.04) | inside an `Alert` (`role="alert"`) | `packages/ui/src/not-allowed-view.test.tsx` |
| Button size | 14.5px/700, `px-[18px]` | `text-sm`, `px-4` | `packages/ui/src/primitives.test.tsx` |
| Admin card controls | select and Apply on one row (2.01) | stacked; the select is `w-full` and Apply is `w-full sm:w-auto` (as on main) | `apps/admin/app/(console)/_simulation/simulated-services.scenarios.test.tsx` |
| Empty state | bold title, sub line, gold "New application" button (3.05) | one `role="status"` paragraph with the full text, no button | `cases/lists.components.test.tsx` "Same empty state in both lists", and the single "New application" link checks in `cases/cases.scenarios.test.tsx` |
| New application fields | white "Applicant and loan" card | a heading only, no card | `applications/new/new-application.scenarios.test.tsx` (selects `form > div.grid`) |
| Product line | under the H1 (5.01) | inside the form | same file (`getByText` finds one match) |
| Status pill icon | dot only | dot and icon | `packages/ui/src/components.tones.test.tsx` and the pill tests (console-ux: "a dot or icon") |
| ✓ and ! marks on notices and field errors | a circle element | a CSS `before:` mark | tests that assert the message's exact `textContent` |
| Customer site placeholder | restyled (artboard 2.07) | unchanged | not a test: `apps/web` has no Tailwind or UI package, so styling it means wiring both in, a new dependency and config that needs the human's approval; deferred |
| "Booking exceptions" heading | visible | `sr-only` (still named) | `cases/booking-exceptions*.test.tsx` find it by name |
| Shadow token | `0 24px 48px rgba(30,30,41,.24)` | one new shadow token, `--shadow-overlay`, in `styles.css` (no colour token) | declared here: the confirm dialog needs it, no existing shadow matches; this is the only token added |
| Extra form copy | "Seeded synthetic applicants only.", "Optional. Used to check the declared figure.", the summary line beside Submit, the "After you submit" aside (5.01) | present | not a test: added from the artboard; covered by the loan-applications scenario "The form says what happens next" |
| Admin cards grid | auto-fill, 3 columns at 1280 px | 2 columns (`md:grid-cols-2`) | `simulated-services.scenarios.test.tsx` (grid classes) |
| Admin page heading | one H1 | H1 "Simulated services", then an H2 with the same text | the same file (H1, section H2, card H3 order) |
| Admin Apply button | enabled, dark | disabled (grey) while the selected mode equals the current one | `simulated-services.scenarios.test.tsx` (Apply is disabled for an unchanged mode) |
| Case list tabs | count pill on each tab | no counts | design D7a (counts need a second API call) |
| Phone menu | page dimmed under the open menu | not dimmed | not a test: not built |
| Context line on the admin page | "Admin console · name" | "Tenant administrator · name" | console-shell "Every page opens with the same header" (role and name) |
| New application when submitted empty | hint hidden under an error; summary line beside Submit | hints stay except the applicant hint, which is hidden under its error; the summary is the existing alert above the form | `new-application.scenarios.test.tsx`, `form-errors.scenarios.test.tsx` |
| Sidebar group heading | "Planned" with a "Not in this release" pill per item | heading "Not in this release", no pills | not a test: product-owner decision D4 |

### D15. The sign-in page checks the session with the API, and sign-in replaces its history entry (manual-test finding F-1)
`proxy.ts` excludes `/sign-in`, so a signed-in user could open the form again, and a Server Action's `redirect()` after sign-in pushed a history entry, so Back returned to the form. Fix, with `proxy.ts` unchanged:
- Each sign-in page (a server component) reads the session cookie. With one present it asks the API (the cached `loadConsoleHome`, the same call the frame makes). A success redirects to the console's first page. Any refusal or failure (401 expired or invalid, 403 or 401 for the other console, unreachable) renders the form: the cookie is never trusted on its own, so an expired cookie cannot loop. No redirect is made on a failure, so there is nothing to loop on.
- The sign-in and sign-out redirects use `redirect(url, RedirectType.replace)`, so the sign-in page entry is replaced and Back does not return to it. Console pages are dynamic and answered `no-store`, so after sign-out Back reloads, gets 401 and lands on the sign-in page. A journey checks it in the browser.
- The redirect targets are fixed (`/`), so there is no open redirect. The security-reviewer checks this in the review round.
- Alternative: redirect in `proxy.ts` on the cookie alone. Rejected: an expired cookie would redirect to a page that redirects back to sign-in.
- This also closes manual-test finding F-2 together with "Back to cases" and Cancel on New application (spec loan-applications).

### D16. Manual-test findings, round two
Found by the product owner in the running stack, with screenshots:
- **Sign out asks for confirmation.** AGENTS.md asks for a confirmation before consequential actions; the product owner wants one here. The Shell's "Sign out" opens `ConfirmDialog` (a modal, full width on a phone, Cancel first). Sign-out tests and journeys confirm (D14).
- **The select.** The closed select gets a chevron and a consistent height (CSS only). The open list is drawn by the operating system, so the Applicant field, the one the product owner showed, uses a styled list built on `@radix-ui/react-select`. The product owner approved the dependency on 2026-11-30. The other selects (the approver and recommendation reasons, the admin mode, booking) stay native: replacing them changes many tests built on native selects, and it is left for later.
- **The consents legend** sat notched into the fieldset border. It moves inside the card as a heading.
- **Back arrow.** The "Back to …" links show a leading arrow that is not part of their name (console-ux "Back links show an arrow").
- **Column names.** "Amount and tenor" wrapped to two lines and "First reason" read oddly: they become "Loan" and "Reason" (no spec or test names them).

### D17. Admin console framing (product owner, 2026-11-30; no new features)
- The Simulated services page opens with one plain line under its header, shown with the controls on or off: "These are simulation controls for demos and testing only. They are turned off in production (SIM_CONTROLS_ENABLED)." It sits above the services, is not an alert, and every existing string and the section structure stay as they are (console-ux "The Simulated services page says what the controls are for").
- The admin shell lists two more not-built items (D4). Both belong to open assumption (b) and are as cheap to change.

## Risks / Trade-offs

- [Landing removal breaks many tests] → The tasks list the known files (survey of main): `apps/e2e/journeys/sign-in.spec.ts`, `unauthorized.spec.ts`, `apps/e2e/helpers/cases.ts` and `main-area.ts`, `landing*.test.tsx` in both consoles, `packages/ui/src/landing-view*.test.tsx`, and `api-unavailable.test.tsx`, `unexpected-error.test.tsx` and `session-flow.test.tsx` at each app root, which render the landing page today and move to the frame. Each is updated to the delta wording. None is skipped. The landing-view suites in `packages/ui` are removed with the component (task 2.5) and their checks moved to the Shell (D14). The qa-tester writes new tests from the Scenarios.
- [A failed session read in the layout escapes `(console)/error.tsx`] → D10: the frame catches and renders every API answer itself, and a root `app/error.tsx` catches the rest.
- [Two links with one name] → D6.
- [Assumptions not confirmed] → (a), (b) and (c) wait for the product owner. (a) is gated in tasks.md with the fallback in D12. (b) and (c) are each a constant or a line, cheap to change.
- [The design is a picture, not code] → Tokens, wording and the "no mocked controls" rule are checked by `styles.contrast.test.ts` and `styles.usage.test.ts`. The design-reviewer agent compares the built screens with the artboards cited in tasks.
- [Scope] → Two slices. This one still touches both consoles and the shared package. If it runs long, the cut line is: shell, landing, case list, new application and not-found first; admin and sign-in restyle last.
- [Drawer focus handling is easy to get wrong] → The `console-shell` scenarios cover open, Escape and link selection, and a Vitest test per scenario.

## Migration Plan

No data or API migration. The change ships as one PR on a branch `feat/AIM-32-console-shell-redesign`. Rollback is reverting the PR. The e2e stack must be reset to a fresh seed before the journeys run, as today.

## Open Questions

Product-owner calls (recorded in `docs/product/decisions.md`): (a) confirmed 2026-11-30; (b) and (c) parked, built as written:
- (a) CONFIRMED by the product owner (2026-11-30): the staff landing page is removed and "/" opens the case list; the admin console lands on Simulated services. Built as the primary path (D2) behind the gate in tasks.md; fallback in D12.
- (b) The items not in this release are always shown in the sidebar, under the heading "Not in this release": three in the staff console, five in the admin console (D4, D17).
- (c) The landing page's sentence naming the five simulated services, with "nothing connects to a real provider", is replaced on signed-in pages by the shell's "Prototype: services are simulated" label, and the full sentence moves to the sign-in pages (D11).

Other assumptions:
- Admin "Back to simulated services" on the not-found page: the design shows only the staff pages. Using the same pattern for the admin console is an assumption.
- The artboard for the admin sign-in (1.02) differs from the staff one only in the title and subtitle text. Assumed to share one component.

### D14. Landing removal: assertions traced to the REMOVED requirement
Assumption (a) is confirmed. The role-access requirement "Each role lands on a console page that shows who is signed in" is REMOVED (replaced by "Each role lands on the first page of its console, inside the shell"). Paths are under `apps/backoffice/app/(console)/`. Line numbers are those before the change.

| file:line | what it asserted | spec it came from | outcome |
|---|---|---|---|
| `back-links.scenarios.test.tsx:49-53` | "Back to the console home" has `min-h-touch` on the booking exceptions view | console-ux "Tap targets at phone width"; the link itself came from the removed landing page | Reworded: the case list and its exceptions view draw no "Back to …" link. The 44 px assertion stays on every remaining "Back to cases" test in the same file (lines 33-47) |
| `back-links.scenarios.test.tsx:56-69` | every "Back to …" link on the case page, the case list and the not-allowed view has `min-h-touch` | console-ux "Tap targets at phone width" | Kept, minus the case list (`getAllByRole` would find none). Case page and not-allowed view stay |
| `back-links.scenarios.test.tsx:86` | "Back to the console home" present on the case list for every role | console-ux "Badge and back link do not touch" (the Prototype label half is unchanged) | Reworded: the link is absent for every role; the label assertion and the single `main` assertion are kept |
| `cases/cases.scenarios.test.tsx:164-167` | the approver's case list links "Back to the console home" to `/` | role-access removed landing requirement (the link existed to return to the landing page) | Reworded: the approver's case list draws no "Back to …" link |
| `cases/list-notice.hostile.test.tsx:120` | the list keeps its "Back to the console home" link beside the notice | same | Reworded: heading and rows kept, link asserted absent |
| `cases/list-links.scenarios.test.tsx:21` | no Prototype label beside "Back to the console home" | console-ux "Badge and back link do not touch" | Reworded: label still absent, link asserted absent |
| `cases/list-links.scenarios.test.tsx:31` | the link has a 44 px height, together with the reference links | console-ux "Tap targets at phone width" | Reworded: only the four reference links (2 cases, table and card) are checked; the "Back to cases" tap-target assertions elsewhere hold the 44 px rule for back links |
| `page.test.tsx` "shows who is signed in, the role label and a Sign out control" | landing page identity text | removed requirement | Removed from the page; identity and "Sign out" in the shell are asserted by `landing.scenarios.test.tsx` (new, role-access "Loan officer lands on the case list", "Other staff roles land on the case list") and by `console-frame.test.tsx` |
| `page.test.tsx` "labels upcoming features Not in this release and links to none" | landing page upcoming list | removed requirement ("Not-yet-built features are labelled" moves to console-shell) | Removed |
| `page.test.tsx` 401, 403, 5xx, non-API error groups | the landing page's answers to a failed session read | role-access "Console says the session ended", "Page whose data the API refuses", "API unavailable while opening a console page", "Unexpected error on a console page" (all kept in the deltas) | Removed from the page, which now makes no data call. The same answers are asserted on the frame in `console-frame.test.tsx` ("a failed session read shows no shell": 401, 403, unreachable, 5xx, non-API error); the 401 reason mapping is tested there and in `session-flow.test.tsx` |
| `page.test.tsx` (new) | `/` redirects to `/cases`, no data call | role-access "The console's root address opens the first page" | Added |
| `landing.scenarios.test.tsx` "Case list is a working link", "New application is a working link", "no New application for approver", "drops a link that leaves the console" | the landing page's link list | loan-applications "Landing page leads to the cases" (reworded: root address opens the case list) | Reworded to the root redirect plus the shell's navigation links (the frame is mounted in the test) |
| `landing.scenarios.test.tsx` "lists the links under Available now", "shows no Available now list when the API lists nothing", "does not show Case list as Not in this release" | "Available now" and "Not in this release" lists on the landing page | removed requirement | Removed |
| `landing.scenarios.test.tsx` "shows who is signed in and the role"; "ends the session when the API answers 401" | identity text; 401 redirect | removed requirement; role-access "Console says the session ended" | Identity reworded into the role-access landing scenarios (all five seeded staff users, via the frame). The 401 case is covered by the frame test (see above) |
| `landing-keys.test.tsx` (whole file) | "Not in this release" with no ticket key; "Planned features" hidden when nothing is planned; the simulated-services sentence for every role | removed requirement, including its "Nothing planned" scenario and, by assumption (c), the sentence | File removed. The no-ticket-key rule is kept as one assertion on the shell in `landing.scenarios.test.tsx`. "Nothing planned" and the sentence no longer apply (shell migration text above) |

Admin rows (added after review; the backoffice rows are above):

| File | What it asserted | Spec it came from | Outcome |
|---|---|---|---|
| `apps/admin/app/(console)/landing-keys.test.tsx` (one test kept: no ticket key on the page; the "no planned-features section when the API plans nothing", "Not in this release" count and simulated-services sentence tests are removed) | the landing page's planned section and its sentence | role-access REMOVED landing requirement; assumption (c) (the sentence moves to the sign-in pages, tested there) | removed |
| `apps/admin/app/(console)/page.test.tsx` | identity, "Sign out", "Planned features" and the "Admin console" H1 on the page | role-access REMOVED landing requirement | removed; replaced by tests for the Simulated services header |
| `api-unavailable.test.tsx:~136`, `session-flow.test.tsx:~102` | the user's name as page text | the landing identity block, now in the shell | reworded to the page header's context line and H1 |
| `simulated-services.scenarios.test.tsx` warning order | the warning is first in `main`, before the H1 | simulated-service-modes "the top of the page SHALL warn" | kept as on main: the warning comes first, above the header |

Added after review (rows for removals and edits the first pass missed):

| File | What it asserted | Spec it came from | Outcome |
|---|---|---|---|
| `packages/ui/src/landing-view.test.tsx` (22 tests), `landing-view.scenarios.test.tsx` (7 tests) | the landing view: identity, "Available now" and "Planned features" cards, links, sign-out, markup in a display name rendered as text | role-access REMOVED landing requirement | removed with the component (task 2.5); the identity, sign-out, tap-target, focus and "markup renders as text" checks live on the Shell in `shell.test.tsx`, `tap-targets.test.tsx` and `focus.scenarios.test.tsx` |
| `packages/ui/src/focus.scenarios.test.tsx` "the landing page: each feature link and the sign-out button carry the ring" | focus rings on the landing view's controls | console-ux "Focus is visible on every link and control" | moved to the Shell: exact list `['Menu', 'Case list', 'New application', 'Sign out']`, each with the ring |
| `packages/ui/src/tap-targets.test.tsx` "Links on the landing page" | 44 px links on the landing page | console-ux "Tap targets at phone width" | moved to the Shell navigation links (`min-h-12 md:min-h-touch`) |
| `apps/admin/.../simulated-services.scenarios.test.tsx` (three tests) | "Sign out" and the name as page text under the heading | the landing identity block, now in the shell | the name check became the page header's context line and H1; the warning-order assertions stay as on main |
| `apps/admin/app/(console)/loading.test.tsx` and `apps/backoffice/app/(console)/loading.test.tsx` | the two consoles' loading views have identical HTML | console-ux "Same loading view in both consoles" | reworded to the delta: the same "Loading…" polite status and the same placeholder style, in the shape of each page |
| `apps/backoffice/app/(console)/problem-view.test.tsx` (the 500/503/409/422/429 case-route tests) | Try again is offered and "Back to cases" is NOT | console-ux "Unexpected error has two ways forward" | reversed: now `Try again` and `Back to cases` (href `/cases`) are both asserted |
| `apps/backoffice/app/unexpected-error.test.tsx`, `api-unavailable.test.tsx` | "Try again" is a link to `/`; "the only control on the page" | design D10 (the frame's "Try again" reloads the opened address) and console-ux "Unexpected error has two ways forward" | reworded: one reload button plus a "Back to cases" link; the reload is asserted with a spy |

Table breakpoint (a delta, found by measuring the running app at 768, 900, 1024 and 1280 px): beside the 248 px side panel a table needs about 668 px, and only 430 px (768 px wide) and 562 px (900 px wide) are free, so it clipped. The case list and booking exceptions list now show cards below 1024 px and the table from 1024 px (console-ux "Lists fit at desktop width…", scenario "Cards below 1024 px, table from 1024 px"). Assertions that pinned the old 768 px switch change under that delta:

| File | What it asserted | Outcome |
|---|---|---|
| `cases/page.test.tsx`, `cases/cases.scenarios.test.tsx`, `cases/booking-exceptions.test.tsx`, `cases/booking-exceptions.scenarios.test.tsx`, `packages/ui/src/data-table.test.tsx` | the table has `hidden md:table` and the card list `md:hidden` | now `hidden lg:table` and `lg:hidden` |
| `apps/e2e/helpers/cases.ts` | the helper reads the table at 768 px and wider, cards below | now 1024 px (the journeys run at 1280 and 360 px, so none changes) |

Manual-test round two (D16), assertions changed:

| File | What it asserted | Spec it came from | Outcome |
|---|---|---|---|
| `packages/ui/src/shell.test.tsx` "submits the sign-out action from a form" | one click on "Sign out" calls the action | console-shell "Sign out asks for confirmation"; staff-sign-in "Staff can sign out" | the first click opens the dialog and the action is not called; confirming in the dialog calls it once |
| `apps/e2e/journeys/sign-in.spec.ts` sign-out journey, `back-and-sign-in.spec.ts` "Back after sign-out" | a direct click on "Sign out" ends the session | the same | `confirmSignOut(page)` (open the menu on a phone, click "Sign out", confirm in the "Sign out?" dialog); later assertions unchanged |
| `apps/e2e/helpers/booking-failure.ts` (comment) | the column list "Applicant, Amount and tenor, Status" | none (no test names the columns) | comment updated to "Loan" |

Styled Applicant list (task 4.9), assertions changed for the Applicant field only (loan-applications "The applicant is chosen from a styled list"):

| File | What it asserted | Outcome |
|---|---|---|
| `packages/ui/src/application-form.test.tsx`, `application-form.scenarios.test.tsx`, `form-errors.test.tsx`, `form-errors.scenarios.test.tsx` | the Applicant is chosen with `selectOptions`; its value is checked with `toHaveValue` | `chooseApplicant(user, label)` opens the list and clicks the option; the chosen label is checked with `toHaveTextContent`; the options test opens the list first and closes it with Escape; the "no fixed width" test skips Radix's hidden native select |
| `packages/ui/src/form-controls.scenarios.test.tsx`, `form-controls.adversarial.test.tsx` | the Applicant has exactly the shared field classes; the error is the select's next sibling | the trigger carries the shared classes plus layout (`toContain`); Radix puts its hidden select between the trigger and the error, so the test asserts that |
| `packages/ui/src/focus.scenarios.test.tsx` | every `select` carries the focus ring | the hidden native select (`aria-hidden`) is excluded; the visible trigger still has to carry the ring |
| `apps/backoffice/app/(console)/applications/new/page.test.tsx`, `new-application.scenarios.test.tsx` | `fireEvent.change` on the Applicant; `toHaveValue(id)` | a local `chooseApplicant` (Enter on the combobox, then the option); `toHaveTextContent(label)`; the placeholder is no longer an `<option>` |
| `apps/e2e/journeys/capture.spec.ts` (line ~60), `helpers/application.ts` | the selected `option` of the Applicant; `selectOption` | the combobox named "Applicant" and its text; `selectApplicant` clicks the combobox then the option |


### D18. Admin wording and navigation now follow AIM-35
This tree also holds AIM-35 (`aim-35-admin-read-only-views`), built on the same branch. Where AIM-35 changes what this change specifies, the code follows AIM-35: the admin navigation has three links (Simulated services, Users and roles, Credit policy), and the admin "Not in this release" items read "Editing users" and "Editing credit policy" in place of "User management" and "Product, rule and scorecard settings" (D4, D17 and the console-shell Scenario "The admin console lists its own items too"). The two changes are archived in order, AIM-32 then AIM-35, so the AIM-35 delta ends up as the standing wording. If AIM-35 is cut from the PR, revert `ADMIN_ITEMS_NOT_IN_RELEASE` in `packages/ui/src/components/items-not-in-release.ts` and the admin links in `apps/admin/app/console-shell.tsx` to the wording and single link written here, and the matching assertions in `apps/admin/app/console-frame.test.tsx`.

### D19. One more shadow token and a container-query schedule
Review added one token beside `--shadow-overlay` (D13): `--shadow-menu` in `packages/ui/src/styles.css`, used by the phone menu panel in `shell.tsx`, in place of a hard-coded shadow. The loan schedule (`packages/ui/src/components/schedule-table.tsx`) now switches between its card list and its table by the width of its own container (a Tailwind 4 container query, table from 448 px) instead of the viewport, because the Overview rail leaves the schedule only about 270 px at a 1024 px viewport and the table needs about 339 px. The scroll region and its accessible name are unchanged. A browser check at 768, 1024, 1100 and 1280 px follows the rebuild.
