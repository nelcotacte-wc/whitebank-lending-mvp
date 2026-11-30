# Claude Design brief: console UI refresh

Status: used on 2026-11-29 for the Claude Design session behind AIM-32 and AIM-33. Kept as the design input and as AI evidence (the task, context and constraints given to the AI). It is not the binding plan: the redesign is built through its own OpenSpec changes, and the specs win over this file.

Inputs:
- Screenshots of every screen at 1280 px and 360 px, taken on the e2e stack.
- An inventory of every error, refusal, notice, empty and loading state in code.
- The PRD and mechanics requirements, read through `docs/product/` and `openspec/specs/console-ux`, `api-errors`, `staff-sign-in`, `role-access`, `credit-approval`, `loan-booking`, `loan-disbursement`.

## 1. Prompt to paste into Claude Design

Attach the screenshots listed in section 4 with it.

```text
Redesign the UI of "WhiteBank Lending MVP", a Philippine bank's personal-loan web app for bank staff (not customers). It is a working MVP. The attached screenshots show the current screens at 1280px and 360px. They are a reference for WHAT the app does, not a layout to copy. You are free to rethink navigation, information architecture, page structure, flows and components. The one hard rule: every core feature listed below must be covered and designed, with its states, at desktop (1280px) and phone (360px). Keep the design system tokens, and keep the strings in the FIXED WORDING list exactly.

DESIGN SYSTEM (keep exactly; no new colours)
- Fonts: Bricolage Grotesque (headings), Manrope (body), JetBrains Mono (references, request ids, timestamps).
- Page #f5f5f9, card #ffffff, ink text #1e1e29, primary ink #1e1e29 (hover #2d2d3d), secondary #dedee8, muted #ececf2, muted text #52526a, border #c4c4d2, input border #6e6e86.
- Gold #d88728 is a FILL only, with ink text on it. Gold text #9d5e17. Focus ring 2px solid #a5631a, 2px offset, on every control.
- Tones (each with a soft background): success #2e7d5b, warning #a5631a, info #435289, destructive #b23138.
- Radii 6/10/14px, subtle card shadow, 44px minimum tap target, WCAG 2.1 AA contrast.
- Status pills: tone + dot or icon + label, on one line. Colour is never the only signal.
- Money "₱12,000.00" with tabular figures; dates "29 Nov 2026"; references and request ids in mono, never wrapped.
- Add a shell: a 248px left sidebar (brand, nav, signed-in name and role, "Sign out") that becomes a top bar with a menu at phone width.

VOICE FOR EVERY MESSAGE
Plain, sentence case. Each message says what happened, whether anything changed, and what to do next. Server failures show "Request id: <id>" in mono. No stack traces, codes or internals on screen. The messages quoted below are today's wording: keep the strings in FIXED WORDING exactly. You may improve any other message if it still follows this voice.

FIXED WORDING (specs and browser tests assert these; use them verbatim where the feature appears)
"Staff console", "Admin console", "Cases", "Case list", "New application", "Sign in", "Sign out", the six form labels (Applicant, Loan amount (PHP), Tenor (months), Declared monthly income (PHP), Verified monthly income (PHP), Submit application), "Something went wrong", "The service is not reachable", "Your session expired", "Your session ended", "Too many sign-in attempts", "Try again in", "Open the existing application", "already has an open application", "All three consents", "Case returned to the loan officer", "did not go through", "changed by someone else", "You made this recommendation", "above your approval authority", "not confirmed by core banking", "Retrying will not help", "Retry the disbursement", "Case not found".

CORE FEATURES (each must have a designed home; how you group them into screens and navigation is up to you)
- Staff sign-in and admin sign-in as separate consoles, each account limited to its own console.
- Five staff roles see only what their role allows: loan officer, approver, loan operations, loan operations supervisor, plus the tenant administrator in the admin console.
- Case list (work queue) per role, plus a booking exceptions view for loan operations roles.
- Capture a loan application with three recorded consents, then an automated decision.
- Decision outcome: auto-approved, referred for review or auto-declined, with score, grade A-E, readable reasons, rule results and score breakdown.
- Referral review: the loan officer recommends approve or decline with a reason; the approver approves within their authority limit, declines, or returns the case. Maker-checker: the recommender cannot decide.
- Re-check of a case that was referred because a service had an outage.
- Offer prepared from a core banking quote, then the borrower's acceptance with a simulated e-signature.
- Booking into simulated core banking by loan operations (the maker), checked by a different supervisor (the checker). Booking failure with a safe retry.
- Disbursement (simulated payout), payout failure with a safe retry, the loan account and repayment schedule, and a "records agree" check.
- Immutable decision record with inputs, versions and outcome, and a replay check that reproduces it.
- Case history timeline: who, role, when, from, to and reason, for every state change.
- Admin: switch each simulated service (credit bureau, KYC/AML, core banking, e-signature, disbursement) between normal, outage and timeout, with a confirmation, a warning while any service is not normal, and a log of recent changes.
- Every simulated service, assumption and unfinished feature labelled ("Simulated", "Prototype: services are simulated", "Not in this release").
- A placeholder for the customer site, which is out of scope.

CURRENT SCREENS, FOR REFERENCE (what exists today; regroup freely)
1. Staff sign-in ("Staff console") and admin sign-in ("Admin console"): Email, Password, "Sign in", label "Prototype: services are simulated".
2. Landing per role: "Signed in as <name>", role, "Sign out", card "Available now" (links "Case list", "New application"), card "Planned features" (each "Not in this release"), note that bureau, KYC/AML, core banking, e-signature and disbursement are simulated.
3. Admin landing with "Simulated services": one card per service with a mode pill, a mode switch and recent changes.
4. "Cases": tabs "All cases" and "Booking exceptions" (loan operations roles only); table on desktop, cards on phone; columns Reference, Applicant, Amount and tenor, Status, Grade, First reason.
5. Case detail: "Back to cases", reference + status pill, applicant facts, section nav, outcome banner (Auto-approved / Referred for review / Auto-declined with score, grade A-E and reasons), action panels by role and status (re-check after an outage, recommendation, approver decision with authority, offer and acceptance, booking by a maker, booking check by a different supervisor, booking failed with retry, disbursement, loan account with repayment schedule, records agree), then Request and income, Consents, Decision summary (reasons, rule results, score breakdown, recommended terms, versions, service results each labelled "Simulated"), Decision record ("Run replay check"), History timeline.
6. "New application" form: Applicant, Loan amount (PHP), Tenor (months), Declared monthly income (PHP), Verified monthly income (PHP), three consents with text and "Consent text version v1", "Submit application" (pending: "Running checks…").
7. Customer site placeholder: "The customer site is not part of this MVP".

ERROR, REFUSAL AND EMPTY STATES (design every one; today's wording is shown, and FIXED WORDING applies)
A. Full-page states, one consistent layout (inside the shell when signed in):
- Generic error: heading "Something went wrong", message in a destructive alert, "Request id: <id>", button "Try again". Messages: "Something went wrong while loading this page. Try again." / "The service is not reachable. Try again shortly."
- Not allowed: heading "You are not allowed to open this page", message e.g. "Your role (Approver) can't open this case at its current stage.", link "Back to cases" (or "Back to sign-in").
- Case not found: heading "Case not found", "No case with this id. Check the link or open it from the case list.", request id, "Back to cases". No "Try again".
- Page not found (404): NEW. Today it is Next.js's unstyled default. Design a branded one with a way back ("Back to cases" signed in, "Back to sign-in" signed out).
- Loading: "Loading…" skeleton for console pages.
B. Sign-in:
- Notices: "Your session expired. Sign in again." / "Your session ended. Sign in again."
- Refusals (destructive alert above the fields): "The email or password is incorrect." / "Too many sign-in attempts. Wait before trying again." + "Try again in 42 seconds." / "This account uses the admin console at http://localhost:3002." (address is a link) / "Sign-in could not be completed. Try again shortly."
- Field messages under each field: "Enter your email." / "Enter a valid email address." / "Enter your password."
C. New application form:
- Under fields: "Choose an applicant." / "Enter the loan amount." / "Amount must be between ₱20,000.00 and ₱500,000.00." / "Tenor must be 6 to 36 months." / "Enter declared monthly income." / "All three consents are required before submitting."
- A summary line "Fix the 2 highlighted fields."
- Form-level: "This form has expired. Reload the page and try again." / "Nothing was saved. Check the details and submit again."
- Duplicate: "The applicant already has an open application" with link "Open the existing application".
D. Case page:
- Success notices (one polite status line near the top, never an alert): "Recommendation sent. An approver decides next." / "Case declined. No further action is needed." / "Offer prepared. Record the borrower's acceptance next." / "Acceptance recorded. Loan operations books the loan next." / "Booking submitted. A loan operations supervisor checks it next." / "Payout sent. The case is disbursed." / list notice "Case returned to the loan officer."
- Refusals (inline, beside the action): "This case was changed by someone else. Reload the case to see its current state." / "₱480,000.00 is above your approval authority of ₱250,000.00. An approver with a higher authority must decide this case." / "You made this recommendation, so another approver must decide it." / "You prepared this booking; a different user must check it." / "Nothing was saved."
- Maker-checker hints (neutral info): "Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer." / "A loan operations supervisor other than the maker must check this booking."
- Booking failed panel: "Booking not confirmed by core banking (simulated): it did not answer in time. The outcome is unknown. Retrying with the same key is safe and cannot create a second account." / "Core banking (simulated) is unavailable (outage). No account was created. Retry the booking when it is back." Notice: "The booking did not go through. See Booking failed."
- Disbursement failed: "Disbursement (simulated) did not answer in time (timeout). The payout may or may not have been made. Retry the disbursement; the same key cannot pay twice." Notice: "Booked as <account>. The payout did not go through. See Disbursement."
- Re-check after an outage: "The case stays Referred for review: a re-check does not change its status." / "The case can only be recommended for a decline."
- Simulated notes (labelled, never hidden): "Core banking and disbursement are simulated. Nothing real is booked or paid." / "Disbursement is simulated. No money has moved."
- Confirmation dialogs before every consequential action. Cancel comes first and has focus; refusing actions (decline, return) use the destructive style. Titles and confirm labels: "Approve this case?" / "Confirm approval"; "Decline this case?" / "Confirm decline"; "Return this case to the loan officer?" / "Confirm return"; "Send this recommendation?" / "Confirm recommendation"; "Record acceptance and e-signature?" / "Confirm acceptance"; "Submit booking for check?" / "Confirm submit"; "Book and disburse this loan?" / "Confirm and book"; "Retry booking?" / "Confirm retry"; "Retry disbursement?" / "Confirm retry"; "Re-check credit bureau?" / "Confirm re-check".
E. Admin simulated services:
- Warning banner when any service is not Normal: "The simulated credit bureau is in outage mode. Switch it back to Normal below."
- Switch confirm: "Switch the simulated credit bureau to outage?" / "Confirm switch", with "Calls to the simulated credit bureau will fail at once until you switch it back. New applications will be referred."
- Results: "The simulated credit bureau is now in outage mode." / "The change was not made. Try again." / "The recent changes could not be loaded. Reload the page to try again."
- Controls off: "Simulation controls are off in this environment." + "Each simulated service still runs in the mode it was started with, so a fault set at start-up is not shown here."
F. Empty states:
- Loan officer: "No applications yet. Start one with "New application"."
- Approver: "There are no cases to show. Cases reach approvers once a loan officer recommends them."
- Loan operations: "There are no cases to show. Cases reach loan operations from offer acceptance."
- Booking exceptions: "There are no booking exceptions. Failed bookings, and booked cases that have no payout yet, are listed here."
- Admin: "No mode changes yet."

DO NOT
- Add global search, notifications, KPI tiles, charts or anything with no feature behind it.
- Add customer-facing screens.
- Show real names or bank data. Use synthetic data only (e.g. Maria Santos, APP-…, SYN-0001).
- Use a red alert for success, or colour alone for any status.

Deliver: your screen set at 1280px and 360px, a one-line map from each CORE FEATURE to the screen that covers it (so nothing is missed), every state above, plus a short component list (shell, page header, panel card, status pill, alert/notice, field message, confirm dialog, empty state, full-page error, data table/card list, fact list, timeline).
```

## 2. Requirements the redesign must keep meeting

| Source | What it asks of the UI |
|---|---|
| Mechanics standard on clear outcomes | Clear approved, referred, declined and pending states; a confirmation before consequential actions; useful error messages |
| Mechanics standard on transparency; LND-IH-007 | Simulated services, assumptions and gaps labelled; an outage or timeout trigger per service |
| Mechanics capabilities 2–6; LND-DEC-007, LND-BKG-005 | Field messages for out-of-limit or incomplete applications; readable reason codes on every decline and referral; a booking exception list; a demonstrable failure and safe retry |
| PRD customer experience | An outage routes to a person, not a decline |
| LND-NFR-013; PRD responsive requirement | WCAG 2.1 AA; responsive web |
| Scoring: working application and user experience (15 points) | Usable flows per role, validation, clear outcomes and reason codes, understandable errors. Visual polish has no score of its own. |
| `console-ux` spec | AA contrast; pills with tone, dot and label; one polite `role="status"` notice per action and never `role="alert"`; Cancel first and focused; destructive style for refusing actions; `aria-invalid` and `aria-describedby` on fields with one count announcement; a 2 px focus ring; 44 px tap targets; formats for money, dates and ids; "Case not found" with no retry |
| `api-errors` spec | Problem details with a fixed code; a 500 says try again and quotes the request id, with no internals |
| AGENTS.md non-negotiables | Confirmation before approve, decline, book and disburse; errors say what happened and what to do; phone and desktop width; synthetic data only |

Wording that specs or e2e journeys assert, which must not change: "Staff console", "Admin console", "Cases", "Case list", "New application", "Sign in", "Sign out", the form labels, "Something went wrong", "The service is not reachable", "Your session expired", "Your session ended", "Too many sign-in attempts", "Try again in", "Open the existing application", "already has an open application", "All three consents", "Case returned to the loan officer", "did not go through", "changed by someone else", "You made this recommendation", "above your approval authority", "not confirmed by core banking", "Retrying will not help", "Retry the disbursement", "Case not found". Any other wording change needs the spec changed first.

## 3. Gaps found while preparing this brief

Status as of 2026-11-29, when the brief was written. AIM-32 addresses gaps 1 to 3 (a branded not-found page, a root `error.tsx` backstop, and the request id on a failed page load through the console frame). AIM-33 covers the case-page items (5 to 7). Gap 4 is checked during those changes. See their OpenSpec changes for what was built.

1. **No branded 404.** Neither console has a `not-found.tsx`, so an unknown address shows Next.js's unstyled default page. The same holds signed in and signed out, in both consoles. Screenshots: `e-unknown-page-404-*`, `e-admin-unknown-page-404-*`.
2. **No root error boundary.** Each console has only `(console)/error.tsx` and `loading.tsx`. There is no `global-error.tsx` or root `error.tsx`, so a crash outside the console group, such as on the sign-in page, falls to a Next default.
3. **500 errors show no request id.** The error boundary says "Something went wrong while loading this page. Try again." with no request id. The `api-errors` spec expects the request id on a 500.
4. **Error detail not found in code.** The texts for `DUPLICATE_OPEN_APPLICATION`, `TOO_MANY_MODE_CHANGES` and `INTERNAL_ERROR` were not located, so the API's sentence is shown as it arrives. Check them before the design freezes their look.
5. **Review fields use `role="alert"`.** `FieldMessage` in `apps/backoffice/app/(console)/cases/[id]/review-fields.tsx:18` uses `role="alert"` for review-form field messages. `console-ux` forbids this only on the application and sign-in forms, and for notices. This is not a violation, but it is inconsistent: check it while that panel is being restyled.
6. **Section collapse not built.** The "Show all rules" and "Show all instalments" collapse (W4 of the hardening plan) is not in the code.
7. **Untested keyboard behaviour.** Escape closing a dialog and Enter opening a focused row are not covered by any test found.

## 4. Screenshots to attach

All screenshots are in `~/Desktop/whitebank-ui-screenshots/`, at 1280 px and 360 px. They are local only and not in git. The suggested set below is already copied into its `attach/` folder:

- Sign-in: `a-staff-sign-in-default`, `a-staff-sign-in-validation-errors`, `a-staff-sign-in-wrong-credentials`, `e-too-many-attempts`, `e-wrong-console-staff`, `e-session-expired-notice`
- Landings: `b-paolo-landing`, `b-leo-landing`
- Lists: `c-paolo-case-list`, `c-ella-booking-exceptions`
- Form: `d-new-application-blank`, `capture-amount-out-of-limits`, `duplicates-open-application-message`
- Case detail: `outcome-auto-declined-ramon-cruz`, `2-01-f2-referred-*`, `2-03-f2-approver-within-authority-*`, `2-05-f2-stale-page-conflict-*`, `1-05-f1-offer-accepted-*`, `1-07-f1-maker-no-check-*`, `3-02-failure-booking-failed-*`, `3-08-failure-bureau-outage-referred-*`, `1-08-f1-checked-and-disbursed-*`, `1-02-f1-decision-record-*`
- Errors: `d-not-allowed-view`, `e-case-not-found`, `e-unknown-page-404`
- Admin: `3-01-failure-core-banking-switched-*`, `3-09-failure-simulated-services-phone-*`
- Customer site: `a-customer-site-placeholder`

Not captured:
- The "service not reachable" page, because it needs the API stopped.
- The admin "controls off" state.
- The case-page loading state.

The prompt describes each of these in words.
