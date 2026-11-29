# Proposal: AIM-10 (part 2) The loan journeys end to end in the browser

## Why

AIM-10 (BACKLOG.md, Must) asks for repeatable browser tests of F1, F2 and failure-and-retry. Part 1 (`openspec/changes/archive/2026-11-28-aim-10-browser-harness`, PR #11) built the harness and the journeys up to the automated decision. Every step after the decision is now on `main`:
- slice 3: recommend, approve, offer and acceptance
- slice 4b: booking, the supervisor's check, disbursement and the booking retry
- AIM-9: runtime fault modes
- AIM-30: simulation controls

None of these steps has been walked in a real browser. The product owner's 2026-11-28 split puts them in part 2. The video's required steps (F1, F2, one failure or safe retry, then the decision record, loan account and case history) need this proof before the code freeze on Sun 29 Nov 23:59.

## What Changes

Journeys only, added to `apps/e2e`, plus one Compose override setting. No app code, no API and no new dependency. In delivery order (A and B first, then C, D and E):

- **A. F1 end to end.** It continues part 1's auto-approved serial group:
  - The loan officer prepares the offer and records the acceptance with the simulated e-signature.
  - Loan operations submits the booking, and the maker sees no check action.
  - A different supervisor checks it, and the case is booked and disbursed.
  - It runs at desktop (Maria Santos) and at phone width (Rafael Gomez).
- **B. F2 end to end.** It continues part 1's referred journeys:
  - The loan officer recommends a counter-offer with a reason, and an approver within authority approves it.
  - Then offer, acceptance, booking, check and disbursement.
  - Desktop: Joel Reyes, approved by Rina Aquino. Phone: Liza Navarro, approved by Ben Castro, whose ₱250,000.00 authority covers her counter-offer.
- **C. Failure and safe retry, through the admin console's simulation controls.** It uses Leo Santiago's admin session and runs at desktop width:
  - Core banking is set to "Timeout after commit". The supervisor's check lands in "Booking failed", and the case appears in the booking exceptions.
  - With the mode back to "Normal", loan operations retries with the same key, and the case books with one loan account and is disbursed.
  - With the credit bureau in outage, a clean applicant is referred, not declined.
  - Every mode is set back to "Normal" even when a step fails.
  - A phone-width check that the simulated services page is readable at 360 px.
- **D. Unhappy paths:**
  - An approver above their authority can't approve: Ben Castro on Rafael Gomez's ₱500,000.00 request, recommended at ₱480,000.00, at phone width.
  - Approve is unavailable on a decline recommendation (Nico Villareal, desktop).
  - The maker sees no check action on their own booking (inside A, both widths).
  - A stale page gets the conflict message: Ben Castro confirms an approval after Rina Aquino approved (inside B, desktop).
  - Loan operations is refused a case outside its view (both widths).
- **E. Evidence.** The end of F1 and F2 shows:
  - the decision record, loan account and full schedule
  - the disbursement
  - "Records agree"
  - the full case history

  Key-step screenshots, taken only on request as in part 1, are named in the video's order: F1, F2, failure or retry, records.
- **The e2e stack pins its simulation settings.** `apps/e2e/compose.e2e.yaml` sets `SIM_CONTROLS_ENABLED` to `true` and every `SIM_*_MODE` to `normal`, with the service timeout at the Compose default. A value in the developer's shell can't turn the controls off or start a service in a fault. `compose.yaml` is unchanged.
- **More saved sessions.** `setup-auth` also signs in Ella Reyes, Ben Castro and Leo Santiago once each. Every account stays under 5 sign-ins per minute.
- **Wording.** Journeys assert the wording the specs give, including the merged but not yet archived `aim-28-29-ui-ux-hardening` deltas: status notices, the "Automated decision" label and the decision line in the case header. A journey that breaks on an AIM-28/29 change is reported to the product owner, never loosened.

Each width keeps its own applicants, as in part 1. A journey that needs an applicant whose first case must close first (Maria Santos for C, Rafael Gomez for D) runs in a file that Playwright orders after the journey that closes it (design D2). Width coverage per journey is in design D1.

## Architecture

**Implements** (docs/architecture/):

| Section | What this change builds |
|---|---|
| §8 Sequence flows | The browser half of F1 and F2 from the decision to DISBURSED, and the failure flow: core timeout after commit → booking exception → retry with the same key → booked once. Also the bureau outage → referral flow. |
| §9 Security | Browser proof of the checks the API enforces: authority limits, maker-checker on booking (the maker gets no check action), the stale-version conflict, and loan operations' case view. |
| §10 Deployment | The e2e Compose override pins the simulation settings for a repeatable run. The default stack is unchanged. |
| §13 Delivery view | Row "Browser journeys F1, F2, failure (§8)": AIM-10 complete when merged. The solutions-architect refreshes it after archive. |

**Gaps:**
- **G-29 closes.** F1 and F2 run through acceptance and on to disbursement in a browser at 360 px and 1280 px.
- **G-28 closes in part.** F1 and F2 are walked in the console on a freshly reset (e2e) stack. The clean-clone run of the default stack before the demo stays with AIM-24.

No gap opens.

**Departure from the design:** none.

**Departure from the request:**
- Not every journey runs at both widths. Some need an applicant that only one width has free, and the fault modes apply to the whole stack (design D1).
- The maker's self-check refusal (`SELF_CHECK_NOT_ALLOWED`) needs a test-only role change through the database owner login. The browser suite never has that login (part 1, D3). So the browser proves that the maker gets no check action and sees why. The refusal itself stays covered by the API tests.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `browser-journeys`:
  - Adds requirements for the e2e stack's simulation settings, F1 and F2 end to end, the stale-page conflict, the failure-and-retry journeys, the authority and decline-recommendation refusals, and the video-ordered evidence.
  - Modifies "Unauthorized actions are refused in the browser" to add loan operations' case view.

The journeys exercise requirements already in these capabilities without changing them: `referral-recommendation`, `credit-approval`, `loan-offer`, `loan-booking`, `loan-disbursement`, `application-lifecycle`, `simulated-service-modes`, `automated-decision` and `role-access`.

## Impact

| Module | Change and why |
|---|---|
| `apps/e2e/journeys/` | New: `referred-case.spec.ts` (B, which takes over part 1's Joel Reyes and Liza Navarro tests with their titles unchanged), `simulated-failures.spec.ts` (C) and `unhappy-paths.spec.ts` (D1, D2). Extended: `scored-case.spec.ts` (A, D3, E), `unauthorized.spec.ts` (D5). `outcomes.spec.ts` keeps Ramon Cruz only. |
| `apps/e2e/helpers/`, `fixtures/` | Helpers for the offer, booking, check, loan account, disbursement, records-agree and history panels, plus an admin console helper that switches modes and resets them. Applicant allocation for the new journeys. Users with saved sessions grow to six. |
| `apps/e2e/helpers/users.ts` | Saved sessions for all six users, so `setup-auth` also signs in Ella Reyes, Ben Castro and Leo Santiago (`auth.setup.ts` loops over the list and is unchanged) |
| `apps/e2e/journeys/sign-in.spec.ts` (part 1) | The landing checks match "Signed in as <name>" and "Role <role>" in full, because the admin console now also names the administrator in its recent mode changes (design D13) |
| `apps/e2e/harness/`, `selfcheck/`, `scripts/check-evidence.mjs` | The stack-free check of the screenshot order (`evidence-names`), the fault-reset self-check, and the evidence check's six sessions and new planned self-check tests |
| `apps/e2e/compose.e2e.yaml` | Pins `SIM_CONTROLS_ENABLED=true`, the five `SIM_*_MODE=normal` and `SIM_SERVICE_TIMEOUT_MS=3000` on the `api` service. A security-reviewer item. |
| `apps/e2e/README.md` | Sign-in budget, saved sessions, journey order, the pinned settings |
| `BACKLOG.md` (AIM-10 block only), `docs/ai-evidence/log.md` | AIM-10's Status, Proves and Change lines (product-analyst). The part 2 log entry. |
| `docs/architecture/**` | After archive, by the solutions-architect: G-28, G-29 and the delivery view |
| App code, `compose.yaml`, CI, lockfile | None |

**Other lanes:**
- The UI/UX lane (`aim-28-29-ui-ux-hardening`) may still add the sidebar (its task 6.2). Journeys scope link lookups to the page's main content, so a sidebar link with the same name can't change what they click.
- The schedule sits in its own scroll region ("Schedule lines"). Journeys count its lines without needing them in the viewport, which is that change's task 5.1 check.
