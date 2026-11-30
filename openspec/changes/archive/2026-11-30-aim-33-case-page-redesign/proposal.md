# Proposal: Case page redesign (slice 2 of 2)

## Why

AIM-32 gave the consoles a shell and redrew every screen except the case page. The case page is still one long page: a header, the role's action panel somewhere in the middle, the request, consents, a long decision summary, the decision record and the history, under a row of section links. The redesign (page 4 of the design, 25 artboards) gives it four tabs, a "Next step" panel for the signed-in role and a progress row, so a person sees where a case stands and what to do without scrolling. This is slice 2 of the redesign. The product owner decided on 2026-11-30 to build the whole case page.

Ticket: AIM-33 (already in BACKLOG.md; this change does not edit it). Depends on AIM-32 being merged. Hard stop: merged with a green e2e run by Tue 1 Dec 08:00; the video is recorded right after on the frozen tag.

## What Changes

- **Four tabs.** Overview, Decision, Decision record and History, as a tab bar under the case header. Each tab is a plain link to `/cases/<id>?tab=<name>` and is rendered on the server, so no tab needs script. `/cases/<id>` opens Overview.
- **Overview.** The case header, a progress row (Decision, Review when the case was referred, Offer, Booking, Payout), the outcome banner, and two areas: the "Next step" panel for the signed-in role and the information panels (request and income, consents, offer, loan account, records agree).
- **Next step.** The role's existing action panel (recommendation, approver decision, offer and acceptance, booking, booking check, booking failure and retry, disbursement, re-check) moves into a panel headed "Next step · <role>". When the role has nothing to do on an open case it shows a waiting card; on a closed case it shows a "Closed" card. No action, notice, confirmation, refusal or string changes.
- **Decision tab.** The decision summary: reasons, rule results, score breakdown, recommended terms, versions used, service results and earlier records.
- **Decision record tab.** The stored record and the replay check. The replay link becomes `?tab=record&replay=1`.
- **History tab.** The case history timeline.
- **Replaces the section links.** The row of section links ("Decision, Review, Offer, Booking, Loan account, History") is replaced by the tab bar. **BREAKING** for the `console-ux` requirement "The case page is navigable", for the e2e helpers that read sections by their position on one page, and for tests that assert the section links.
- **Confirmations.** Every confirmation keeps its title, text and confirm label. Where an existing scenario or test pins today's wording it stays; where none does, the artboard's wording is adopted. Two sentences that point across tabs name the tab ("see Service results on the Decision tab"), by delta. Every difference is listed in design.md.

Not changed: any API, database, business rule, role permission, maker-checker check, money rule or status. The server still decides who may act; the UI only reflects it.

## Capabilities

### New Capabilities
- `case-page-layout`: how the case page is laid out: the tabs and their addresses, what each tab holds, the progress row, the "Next step" panel with its waiting and closed cards, and where notices appear.

### Modified Capabilities
- `console-ux`: "The case page is navigable" is removed and replaced. Its rule-order and schedule-area behaviour carries over unchanged into `case-page-layout`.
- `loan-applications`: "The case page shows the whole case clearly" (the content is now spread over the four tabs).
- `browser-journeys`: adds the case page tab journey, and reads each F1 and F2 record on its tab ("The records of F1 and F2 are shown at the end of each journey", "The decision record shows simulated results and replays in the browser").
- `application-lifecycle`: "Staff can read a case's history on the case page" (the History tab).
- `credit-approval`: "The case page gives the approver what they need to decide" (the Next step panel, with a link to the decision summary on the Decision tab).
- `automated-decision`: "The case page explains the decision" (banner on the Overview; rules, breakdown and versions on the Decision tab; replay on the Decision record tab).

## Impact

- Code: `apps/backoffice/app/(console)/cases/[id]/` (page, case-detail view, section nav replaced by a tab bar, panels re-homed, a new progress row), `packages/ui/src` (a shared `CasePanel`, tabs bar, progress row, restyles of the outcome banner, fact list, reason and rule lists, score breakdown, schedule table, history timeline, offer and booking figures), and `apps/e2e` (helpers open the tab they read).
- Tests: the case-page Vitest suites (navigation, readability, page, notices, replay and the panel suites) and the F1 and F2 journeys. Each changed assertion is traced to a delta in design.md. No test is skipped, deleted or loosened.
- No new dependency, API change, migration or environment variable.
- Architecture: implements the case page rows of `docs/architecture/09-delivery-view.md` (§13) and supersedes the single-page "Case view" description in `docs/architecture/05-lifecycle-and-decisioning.md` (§6, "Case view": section links, rule results, decision record with replay, history on one page). The solutions-architect updates both at archive. It closes no G-n.
- Review: the reviewer, security-reviewer (money, approval and maker-checker screens), and design-reviewer agents all run before merge.
