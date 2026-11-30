# Tasks

Ticket AIM-33, slice 2 of 2. Built on the same branch as AIM-32 (`feat/AIM-32-console-shell-redesign`), as its own change and in its own commits, so it can be pulled out; one PR for both, "[AIM-32][AIM-33] Add the console shell and redesign every screen". Delegate one group at a time to the agent in its tag, then run the qa-tester on the group's Scenarios. Artboard ids (4.01 to 4.25, 6.10 to 6.12) refer to the offline redesign page 4 and page 6 (read-only, never committed). Every action, confirmation, notice, refusal and asserted string stays unless a delta in this change says otherwise. Existing tests are updated only where design.md "Test trace" names the delta; any other assertion that would have to change is a stop: raise it to the main session, which fixes the code or revises the delta, never the test. No test is skipped, deleted or loosened.

## Gate

The proposal-verifier returned APPROVE (2026-11-30). Code starts now, after AIM-32's own open items. Archive order: AIM-32, then AIM-33 (its deltas are written against main with AIM-32 applied). Hard stop: the one PR merged with a green e2e run (0 failed, 0 skipped, desktop and phone) by Tue 1 Dec 08:00; if that cannot be met, AIM-33 comes out and AIM-32 merges alone. Every group boundary below is a mergeable state (design D10); if time runs short, stop after the last finished group and drop the rest from the end (History restyle, Decision record restyle, Decision restyle, then the Overview information panels).

## 1. Tab frame, with every tab holding its existing content (frontend-dev)

- [x] 1.1 Write the confirmation wording table into design.md D9: for each of the ten dialogs (artboard 6.12) the current title, text and confirm label, the artboard's, and the existing scenario or test that pins the current text. Verify the table has ten rows, each marked "pinned" (with the scenario or test file and line) or "unpinned", and that no code changed. Known pinned: the retry-disbursement text "cannot pay twice" (`openspec/specs/loan-disbursement/spec.md` L165).
- [x] 1.2 Complete the "Test trace" table in design.md with file and line for every assertion in `apps/backoffice/app/(console)/cases/[id]/*.test.tsx` and `apps/e2e` (journeys and helpers) that reads the section links, a section's position on the page, the "Decision record" or "History" region, or the replay link, naming the delta for each. Verify with a grep for `Case sections`, `case-section`, `#decision`, `History`, `Decision record` and `replay` in those folders, and every hit appears in the table or is marked "unaffected" with a reason.
- [x] 1.3 Add `CaseTabs` to `packages/ui/src` (a `nav` named "Case sections" with four links and `aria-current="page"` on the open one, no `tab` roles, 44 px tall, fits at 360 px with no sideways page scroll). Verify with Vitest tests for case-page-layout "Default tab", "Unknown tab opens Overview", "Header and tabs on every tab" and "Tab bar at phone width" (component side).
- [x] 1.4 In `cases/[id]/page.tsx` and `case-detail-view.tsx`, read `searchParams.tab` (D1), render the header, `CaseTabs` and only the open tab, and move the existing sections unchanged: Overview = outcome banner, `CaseNotices` with the role's panels, then Request and income and Consents; Decision = the decision summary; Decision record = the record and replay; History = the history. Remove the old section links, and reword the two cross-tab sentences (review fields, record note) to name the Decision tab. Verify with Vitest tests for "A tab opens by its address", "Default tab" "Headings on their tabs", the two "Cross-references name the tab" Scenarios, and "Notices stay on the Overview" (including a tab switch and back), and with the case-page suites rendered per tab.
- [x] 1.5 Make "Run replay check" open `?tab=record&replay=1` and make the older `?replay=1` open the same tab and render the result on the Decision record tab only, including the failure alert's link (D7). Verify with Vitest tests for "Replay from the record tab" and "The older replay address" and the existing replay tests (`page.test.tsx`) rendered on that tab.
- [x] 1.6 Update the case-page Vitest suites named in the trace (task 1.2): render each with the tab it reads, remove only the assertions on the removed section links and "Only present sections are linked" and "Shorter page", with the delta named in the commit's review notes. Verify with `pnpm --filter @whitebank-lending-mvp/backoffice test`, lint and typecheck all green.
- [x] 1.7 Update the e2e helpers so a step opens the tab it reads (`case-page.ts`, `loan-records.ts`, `decision-record.ts`, `main-area.ts` and the F1 and F2 steps), replace the phone section-list check (`scored-case.spec.ts:346`) with the tab-bar check, move the replay helper to `?tab=record&replay=1`, and add the browser-journeys "The case page tabs work in the browser" journey, with one test each for "Each tab opens", "Tab by address" and "Tabs at phone width", at both widths. Verify by running the whole e2e suite on a freshly reset stack at 1280 px and 360 px with 0 failed and 0 skipped.

## 2. Overview and Next step (frontend-dev)

- [x] 2.1 Add `NextStep` (eyebrow "Next step · <role label>", card chrome) around the role's existing panels and `nextStepCard(role, status, shownPanels)` for the waiting and "Closed" cards (D4); the panels, forms, dialogs and refusals stay as they are. Verify with Vitest tests for each case-page-layout "The Next step panel shows only what the role may do" Scenario, and with the existing panel suites (`approver-*`, `offer`, `booking`, `disbursement`, `recheck*`, `notices`, `confirmations`, `focus`, `main-actions`) passing unchanged.
- [x] 2.2 Add `progressSteps(status, wentThroughReview)` and `ProgressRow` (D5), with each step's state in words and a mark. Verify with Vitest tests for the five "The progress row shows where the case is" Scenarios plus a referred-then-approved case.
- [x] 2.3 Build the Overview layout per artboards 4.01 to 4.20 and 4.21: a shared `CasePanel` in `packages/ui` (replacing the app-only `panel-card.tsx`, keeping ids, headings and focus), the Overview grid (Next step beside the information panels from 1024 px, directly after the outcome banner on a phone), and the restyled case header, outcome banner, fact list, request and income, consents, offer, loan account, records agree. Verify with Vitest tests for "Overview content for a referred case" and "Next step placement on a phone", the schedule scenario "Schedule in a scrollable area", and all earlier suites still green.
- [x] 2.4 Make `CasePageSkeleton` (AIM-32) match the new layout (artboard 6.10). Verify with the existing loading tests plus "Loading keeps the case page layout".
- [x] 2.5 Run the F1 and F2 journeys and the tab journey on a freshly reset stack at 1280 px and 360 px. Verify 0 failed and 0 skipped. This is the first mergeable boundary after the frame.

- [x] 2.6 Adopt the artboards' wording for every confirmation text that task 1.1 marked "unpinned"; leave the pinned ones and list them under Known differences in design.md. Verify with the existing confirmation suites unchanged and a Vitest test per changed text, naming its artboard.

## 3. Decision tab (frontend-dev)

- [x] 3.1 Restyle the Decision tab per artboards 4.22, 4.23 and 4.21: reasons with codes, rule results (Fail and Warning first, all rules shown), score breakdown, recommended terms, versions used, service results with the "Simulated" label, "Not evaluated" rows after an outage. Keep every heading the journeys use. Verify with Vitest tests for "Decision tab for a referred case" and "Failing rules first, all rules shown", and the existing `replay-reasons`, `status-grade`, `grade-badge` and `decision-header` suites unchanged.

## 4. Decision record tab (frontend-dev)

- [x] 4.1 Restyle the Decision record tab per artboard 4.24: the stored record (inputs, versions, rule set, outcome, "stored once, never changed"), the replay link and the replay result. Verify with the existing `replay-*` suites and `page.test.tsx` replay tests unchanged, and the "Replay from the record tab" Scenario.

- [x] 4.2 (manual-test finding F-3) After "Run replay check", scroll the replay result into view and move focus to its heading (a small client component that focuses the result on mount, with the heading `tabIndex -1`). Verify with a Vitest test for the Scenario "The replay result is in view and focused" (focus is on the result heading, the tab stays Decision record), and the existing replay tests unchanged.

## 5. History tab (frontend-dev)

- [x] 5.1 Restyle the History tab per artboard 4.25 using the timeline component: newest first, from and to status pills, who, role, when, reason. Verify with a Vitest test for "History for a disbursed case" and the existing history assertions unchanged.

## 6. Reviews and the final run

- [x] 6.1 Run the design-reviewer against artboards 4.01 to 4.25 at 360 px and 1280 px on the running consoles, fix findings in the groups they belong to, and list any remaining difference in design.md as known differences with the test that pins each. Verify with a clean design-reviewer report.
- [x] 6.2 Run the security-reviewer on the change (role-filtered panels, the `tab` and `replay` parameters, waiting and closed cards, maker-checker refusal copy, what data each tab renders for each role) and the reviewer (`/code-review`). Verify with both reports clean, or each finding fixed and re-checked.
- [x] 6.3 Final e2e run on a freshly reset stack at 1280 px and 360 px. Verify 0 failed and 0 skipped, and record the count in the AI evidence entry.

## Workflow follow-up

- Proposal verification (proposal-verifier agent) before any code. The product-analyst updates the AIM-33 entry in BACKLOG.md with this change's name; this change does not edit it.
- Re-validate this change with `openspec validate --strict` after AIM-32 is archived, before group 1 starts.
- The documenter agent updates the READMEs and `docs/product` notes in the same PR. The solutions-architect updates the delivery view (§13) and the "Case view" description in `05-lifecycle-and-decisioning.md` (§6). Write the AIM-33 entry in `docs/ai-evidence/log.md`.
- Archive the change on the branch and check what it changed in `openspec/specs/`. A human commits and opens the PR.
