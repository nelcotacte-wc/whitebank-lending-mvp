# Tasks: aim-28-29-ui-ux-hardening

Owner tags follow AGENTS.md. Run one group at a time.

After each group:
- `pnpm lint`, `pnpm typecheck` and `pnpm test` (Vitest) are green;
- the qa-tester writes the group's Scenario tests from the spec deltas only.

Frozen throughout (design.md, Context): the e2e strings, headings, regions, link names and URL patterns, and no new `role="alert"`. The minimum if time runs out is groups 1, 2 and 3.

## 1. Tokens and fonts (AIM-28, plan group 1) [frontend-dev; downloads by implementer]

- [x] 1.1 Rewrite the `@theme` values in `packages/ui/src/styles.css` per design D1 and D2:
  - ink primary, slate page, white cards;
  - accent, accent-text, success, warning and info, each with soft pairs;
  - destructive `#B23138`;
  - a gold 700 ring;
  - 6, 10 and 14 px radii and `--shadow-card`;
  - `--font-sans`, `--font-display` and `--font-mono`, each with a system fallback.
  
  Verify: both consoles build (`pnpm --filter @whitebank-lending-mvp/backoffice build`, the same for admin), and the existing Vitest suites pass unchanged.
- [x] 1.2 Add the contrast test (D3) in `packages/ui`. It parses the `@theme` tokens and asserts at least 4.5:1 for every listed text pair and at least 3:1 for the ring on white and on the page. Covers the `console-ux` Scenarios "Token text pairs pass", "Gold text uses the darker gold", "The main action reads on gold" and "Focus on white and on the slate page". Verify: the test passes, and fails if `--color-ring` is set back to `#D88728`.
- [x] 1.3 Before any download, write the dated decision "Self-hosted prototype fonts (2026-11-29)" in `docs/product/decisions.md`. It names the six approved files (D4 table), the source, the licence and the product owner's approval. Verify: the entry is present and names exactly the six files.
- [x] 1.4 [implementer] Resolve the `google/fonts` `main` commit SHA. Download exactly the six files in the D4 table from `raw.githubusercontent.com/google/fonts/<sha>/ofl/` into `packages/ui/src/fonts/{bricolagegrotesque,manrope,jetbrainsmono}/`, unmodified. Verify: exactly six files, with font sizes close to 408, 165 and 187 KB; stop and ask if one is far off. `shasum -a 256` values are recorded. Nothing else is downloaded.
- [x] 1.5 Write `packages/ui/src/fonts/README.md`: source URL and SHA, each file's size and sha256, SIL OFL 1.1 with no Reserved Font Name, and each copyright line taken from its `OFL.txt`. Verify: `shasum -a 256 -c`, run against the recorded values, passes.
- [x] 1.6 Add `app/fonts.ts` (`next/font/local`, CSS variables) to `apps/backoffice` and `apps/admin`, and set the variables on `<html>` in each `layout.tsx` (D4). Verify:
  - both apps build;
  - the built CSS references only local font files;
  - `grep -r "fonts.googleapis\|fonts.gstatic"` over both apps' build output finds nothing.
  
  If the bundler refuses the path, stop and ask about the peer dependency (D4).
- [x] 1.7 Add a "Third-party assets" entry to the README (the three fonts, under OFL 1.1, at `packages/ui/src/fonts/`). Verify: it and the 1.3 decision entry don't use the authors' names to promote anything.

## 2. Primitives (AIM-28, plan group 2) [frontend-dev]

- [x] 2.1 `Button` (D5): variants `default`, `primary`, `accent`, `destructive` and `ghost`, plus a size `sm`. `min-h-touch` and the ring stay, and `secondary` and `outline` are removed. Move every call site of the removed variants to `default`. Verify: typecheck finds no `secondary` or `outline` Button variant, and unit tests pass.
- [x] 2.2 `Alert` tones `success`, `warning`, `danger` and `info`, with `destructive` kept as an alias of `danger`. Roles are unchanged: `danger` uses `alert`, and the others use `status`. Verify: a unit test checks each tone's role.
- [x] 2.3 `Card` gets `rounded-lg` and `shadow-card`. `FIELD_CLASS` gets the md radius and the new ring. Verify: existing primitive tests pass.
- [x] 2.4 Apply `accent` to the main action of each screen listed in D5. Verify: a unit test checks that each named button renders with the accent class, and that e2e labels are unchanged.

## 3. UX hardening 4a (AIM-29: items 1 to 4, W2, W3) [frontend-dev, then qa-tester]

- [x] 3.1 Interfaces first:
  - the case action-state type gains `{ status: 'done', action }`;
  - write `noticeFor(kind, detail)` in `cases/[id]/notice-text.ts` and `personDecisionLine(detail)`, both pure functions (D6, D8).
  
  Verify: unit tests cover every `console-ux` notice scenario's sentence and every `credit-approval` "case header shows the decision a person made" scenario.
- [x] 3.2 Notices (D6):
  - add a `CaseNotices` region (`role="status"`, present from the first paint) above the panels;
  - wire every case action to report its kind;
  - make "Return to loan officer" redirect to `/cases?notice=returned`, with an allow-listed notice on the case list.
  
  Verify, with Vitest: the notice survives a re-render with a new `detail`, an unknown `notice` value shows nothing, a refusal shows no notice, and the `role="alert"` count is unchanged.
- [x] 3.3 Destructive styling and confirmation order: Decline and "Return to loan officer" use `destructive`, and so does the confirm button of each refusing confirmation. In `confirm-dialog.tsx`, Cancel is first on screen at every width (remove the reversed column order), and focus stays on Cancel. Verify: Scenarios "Approver's refusing actions", "Cancel first at phone width" and "Cancel first at desktop width".
- [x] 3.4 Announced form errors in `application-form.tsx` and `sign-in-form.tsx` (D11): `aria-invalid`, `aria-describedby`, and one `role="status"` region saying "<n> fields need attention.". No field message gets `role="alert"`. Verify: Scenarios "Application form sent with missing fields" and "Sign-in sent empty".
- [x] 3.5 Visible focus: every link class, including `LINK_CLASS` in `application-form.tsx` and the landing links, uses the ring from D2. Verify: Scenario "Keyboard focus on a text link", plus a check that no interactive element sets `outline-none` without a `focus-visible:ring`.
- [x] 3.6 W2 and the banner label (D7): `OutcomeBanner` lists the reasons for REFERRED and AUTO_DECLINED, drops "See the reasons below", and shows "Automated decision" outside the h2. The decision summary's Reasons list is unchanged. Verify: the `automated-decision` Scenarios "Referred case shows its reasons with the outcome", "Declined case shows its reason with the outcome", "Approved case has no reasons list in the banner" and "Finished F2 case".
- [x] 3.7 W3: render `personDecisionLine` as a header fact under the status (D8). Verify: the `credit-approval` Scenarios "Recommended case", "Approved counter-offer, carried to disbursement", "Approved on the recommended terms", "Approver declined" and "Automated outcomes show no person's decision".
- [x] 3.8 [qa-tester] Write the group's Scenario tests from the `console-ux` (notices, destructive confirmations, form errors, focus), `automated-decision` and `credit-approval` deltas. Verify: they pass, and no existing test was weakened.
- [x] 3.9 Integration: ask the human before starting the e2e stack. Then run `pnpm --filter @whitebank-lending-mvp/e2e e2e` at desktop and phone width. Verify: every journey passes unchanged.

## 4. Components (AIM-28, plan group 3) [frontend-dev, then qa-tester]

- [x] 4.1 `StatusPill`: a dot and a label in the ok, warn, bad and neutral tones for every status (`console-ux` "Status pills…"), never in button colours, with no wrap. Verify: Scenarios "Approved reads as a state, not a button", "Each status has its tone" and "A pill stays on one line".
- [x] 4.2 `OutcomeBanner`, `RuleResultList`, `ReasonList` and `ScoreBreakdown` in the new tones: ✓, ✕ and ! rule rows, reason chips, and reason codes at text-sm. Verify: their existing unit tests pass, and the e2e strings are unchanged.
- [x] 4.3 Grade badge A to E with the accessible name "Grade <letter>", only where a grade is its own labelled value. Grades inside sentences stay text. Verify: Scenarios "Grade badge in the decision summary" and "Grades inside sentences stay text".
- [x] 4.4 `Money` uses `tabular-nums`. Account numbers, request keys and timestamps use `font-mono`. Page titles use `font-display`. Verify: a unit test checks the classes on `Money` and on a loan account number.
- [x] 4.5 Tables (case list, booking exceptions, schedule): uppercase headers of at least 11 px, row hover, one empty-state presentation that keeps each empty state's existing text and `role="status"` (the e2e harness `fresh-stack.ts:48` relies on them), and case references kept whole (`whitespace-nowrap`). Verify: Scenarios "Case reference stays whole" (at 900 px and 1280 px) and "Same empty state in both lists", plus a manual check at 768 to 900 px for overflow.
- [x] 4.6 [qa-tester] Write the Scenario tests for 4.1 to 4.5. Verify: they pass.

## 5. UX hardening 4b (AIM-29: W4 first, then items 5 to 7 and W5 to W14) [frontend-dev, then qa-tester]

- [ ] 5.1 Before W4, read the merged AIM-10 part 2 journeys (when merged) for anything that assumes the schedule is not in a scroll area, or asserts `/cases$` after a return. Verify: a note in this file lists what was found. If anything conflicts, stop and raise it, and don't edit lane D's tests.
  - Note, 2026-11-29: AIM-10 part 2 is not yet on `origin/main`, so there is nothing to check yet. AIM-9, merged in PR #15, changed no file under `apps/e2e`. The W4 design hides no row, so row counts can't break. Recheck when lane D merges.
- [x] 5.2 W4 (D9), with nothing hidden: section links for the sections present; rule rows ordered Fail, Warning, Pass, with all shown; the schedule in a keyboard-scrollable named region with a sticky header and every line present. Verify:
  - the Scenarios "Section links jump to their sections", "Only present sections are linked", "Failing rules first, all rules shown", "Schedule in a scrollable area" and "Shorter page" (a before and after page height at 1280 px from the web-e2e screenshots);
  - the existing tests that count 12 rules and 24 or 36 schedule lines (`case.scenarios.test.tsx`, `disbursement.scenarios.test.tsx`, `loan-account-panel.test.tsx`) pass unchanged.
- [x] 5.3 Item 5: replace the local `Select`, `Checkbox`, `Field` and `FieldMessage` in `application-form.tsx` and `review-fields.tsx` with the primitives, where the user can see the difference. Radio groups and fieldsets fill their card (W14). Verify: Scenarios "Same invalid select on two forms" and "Fieldsets fill their card".
- [x] 5.4 Item 6 and W6 (D10): day-first `formatInstant`, the decision date through `formatCalendarDate`, money keys in service results through `formatPesos`, and `formatAge` and `formatScore` for the header age and the summary score. Update the unit tests that pin the old format to the spec's format, in this task. Verify: Scenarios "One date style on a case", "Age and score read the same as the decision" and "Money in service results".
- [x] 5.5 Item 6: the replay result shows reasons in staff wording (D7). Verify: the `automated-decision` Scenarios "Matching replay" and "Replayed code that was not stored".
- [x] 5.6 Item 7 and W12: the landing view shows "Not in this release" and no ticket key, hides the planned section when it is empty, and states the simulated services in the present tense. Update the unit tests that pin "Not built yet". Verify: the `role-access` Scenarios "Not-yet-built features are labelled", "Nothing planned" and "Simulated services are stated".
- [x] 5.7 W5 (D13): staff `NotAllowedView` offers "Back to cases", and a case 404 shows "Case not found" with "Back to cases". Update `page.test.tsx`, which pins "Back to sign-in" and "Try again", to the spec. Verify: Scenarios "Refused case has a way back" and "Unknown case".
- [x] 5.8 W7 (D11): per-field "Choose a reason." and "Enter a note.", with the override explanation shown once. Verify: the `referral-recommendation` Scenarios "Counter-offer with no reason and no note" and "Only the note is missing".
- [x] 5.9 W8 (D12): the wrong-console address is a link, http and https only, with the text identical, in both consoles. Verify: the `staff-sign-in` Scenarios "Tenant administrator at the staff console", "Loan officer at the admin console" and "A non-web address is not linked". The e2e `hasText "This account uses the"` filters still match.
- [x] 5.10 W9 (D12): both consoles' sign-in actions read `Retry-After` (whole seconds, capped at 3600) and show "Try again in <n> seconds.". Verify: Scenarios "Wait time given" and "No usable wait time". Nothing is logged.
- [x] 5.11 W10 (D8): on an authority refusal only (`covers` false, `reason` present and not a `NOT_APPROVABLE_TEXT` value), show the existing reason unchanged, followed by the separate next-step sentence. Verify: the `credit-approval` Scenarios "Amount above authority", "Grade outside authority", "Recommended decline shows no next-step sentence", "Case that can't be approved shows no next-step sentence" and "Authority covers the case". The existing "Approver outside authority" test passes unchanged.
- [x] 5.12 W11 and W13: the pill stays on one line; the "Prototype" badge and the back link get space between them; case reference links and "Back to …" links get `min-h-touch` at 360 px. Both consoles' loading views match. Verify: Scenarios "Badge and back link do not touch", "Tap targets at phone width" and "Same loading view in both consoles".
- [x] 5.13 [qa-tester] Write the Scenario tests for 5.2 to 5.12 from the deltas. Verify: they pass.
- [x] 5.14 Integration: ask the human before starting the e2e stack. Then run the full e2e suite at desktop and phone width. Verify: every journey passes unchanged.

## 6. Shell (AIM-28, plan group 5) [frontend-dev] GATED

Start only after AIM-10 part 2 is merged to main and the human has merged main into this branch, by about Sun 20:00. Otherwise do 6.4 only.

- [ ] 6.1 Resolve the merge conflicts from the human's merge of main, and show the human the diff. Verify: lint, typecheck and unit tests are green after the merge.
- [ ] 6.2 Add a `(console)/layout.tsx` per app (D14): a 248 px ink sidebar with a gold active indicator and role-filtered links that replace the header links, and a drawer below 860 px with a menu button and Escape handling. There is no search, bell, counts or simulation control. The sidebar leaves out links the page already shows, such as the landing page's "Available now" list (D14). Verify: the `console-ux` Scenarios "Loan officer's sidebar on a case page", "Landing page keeps its own list", "Approver's sidebar", "Drawer at phone width" and "No fake features"; and `sign-in.spec.ts:26` and `unauthorized.spec.ts:32` and `:36` pass unchanged.
- [ ] 6.3 Integration: ask the human before starting the e2e stack. Then run the full e2e suite at desktop and phone width. Verify: every journey passes, and each link name occurs once per page.
- [ ] 6.4 If the gate isn't met: remove the requirement "The console shell lists only the pages a role can use" from `specs/console-ux/spec.md`. Then list the sidebar as a deferral in BACKLOG.md (product-analyst) and in the AIM-21 design notes. Verify: `pnpm exec openspec validate aim-28-29-ui-ux-hardening --strict` passes.

## 7. Verification across groups

- [x] 7.1 [web-e2e] Take before screenshots (main) and after screenshots (this branch) at 360 px and 1280 px of F1, F2, a decline and the unhappy paths. Verify: the screenshot sets are saved and listed in the AI log entry, with no horizontal overflow at 360 px.
- [x] 7.2 /spec-review against this change. Verify: every Scenario maps to a passing test, or to a manual check recorded in the AI log.
- [ ] 7.3 Manual test of parts 1, 2, 4, 5 and 8 of `docs/product/manual-test-script.md`. That file isn't in the worktree, on `origin/main`, or in the challenge materials (2026-11-29). Ask the human for its location. Verify: the results are recorded in `docs/ai-evidence/log.md`.
- [x] 7.4 The reviewer and design-reviewer in fresh context, plus the security-reviewer for 5.9 and 5.10 (sign-in and error output). Verify: findings are resolved or accepted, and runs are repeated until clean.

## Workflow follow-up

- Write the AIM-28 and AIM-29 entry in `docs/ai-evidence/log.md`: the task, what Claude produced, how it was verified, and what was corrected, including the D2 focus-ring conflict in the plan.
- The human checks ownership and commits, one commit per layer.
- /opsx:archive, then check what it changed in `openspec/specs/`. The new `console-ux` spec gets the Purpose from this delta.
- The solutions-architect updates §13 (the delivery view), §7 (the case view), §11 (LND-NFR-013) and G-41 in `docs/architecture/`.
- The product-analyst marks AIM-28 and AIM-29 done in BACKLOG.md, with the "Change:" lines pointing at the archive folder.
