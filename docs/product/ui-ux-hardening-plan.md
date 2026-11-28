# UI and UX hardening plan (AIM-28, AIM-29)

Status: approved by the product owner, 2026-11-29 (see `decisions.md`). This is the brief for one lane. The binding plan is the OpenSpec change that lane proposes from it: proposal, tasks and spec deltas, approved by the proposal-verifier.

## Goal

Make the staff and admin consoles read clearly for every role, and look like the reference prototype's design system. Change no business rule and no API.

Why this is worth doing:
- The 15-point "working application and user experience" criterion scores usable flows for each role, validation, clear outcomes and reason codes, and understandable errors.
- The engineering standards ask for clear approved, referred, declined and pending states, a confirmation before each consequential action, and useful error messages.
- Visual polish has no score of its own. So the UX fixes come first, and the look comes second.

## Inputs

- **Design system:** the reference prototype, summarised in `docs/product/prototype-analysis.md` §9. The raw file is in `docs/challenge-materials/prototype.html`. Search it, never read it whole, and never copy from it.
- **Code audit:** the design-reviewer's audit of main at 2794c2d, findings 1 to 13. The fixes are listed below, with file references.
- **Live walkthrough:** the web-e2e audit of main at 360 px and 1280 px, with 134 screenshots of F1, F2, a decline and the unhappy paths. Its findings are under group 4 as "W" items.
  - It found no horizontal overflow at 360 px.
  - It confirmed that every server-side refusal works: authority, role, view, stale version and duplicate submit.

## Tickets, branch, PR

- **AIM-28** (widened from "colours only"): apply the prototype's design system, meaning tokens, primitives, components and the shell.
- **AIM-29** (new): UX hardening, meaning action feedback, error and focus handling, and consistent presentation.
- **One slice, one OpenSpec change, one PR.**
  - Change: `aim-28-29-ui-ux-hardening`.
  - Branch: `feat/AIM-28-29-ui-ux-hardening`.
  - PR title: `[AIM-28][AIM-29] Harden the console UX and apply the prototype design system`.
- Before the lane starts, the product-analyst updates BACKLOG.md and `decisions.md`. This plan reverses the 2026-11-28 ordering, which put AIM-28 last and limited it to colours.

## Guardrails

- Frontend only: `packages/ui`, `apps/backoffice/app`, `apps/admin/app`. No API, database or migration changes. Server rules stay where they are, and the UI only reflects them.
- **No new dependency without asking.** The toast is built from what is already there (a `role="status"` region), not a toast library.
- **Fonts:** the prototype uses Bricolage Grotesque, Manrope and JetBrains Mono, all open-licensed.
  - Self-host them with `next/font/local`.
  - The lane asks the product owner before downloading the font files, naming each file, its source and its size.
  - Nothing is fetched from Google at build time or at runtime.
  - If the answer is no, use the system stack.
- **e2e safety.** The journeys assert spec wording, labels, headings and roles, not classes. Do not:
  - rename `FORM_LABELS`, the headings "Staff console", "Admin console" and "Cases", the links "Case list" and "New application", or "Sign in" and "Sign out";
  - change the `CASE_LIST_NAME` caption or `SIMULATED_OUTCOME_NOTE`;
  - add any new `role="alert"`, or a second link with the same name.

  Success notices use `role="status"`. Where wording must change, change the spec first.
- **Contrast:**
  - Gold `#D88728` is never used for text or focus rings on white (2.8:1). Use gold 700 `#A5631A` (4.8:1) for gold text.
  - Ink text on gold is 5.8:1, so ink is the text colour on gold buttons.
  - Every token pair used for text must pass WCAG AA.
- **Colour is never the only signal:** pills keep their icon or dot and their label.
- **No fake features.** The prototype's top-bar search, notifications, simulation button and KPI grid have nothing behind them in this MVP, so they are left out, not mocked.

## Groups and order

### Group 1. Tokens (AIM-28) — S, frontend-dev

Rewrite the values in `packages/ui/src/styles.css`. The semantic names stay, so components pick up the change without edits.

| Token | Value |
|---|---|
| primary | ink 900 `#1E1E29`, with white text. Hover is ink 800 `#2D2D3D`. |
| background | slate 050 `#F5F5F9` for the page; cards stay white |
| foreground | ink |
| muted text | slate `#52526A` |
| border, input | slate scale |
| accent (new) | gold `#D88728`, with ink text; accent text is `#A5631A`; soft gold is `#FBF3E3` |
| success (new) | green `#2E7D5B`, plus soft and soft-foreground pairs |
| warning (new) | gold 700, plus soft pairs |
| info | blue `#435289`, plus soft pairs |
| destructive | red `#B23138`, plus soft pairs |
| ring | gold at 40% opacity, drawn over a 2 px offset so it is visible on both white and slate |
| radius | 6, 10 and 14 px for sm, md and lg |
| shadow | one soft card shadow |
| fonts | sans is Manrope, display is Bricolage Grotesque, mono is JetBrains Mono, each with a system fallback |

Done when every text pair passes AA, and the unit tests and e2e run are unchanged and green.

### Group 2. Primitives (AIM-28) — S, frontend-dev

- **Button** (`primitives/button.tsx`). Variants:
  - `default` (white with a border);
  - `primary` (ink);
  - `accent` (gold with ink text, for the one main action per screen, such as Submit application, Approve, Book or Disburse);
  - `destructive` (red, for Decline and Return);
  - `ghost`;
  - a size `sm`.

  Map the existing `secondary` and `outline` onto these. The `min-h-touch` size stays.
- **Badge, Card and Alert.** Alert gets tones (success, warning, danger, info) that use the new soft pairs. Card gets the shadow and the lg radius.
- **Input, Select and Textarea:** the gold focus ring and the md radius.

### Group 3. Components (AIM-28) — M, frontend-dev

- **`StatusPill`**: a dot pill with the prototype's tones.
  - ok (green): Auto-approved, Approved, Offer accepted, Booked, Disbursed.
  - warn (gold): Referred, Recommended, Booking pending check.
  - bad (red): Auto-declined, Declined, Booking failed.
  - neutral: Draft, Submitted.
  - The icon and label stay. This fixes audit finding 3, where Approved looked like the primary button.
- **`OutcomeBanner`, `RuleResultList`, `ReasonList`, `ScoreBreakdown`:** the ok, bad and info tones; ✓, ✕ and ! rule rows; reason chips. Reason codes become text-sm, not text-xs (finding 13).
- **Grade badge A to E**, wherever the grade is shown.
- **Money and IDs:** `Money` uses tabular numbers. Loan account numbers, request keys and timestamps use mono.
- **Tables** (case list, booking exceptions, schedule): uppercase small headers (at least 11 px), row hover, and the same empty state everywhere. Check widths from 768 to 900 px for overflow (finding 9). Do not extract a shared table component unless that is the smallest fix.
- **Page titles** use the display font.

### Group 4. UX hardening (AIM-29) — L, frontend-dev, then qa-tester. Split it into 4a (items 1 to 4, W2, W3) and 4b (the rest).

Each item is a Scenario in the spec delta, so qa-tester can test it.

1. **Feedback after every consequential action** (finding 1, High). After recommend, approve, decline, return, prepare offer, record acceptance, book, check and disburse, the page shows a `role="status"` notice in the prototype's voice, saying what happened and what comes next, for example "Recommendation sent to Rina Aquino (approver)."
   - Decline and return redirect to `/cases`, so they carry the notice there with a query flag.
   - The code is in `apps/backoffice/app/(console)/cases/[id]/actions.ts` at :255, :288, :290, :346 and :396, and `case-detail-view.tsx` at :126.
2. **Destructive styling** for Decline, Return and any confirm that refuses or reverses something (finding 4: `approver-panel.tsx` :235 and :238, and `confirm-dialog.tsx`). The confirmation dialog keeps Cancel first in focus and in the same position at every width (finding 13: `confirm-dialog.tsx:89`).
3. **Form errors are announced** (finding 5: `application-form.tsx` :66 to :70, `sign-in-form.tsx` :101 to :105).
   - Use `aria-invalid` and `aria-describedby`, plus one polite live region, matching the case panels' pattern.
   - Check the e2e alert counts before adding any `role="alert"`.
4. **Focus is visible** on every link and control (finding 6: `application-form.tsx:164`, using `LINK_CLASS`).
5. **One set of form primitives** (finding 7). The local Select, Checkbox, FieldMessage and Field in `application-form.tsx` (:41 to :66) and `review-fields.tsx` (:17 and :76) use the primitives. This is only to fix inconsistency the user can see; it is not a refactor.
6. **Consistent presentation** (finding 11):
   - Decision date, age and score use the shared formatters (`case-detail-view.tsx` :139, :210 and :268).
   - `replay-result.tsx:53` shows reason codes in the same staff wording as `reason-list.tsx`.
   - The same empty state and loading state appear in both consoles.
7. **No internal ticket keys on screen** (finding 12: `landing-view.tsx` :68 to :83). Unbuilt areas read "Not in this release" and keep their label.
8. **Findings from the live walkthrough (W).** Screenshots are in the audit's scratch folder.
   - **W2 (High): reasons sit next to the outcome.** On referred and declined cases, the banner says "See the reasons below", but the reasons are 1,400 to 1,900 px further down. Show the reason text and codes, and the referral trigger, inside or directly under the outcome banner.
   - **W3 (High): the final decision is visible.** A disbursed or recommended F2 case still shows only the automated "Referred for review" banner. Add a line under the status with the final decision: who approved, the amount and tenor, and whether it was a counter-offer. Label the original banner as the automated decision.
     - **Check first:** if the e2e journeys or specs assert the banner's exact text, add the label in a separate element rather than changing the asserted string.
   - **W4 (High, M): the case page is navigable.** It is 5,300 to 9,200 px tall at 1280 and up to 12,000 px at 360.
     - Add section links at the top: Decision, Review, Offer, Booking, Loan account, History.
     - Show only Warning and Fail rule rows by default, with "Show all rules".
     - Show the first rows of the schedule, with "Show all instalments", at both widths.
     - Keep every heading the e2e journeys use.
   - **W5 (Med): no dead ends.**
     - A signed-in user refused a case gets "Back to cases", not "Back to sign-in".
     - A case id that doesn't exist shows "Case not found" with "Back to cases", not "Something went wrong / Try again".
   - **W6 (Med): one date format and one money format** (merges with item 6).
     - Today three date styles appear on one case: "Nov 29, 2026, 7:03 AM (Manila)", "29 Nov 2026" and "2026-11-29".
     - Service results show "Monthly obligations 12000.00" with no ₱ and no thousands separator.
   - **W7 (Med): per-field validation messages.** A counter-offer with no reason shows one generic sentence three times. Show "Choose a reason" and "Enter a note" on their fields, with no repeated banner.
   - **W8 (Med): the wrong-console message is a link.** "This account uses the admin console at …" becomes a link built from the configured admin URL (`ADMIN_PUBLIC_URL`), not a fixed localhost text.
   - **W9 (Med): the sign-in limit says how long to wait,** but only if the API already returns the wait time, for example in a `Retry-After` header. Otherwise leave it, since this lane changes no API.
   - **W10 (Med): an over-authority approver is told what to do next.** Under the disabled Approve, reuse the API's wording that an approver with higher authority must decide the case, and that it can be returned to the loan officer.
   - **W11 (Low): case list at 1280.**
     - Case numbers no longer wrap mid-word ("APP-/1008").
     - The status pill stays on one line.
     - The "Prototype" badge and the back link get space between them.
   - **W12 (Low): landing page copy** (merges with item 7).
     - Hide "Coming in later items" when nothing is planned.
     - Write the simulated-services note in the present tense.
   - **W13 (Low): tap targets at 360.** Text links such as case numbers and "Back to …" get the touch height (`min-h-touch`) or padding.
   - **W14 (Low): radio and decline fieldsets** fill their card width.
   - **Owned by another lane:** W1, the empty admin console. Lane C (AIM-9) builds the simulated-service controls. Until it merges, the outage and timeout failure can't be shown from the UI. This lane only removes the ticket key from that page (item 7).

### Group 5. Shell (AIM-28) — M, frontend-dev. Gated, and can be dropped.

**Gate:** lane D (AIM-10 part 2) is merged to main, and main is merged into this branch. The product owner runs that merge.

- The prototype's 248 px dark sidebar (ink 900), with the gold active indicator, in both consoles.
- Below 860 px it becomes a drawer behind a menu button.
- The sidebar **replaces** today's header links instead of repeating them, so each link name exists once.
- It shows only pages that exist for the signed-in role, with no counts, search or notifications.
- The breadcrumb top bar keeps the existing `main > header` structure and the headings.
- Run the full e2e suite on desktop and phone before handing over.

If the gate isn't met by the cut-off (about Sun 20:00), drop group 5 and list the sidebar as a deferral.

### Group 6. Verify — every group

- `pnpm` lint, typecheck and unit tests (Vitest) after each group.
- After groups 4 and 5: the full e2e run (`pnpm --filter @whitebank-lending-mvp/e2e e2e`) on the e2e stack. Ask before starting it, since only one stack runs at a time.
- The web-e2e agent takes before and after screenshots at 360 px and 1280 px of F1, F2, a decline and the unhappy paths.
- /spec-review, then a manual test (Parts 1, 2, 4, 5 and 8 of `docs/product/manual-test-script.md`).
- Then the reviewer, the design-reviewer, and the security-reviewer (only if a change touches sign-in, session or error output).
- Then the AI log entry, the archive and the solutions-architect update.

## Merge order and timing

- Start now. Groups 1 to 4 are independent of the other lanes: they touch only presentation files that lanes C and D don't edit.
- **Lane C (AIM-9)** adds an admin page. It picks up the tokens automatically, so merge main again after AIM-9 lands.
- **Lane D (AIM-10 part 2)** asserts wording, not style. Groups 1 to 4 must not change any wording it asserts. Group 5 waits for lane D to merge.
- **If time runs short, cut from the bottom:** group 5 first, then the group 3 tables and grade badge. The minimum is groups 1 and 2, plus group 4 items 1 to 4, W2 and W3. W4 comes next, because it decides how the demo video reads.

## Out of scope

- Queue tabs and SLA chips (AIM-17, deferred).
- Admin settings, users and roles screens (deferred). The admin console shows only what exists. Don't claim more in the demo.
- KPI dashboards, global search, notifications and dark mode.
- Any change to API wording, error codes or business rules.
