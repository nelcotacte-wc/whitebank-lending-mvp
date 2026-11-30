# Design

## Context

See proposal.md for why. What is true today (main with AIM-32 applied):

- One page, `apps/backoffice/app/(console)/cases/[id]/page.tsx` with `case-detail-view.tsx`. Order: header (reference H1, facts), the "Case sections" links, the outcome banner ("Decision outcome" region), then `CaseNotices` wrapping the role's action panels (re-check, recommendation, approver, offer, booking, booking check, booking failure, disbursement, loan account, records agree), "Earlier on this case", "Request and income", "Consents", "Decision summary", "Decision record", "History".
- Which action panel shows is decided by `shown-panels.ts` from the API's `actions` for the role and the case status. The server decides who may act; the panels only reflect it.
- There is no tab and no view parameter. The one query is `?replay=1` on the "Run replay check" link (`page.tsx`), whose result renders inside the Decision record section. Actions call `revalidatePath('/cases/<id>')`; only the approver's return redirects, to `/cases?notice=returned`.
- Panels carry ids and `tabIndex -1` headings so focus can move to a panel after an action (`panel-card.tsx`, `section-ids.ts`).
- Many tests pin this single-page shape: `case-navigation`, `case-readability`, `case.scenarios`, `page.test` and the panel suites in `cases/[id]/`, and the e2e helpers `case-page.ts`, `loan-records.ts`, `decision-record.ts`, `main-area.ts`, `booking.ts`, `offer.ts`, `review.ts`, used by F1 and F2 (`scored-case.spec.ts`, `referred-case.spec.ts`) and by `unhappy-paths`, `unauthorized`, `duplicates` and `capture`.
- AIM-32 provides the shell, `PageHeader`, `Skeleton` (including `CasePageSkeleton`), the restyled `ConfirmDialog` and `DataTable`/`Tabs` primitives. This change builds on them and is applied after AIM-32 is merged.

The design source is page 4 of the redesign (outside git): artboards 4.01 to 4.21 for the Overview and its role states, 4.22 to 4.25 for the other tabs, 6.10 to 6.12 for loading and confirmations. Like AIM-32, they show what to build, not code to copy.

## Goals / Non-Goals

**Goals:**
- The four tabs, the progress row and the "Next step" panel per role, as the artboards show them, at 1280 px and 360 px.
- Every action, confirmation, notice, refusal and asserted string stays. A string, region name or heading changes only where a delta in this change says so.
- Server-rendered tabs: no script needed to read any tab, no new API call.

**Non-Goals:**
- Any API, database, rule, permission or status change.
- New actions or new information. The waiting and closed cards re-state what the status already says.
- New confirmation wording beyond what the artboards show (D9): only text no scenario or test pins is changed, and only to the artboards' wording.
- Client-side tab switching, prefetch tricks or animations.

## Decisions

### D1. Tabs are a `?tab=` search parameter on the existing route
`/cases/<id>` stays one route. The server component reads `searchParams.tab` (`overview` default, `decision`, `record`, `history`; anything else is Overview) and renders the header, the tab bar and only the open tab. The tabs are links inside a `nav` named "Case sections", with `aria-current="page"` on the open one. They are page links, so they carry no `tab` roles (no tabpanel, no arrow-key handling), the same pattern as the AIM-32 `Tabs`. Server actions keep `revalidatePath('/cases/<id>')`, which covers every query string of that page. The approver's return redirect is unchanged.
- Alternative: sub-routes `/cases/<id>/decision`. Rejected: four more route files, a shared layout that does not re-render on navigation (the case would have to load in each), and every action's revalidation would need four paths.
- Alternative: client-side tabs from one render. Rejected: it hides content behind a control, which the product owner's rule (nothing hidden behind a control) forbids, and it needs script.

### D2. Only the open tab is rendered, from the one case load
`page.tsx` already loads the case once. Each tab component takes that data. No extra case request. A closed tab's content is not in the HTML. The Overview needs the viewer's role for the "Next step" eyebrow, so the console frame and the page share one cached read of the home endpoint (one request per render). This replaces the removed rule "Nothing SHALL be hidden behind a control" on purpose: the other tabs' content is one link away, each at its own address, and never behind a control that needs script. The case-page-layout requirement "The case page has four tabs, each at its own address" states it.

### D3a. Where each piece lives
"Earlier on this case" (the review summaries) stays on the Overview with the action panels, as an information panel. The Decision summary's "earlier decision records" list stays on the Decision tab. The two sentences that point across tabs (the review fields and the record note) are reworded to name the tab; the re-check summary sits on the same tab as Service results, so it keeps "below" (case-page-layout "Cross-references name the tab they point to").

### D3. Overview layout: the DOM order is the phone order
The Overview renders: progress row, outcome banner, the "Next step" panel, then the information panels. A CSS grid places the Next step panel in a right column beside the information panels from 1024 px up, and leaves the DOM order on a phone. This is the order the artboards show on a phone and keeps keyboard order the same as reading order.

### D4. "Next step" is a wrapper around the existing panels, not a rewrite
A `NextStep` component adds the eyebrow "Next step · <role label>" and the card chrome around the role's existing panel(s) (the same components `case-detail-view.tsx` renders today, with their ids, headings, forms, dialogs and refusals unchanged). A pure function `nextStepCard(role, status, shownPanels)` decides the extra cards: a waiting card when the role has no action on an open case, a "Closed" card on a closed one. The card texts come from the artboards ("Waiting for an approver", "Waiting for acceptance", "Waiting for booking", "Closed", "No further action is needed."). Because the panels are unchanged, `shown-panels.ts` stays the single place that says which panel a role sees.

### D5. The progress row is a pure function of status and history
`progressSteps(status, wentThroughReview)` returns the steps and each step's state. A case went through review when its history has an entry from or to REFERRED. The steps are Decision, Review (only then), Offer, Booking, Payout.

| Status | Done | Current | Stopped |
|---|---|---|---|
| AUTO_APPROVED, or APPROVED with no offer accepted | Decision (and Review) | Offer | |
| REFERRED, RECOMMENDED | Decision | Review | |
| OFFER_ACCEPTED, BOOKING_PENDING_CHECK | through Offer | Booking | |
| BOOKING_FAILED | through Offer | | Booking |
| BOOKED | through Booking | Payout | |
| DISBURSED | all | none | |
| AUTO_DECLINED | | | Decision (only step) |
| DECLINED | Decision | | Review |

DRAFT and SUBMITTED are transient in the MVP (capture and submit are one request), and WITHDRAWN and INFO_REQUESTED are deferred (G-22); none has a row. A status not in the table shows no current step. Each step carries a word as well as a colour ("done", "current", "stopped" as visually hidden text and a mark), so colour is never the only signal.

### D6. Notices live on the Overview
`CaseNotices` wraps only the Overview's Next step and information panels. Opening another tab is a navigation, so the client state that holds a notice is dropped with it; the notice never shows on a tab it does not describe, and it never describes a later state (the existing "A notice never describes a later change by someone else" rule).

### D7. Replay is a tab address
`?tab=record&replay=1`. `page.tsx` already handles `replay`; the result renders in the Decision record tab. The older `?replay=1` (used by `apps/e2e/helpers/decision-record.ts` and the AIM-32 notes) still works: `replay=1` with no `tab` opens the Decision record tab. The failure alert's own link uses the new address.

### D8. Focus and ids survive
Panel ids and `tabIndex -1` headings are unchanged, so focus after an action still lands on the panel heading in the Overview. Panel regions keep their accessible names, so the e2e helpers keep finding them.

### D9. Confirmation wording follows the artboards only where nothing pins today's
Today's confirm labels already match the artboards (Confirm approval, Confirm decline, Confirm return, Confirm recommendation, Confirm acceptance, Confirm submit, Confirm and book, Confirm retry, Confirm re-check). Titles and bodies differ in places: for example the approver's dialog title is "Approve <terms>?" and the artboard's is "Approve this case?" with the terms in the body, and the retry text says "cannot pay twice" where the artboard says "cannot be paid twice". The product owner's decision lists per-action confirmation wording as built, and the rule is to keep every asserted string. So: where a scenario or test pins today's text it stays; where none does, the artboard's wording is adopted (task 2.6). Task 1.1 writes the exact table, with each row marked "pinned by <file:line>" or "unpinned", and every pinned difference is listed under Known differences.

#### D9 appendix: the ten confirmation dialogs (task 1.1)

Artboard 6.12 wording against today's wording. "Text" is the dialog body. Code lives in the panels in `apps/backoffice/app/(console)/cases/[id]/` and in `booking-text.ts`. Confirm labels all match the artboards and are pinned by `confirmations.scenarios.test.tsx` (lines 150 to 207, one case per dialog) and by `notices.scenarios.test.tsx` (`confirmWith`, lines 262 to 287).

| # | Dialog | Today: title / text / confirm label | Artboard 6.12: title / text / confirm label | Pinned |
|---|---|---|---|---|
| 1 | Approve | "Approve <terms, grade, rate>?" / "The case moves to Approved. The terms are those of the recommendation." (plus the no-rate note) / Confirm approval | "Approve this case?" / "Counter-offer ... for Joel Reyes. The loan officer prepares the offer next." / Confirm approval | pinned: title `review.scenarios.test.tsx:618,623`, `grade-badge.scenarios.test.tsx:93`, `review-panels.test.tsx:338`; text adopted: "The loan officer prepares the offer next." replaces the old sentence (the counter-offer terms stay in the title, kept: pinned) |
| 2 | Decline | "Decline <terms, grade>?" (or "Decline this case?") / reason text and "Note: ..." / Confirm decline | "Decline this case?" / "The case closes and the applicant is not offered a loan. Your reason and note are kept in the case history." / Confirm decline | pinned: title `review.scenarios.test.tsx:671`, `review-panels.test.tsx:379`; "Note: " `review.scenarios.test.tsx:231,522`; artboard sentence adopted as a new last paragraph; title and "Note: " kept: pinned |
| 3 | Return | "Return this case to the loan officer?" / "Note: ..." / Confirm return | same title / "The loan officer gets the case back with your note and can send a new recommendation." / Confirm return | title unpinned by a dialog-name assertion (label pinned `approver-refusing.test.tsx:104`); title kept (already the artboard's); text adopted: the artboard sentence is added after "Note: ..." (kept: pinned) |
| 4 | Send recommendation | "Send this recommendation?" / chosen terms, override note, reason, "Note: ...", "The case moves to Recommended and an approver decides it." / Confirm recommendation | same title / "Counter-offer ... goes to an approver. You can't change it after sending." / Confirm recommendation | pinned: title `review.scenarios.test.tsx:346`; terms line `:347`; closing sentence adopted: "It goes to an approver. You can’t change it after sending."; title and terms line kept: pinned |
| 5 | Record acceptance | "Record acceptance and e-signature?" / acceptance text, "Recording that <name> accepted this offer.", "The case moves to Offer accepted." / Confirm acceptance | same title / "This records that Maria Santos accepted the offer. The e-signature is simulated; nothing real is signed." / Confirm acceptance | pinned: title `offer.scenarios.test.tsx:158`; "Recording that ..." `:346`; closing sentence adopted: "The e-signature is simulated; nothing real is signed."; title and "Recording that ..." kept: pinned |
| 6 | Submit booking | "Submit booking for check?" / `submitConfirmationText` ("Submit booking for Maria Santos: ... A loan operations supervisor must check it.") / Confirm submit | same title / "A loan operations supervisor other than you checks it. Nothing is booked yet." / Confirm submit | text kept: pinned by `booking.scenarios.test.tsx:78`, `loan-booking/spec.md:507`, `browser-journeys/spec.md:265`; title already the artboard's, unchanged |
| 7 | Book and disburse | "Book and disburse this loan?" / `checkConfirmationText` ("Book and disburse? Core banking (simulated) opens the loan account ... Prepared by <maker>.") / Confirm and book | same title / "Opens the loan account and pays ... Both are simulated: nothing real is booked or paid." / Confirm and book | pinned: title `booking.scenarios.test.tsx:574,577`; text `booking.scenarios.test.tsx:80`, `loan-booking/spec.md:547`, `browser-journeys/spec.md:279` |
| 8 | Retry booking | "Retry booking?" / `RETRY_BOOKING_CONFIRMATION` ("... retried with the same key as the check. Core banking (simulated) cannot create a second account for this application.") / Confirm retry | same title / "The booking is retried with the same key, so core banking (simulated) cannot create a second account." / Confirm retry | text kept: pinned by fragments "same key" `booking.scenarios.test.tsx:835`, "cannot create a second account" `:843,848`; title already the artboard's, unchanged |
| 9 | Retry disbursement | "Retry disbursement?" / `RETRY_DISBURSEMENT_CONFIRMATION` ("... so it cannot pay twice.") plus the net-paid line / Confirm retry | same title / "The payout is retried with the same key, so it cannot be paid twice." / Confirm retry | pinned: "cannot pay twice" `openspec/specs/loan-disbursement/spec.md:119,165`, `disbursement.scenarios.test.tsx:418,475` (status sentences); the dialog sentence itself is unpinned, but it deliberately matches the spec's "cannot pay twice", so keep it (known difference) |
| 10 | Re-check | "Re-check the credit bureau?" or "Re-check KYC/AML?" / "This asks the simulated ... service again for <name>." and two more sentences / Confirm re-check | "Re-check credit bureau?" / "Asks the simulated credit bureau again. The case status stays the same; the answer is added as a new record." / Confirm re-check | label pinned `recheck.scenarios.test.tsx:57,112`; verified against `recheck.scenarios.test.tsx`: title adopted ("Re-check credit bureau?"; KYC/AML already matched); second sentence adopted ("The case status stays the same; the answer is added as a new record."); first sentence kept: pinned by `recheck.scenarios.test.tsx:128-135` (names the service and the applicant); third sentence (service still down) kept, the artboard has no equivalent |

Task 2.6 outcome: adopted rows 1 to 5 and 10 as marked, tested in `confirmation-wording.scenarios.test.tsx`; kept rows 6 to 9 (pinned or already matching). Rows marked "text unpinned" or "title unpinned" are the only candidates for task 2.6. Known differences (pinned, kept): row 9 sentence, rows 1, 2 and 4 titles and terms lines, row 6 and 7 text.

### D10. Task order and the cut line
The product owner wants the Overview and Next step first, then the other tabs, with a hard stop (merged with green e2e by Tue 1 Dec 08:00). Tabs are the frame of the Overview, so group 1 first builds the tab frame with all four tabs holding their existing content unchanged. The page is then complete and mergeable at every group boundary. Groups 2 to 5 restyle one tab each, Overview first. If time runs short, stop after the last finished group: the remaining tabs keep their existing content, correctly placed. Drop order from the end: History restyle, Decision record restyle, Decision restyle, then the Overview's information panel restyle. Never dropped: group 1 (tabs and the single-page behaviours moved to the right tab), the Next step wrapper and the e2e update.

### D11. Known differences from the design
Where a test or spec pins today's behaviour the code follows it, and the difference is listed here. Reported by the agents that built each tab.

| Area | Artboard | What the code does | Why |
|---|---|---|---|
| Tab bar at 360 px | one scrolling row | wraps to a second row | `case.scenarios.test.tsx` forbids `overflow-x-auto` anywhere on the page |
| Case header | H1 is the applicant name | H1 stays the reference ("APP-…"); the name is an "Applicant" fact | e2e and Vitest read the `APP-` H1 |
| Status notice | below the tabs | above the outcome banner | `CaseNotices` wraps the banner and the grid |
| Records agree, Disbursement | in the rail or main column as 4.20 shows | in the information column; the rail holds only actions and the waiting or closed card | their content must not change |
| Outcome banner | score and grade boxes, "Simulated" chip | unchanged banner | the banner texts and region are pinned |
| Consents, schedule | "Recorded" pills; "Show all N instalments" button | not added | the schedule must show every line with no control (spec "The loan account schedule sits in a scrollable area") |
| Decision tab | Rule results, Score breakdown, Versions used and each service as separate cards; "Reason 1 · referral trigger" boxes | sections inside the one "Decision summary" card; no reason labels | pinned headings and structure; the labels need new copy |
| Decision tab, reason codes | 12.5px mono | `text-sm` | `components.tones.test.tsx` |
| Decision record tab | separate "Versions used" card, "Record id" fact, "Matches" pill and "Run at" line | versions only inside the replay result; none of the others | `case-navigation` and `case-tabs` pin "Versions used" to the Decision tab; the record id and run time are not in the data |
| History tab | pills that never wrap | a local wrapping pill; the rail is an absolutely positioned dot and line | tests forbid `whitespace-nowrap` and fixed widths in the timeline |
| Waiting cards | texts for three statuses | texts for five more statuses written by the implementer ("Waiting for a recommendation", "an offer", "the booking check", "a retry", "payout") | the spec asks only for a card that says what the case waits for |
| Blocked cards | none | when a booking or payout was rejected and a retry will not help, an "Needs escalation" card ("A retry will not help. The cause is under Booking failed; escalate this case.") instead of "Waiting for a retry" | the panel's own sentence is pinned by tests and cannot be repeated on the same page |
| Offer and Disbursement panel placement | in the rail on the artboards | the loan officer's offer panel and loan operations' disbursement panel stay in the rail across the status change their own action causes (so focus is kept); the "Next step" eyebrow shows only when the viewer has an action | design D8 (focus after an action) |
| "No offer can be prepared" card | none | for an approved case with no terms to offer, the loan officer sees a "Needs attention" card ("No offer can be prepared: this case has no terms to offer."); other roles see "Waiting for an offer" | inferred for the loan officer only because the API does not return `hasTermsToOffer` |
| Waiting card actor for a retry | "Loan operations supervisor" | "Loan operations" | the API lets loan operations retry (not only the supervisor) |
| Next step eyebrow | role of the viewer | the viewer's role label for action panels (from the one shared home read); the acting role for waiting cards | the case page did not know the viewer's role |

## Test trace
Every assertion that changes is listed here with the delta that changes it. Task 1.2 completes the table with file and line before any test is edited.

| Assertion family | What changes | Delta |
|---|---|---|
| `case-navigation.scenarios.test.tsx` (old `describe` "Section links at every stage", lines 65 to 104, the Loan account link line 112, "lists no Review, Offer, Booking or Loan account link" 124, "The Offer link follows the offer panel" 288) and `case-readability.scenarios.test.tsx` ("Case section links", lines 29 to 66: link list, anchors, names, "Only present sections are linked", "Shorter page") | the link assertions are removed; the heading and id assertions of those tests stay | console-ux REMOVED "The case page is navigable" |
| `back-links.scenarios.test.tsx:70` (44 px section links) | becomes the same check on the four tabs | console-ux REMOVED "The case page is navigable"; case-page-layout "Tab bar at phone width" |
| `case-navigation.scenarios.test.tsx` rule order and "all 12 rules" (lines 126 to 177), "Headings the journeys use" (181), schedule area (194 to 250), no control (181) | kept; rule order renders the Decision tab, the schedule renders the Overview, headings are read per tab, the no-control check runs on all four tabs | case-page-layout "The Decision tab holds the decision summary", "The loan account schedule sits in a scrollable area", "Headings on their tabs" |
| `page.test.tsx:140 to 330` ("Decision record" region, "Run replay check" href, replay result, "History", Decision summary, record "Age at decision"), `case.scenarios.test.tsx` (History 96 to 253, Decision summary 88 to 590, Decision record 365 to 464, Replay result 588 to 722) | rendered with the tab each reads (`searchParams.tab`); the replay link is `?tab=record&replay=1` (`page.test.tsx` record test and failure link, `case.scenarios.test.tsx` "offers Run replay check"); the `?replay=1` replay tests are unchanged and now exercise the older address | case-page-layout "Decision record tab", "History tab", "Replay from the record tab", "The older replay address" |
| `case.scenarios.test.tsx`, `case-formats.scenarios.test.tsx`, `status-grade`, `grade-badge`, `decision-header`, `recheck-decision`, `booking` (history entry), `offer` (history entry): region names and headings | kept; each test renders the tab that holds what it reads, and a test that reads the banner (Overview) and the summary (Decision) renders both; the "exactly one grade badge on the page" checks count on the Decision tab and check the Overview panels separately; format checks run over all four tabs | case-page-layout "Headings on their tabs", "Decision tab content" |
| Panel suites (`approver-*`, `offer`, `booking`, `disbursement`, `recheck*`, `notices`, `confirmations`, `focus`, `main-actions`) | unchanged; they render the Overview, which is the default tab | case-page-layout "The Next step panel shows only what the role may do", "Every confirmation keeps its wording" |
| decision-recheck "Re-check results read plainly" ("on the case page"): `recheck-decision.scenarios.test.tsx` | the Decision summary reads the Decision tab; the banner label reads the Overview; no text changes | decision-recheck (MODIFIED, added at task 1.2 if the existing scenario text conflicts) |
| `review-panels.test.tsx:590,634` ("see Service results below") and the re-check summary sentence ("Its result is under Service results below", no test asserts it today) | reworded to name the Decision tab | case-page-layout "Cross-references name the tab they point to" |
| `apps/e2e/helpers/decision-record.ts:56` (the `Run replay check` link) and the AIM-32 evidence entry (`docs/ai-evidence/log.md`) | the helper follows `?tab=record&replay=1`; the older `?replay=1` still works | case-page-layout "The older replay address" |
| e2e and Vitest reads of `Decision outcome`, `Request and income`, `Consents`, `Decision summary`, `Decision record`, `History`: `apps/e2e/helpers/case-page.ts:37,109,114`, `loan-records.ts:192,236`, `booking-failure.ts:160`, `decision-record.ts:35,60`, `journeys/unhappy-paths.spec.ts:94,98`, `capture.spec.ts:34`, `duplicates.spec.ts:46`, `unauthorized.spec.ts:80,99`, `scored-case.spec.ts:107`, `selfcheck/key-steps.selfcheck.ts:32` | each heading is read on its own tab (Overview reads need no change: it is the default tab) | case-page-layout "Headings the journeys use stay, each on its tab" |
| `automated-decision`, `credit-approval`, `application-lifecycle`, `browser-journeys` scenarios that say "opens its case page" and then read a section | name the tab they read; text otherwise unchanged | the four MODIFIED deltas in this change |
| e2e `case-page.ts`, `loan-records.ts`, `decision-record.ts`, `main-area.ts`, `scored-case.spec.ts:346` (section list on phone), `referred-case.spec.ts` | the helper opens the tab it reads before asserting; the section-list check becomes the tab-bar check | browser-journeys "The case page tabs work in the browser" |
| `case-detail-notices-props.test.tsx`, `case-notices.test.tsx`, `list-notice*.test.tsx`, `landing*` and other `CaseDetailView` importers | unaffected: they render the default tab (Overview), where the notices and panels live | none |

No test is skipped, deleted or loosened. Where an assertion is only moved (the same text on another tab), it moves with its Scenario.

### D12. Assumptions from the manual test
- No pagination on the case list for the MVP (manual-test question Q-1): the list shows every case the role may see; the demo holds a few dozen. Recorded as an assumption and a limitation, not a requirement.
- Replay focus (finding F-3): the page already reloads on the replay link, so the browser jumps to the result by its own scroll; the change makes that deliberate, and moves focus to the result for keyboard and screen-reader users.

## Risks / Trade-offs

- [The case page is the money and approval screen] → The panels, forms, server actions and refusals are not edited, only wrapped and re-homed. The security-reviewer checks that the tab parameter and the waiting and closed cards cannot show an action the API refuses, that no tab shows data the role could not see before, and that maker-checker refusal copy is intact. The reviewer and design-reviewer run too.
- [Many tests pin the one-page shape] → The trace table above, filled in by task 1.2 before edits; the qa-tester writes new tests from the Scenarios only.
- [A notice leaking across tabs through preserved client state] → Overview-only `CaseNotices` (D6), with a test that switches tab and back.
- [The progress row misreads a case that was referred and then approved] → D5 derives the path from history, with scenarios for the auto-approved and the referred paths.
- [e2e F1 and F2 are long and share one case] → Only the helpers change (open the tab before reading). The journeys' steps and assertions stay.
- [Time] → D10: every group boundary is a mergeable state.
- [AIM-32 not yet archived when this is built] → This change is written against main with AIM-32 applied (the `loan-applications` delta keeps AIM-32's wording of "Landing page leads to the cases"). Re-validate with `openspec validate --strict` after AIM-32 is archived and before any code.

## Migration Plan

No data or API migration. One PR with AIM-32, on the same branch, with AIM-33 in its own commits so they can be reverted or dropped on their own. Rollback is reverting those commits; old case addresses still work because `/cases/<id>` opens the Overview. Reset the e2e stack before the journeys, as today.

## Open Questions

- The "Closed" and waiting cards add short texts that no existing spec asserts. They are specified in case-page-layout; the product owner may drop them without affecting any behaviour.
