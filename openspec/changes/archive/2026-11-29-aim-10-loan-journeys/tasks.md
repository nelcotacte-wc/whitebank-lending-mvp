# Tasks: AIM-10 (part 2) The loan journeys end to end in the browser

**Scenario references** use the spec folder and scenario name, for example browser-journeys › "F1 at phone width". Every Scenario in `specs/browser-journeys/spec.md` has a task below that writes and runs its test.

**Agents:**
- `[implementer]` does the e2e stack override, saved sessions and README tables (group 1). It writes no Scenario tests.
- `[web-e2e]` writes the helpers and every Scenario test from the spec's Scenarios only, runs them, and reports (groups 2 to 7, design D11).
- `[product-analyst]` edits only AIM-10's block in BACKLOG.md.
- `[human]` marks a gate that needs the product owner's go-ahead.

**Order:** A (group 2) and B (group 3) come first, and each must pass on its own before C, D and E start (design D2, Risks).

**Rules carried from part 1:**
- Journeys assert the wording the specs give (including the merged `aim-28-29-ui-ux-hardening` deltas), never the app's labels or classes.
- A difference is reported to the product owner, never loosened (design D7).
- Synthetic data only. No password in any report or evidence.
- Never skip, delete or weaken a test to go green. `test.skip` and `test.fixme` are not used. Serial groups skip later steps only through Playwright's own serial mode.

**Files this lane never edits:** app code (`apps/api`, `apps/backoffice`, `apps/admin`, `apps/web`, `packages/**`), `compose.yaml`, the root `README.md`, `docs/architecture/**` (the solutions-architect's), `.github/**`, hooks, `.claude/settings*` and the lockfile. Of BACKLOG.md, only AIM-10's block changes.

**Docker:** ask the product owner before every `docker compose up`, `down`, `stop` or `start`, each time. Only one stack runs at a time across lanes (ports 3000 to 3002 and 5433), and `down -v` is never used on another lane's project. `docker compose … config` and `ps` only read and need no go-ahead, but print only the keys a task names.

**Commits:** one per layer, each `[AIM-10]`, made by the human:
- `test(e2e): …` for `apps/e2e`
- `docs(backlog): …` for AIM-10's block
- `docs(openspec): …` for this change

## 1. The e2e stack and sessions for part 2 [implementer]

- [x] 1.1 In `apps/e2e/compose.e2e.yaml`, add to the `api` service an `environment` map: `SIM_CONTROLS_ENABLED: "true"`, `SIM_CREDIT_BUREAU_MODE`, `SIM_KYC_AML_MODE`, `SIM_E_SIGNATURE_MODE`, `SIM_CORE_BANKING_MODE` and `SIM_DISBURSEMENT_MODE` each `normal`, and `SIM_SERVICE_TIMEOUT_MS: "3000"` (design D6). Add a comment naming this change and why. Verify:
  - In a shell that exports `SIM_CONTROLS_ENABLED=false` and `SIM_CREDIT_BUREAU_MODE=outage`, `docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml config --format json` piped to `jq '.services.api.environment | {SIM_CONTROLS_ENABLED, SIM_CREDIT_BUREAU_MODE, SIM_KYC_AML_MODE, SIM_E_SIGNATURE_MODE, SIM_CORE_BANKING_MODE, SIM_DISBURSEMENT_MODE, SIM_SERVICE_TIMEOUT_MS}'` shows the pinned values.
  - Nothing else is printed.
  - The same command without the override still shows the shell's values, so `compose.yaml` behaves as before.
- [x] 1.2 Make `SAVED_SESSION_USERS` in `helpers/users.ts` all six seeded users, so `setup-auth` also saves Ella Reyes, Ben Castro and Leo Santiago (design D5). Verify:
  - `pnpm --filter @whitebank-lending-mvp/e2e test` (harness, no stack) passes.
  - `playwright test --list --reporter=list` lists six `setup-auth` tests.
  - The `as()` fixture's error message still names the users with a session.
- [x] 1.3 Update `apps/e2e/README.md`:
  - the sign-in budget table (design D5)
  - the saved sessions
  - the pinned simulation settings and why (D6)
  - the journey order and applicant timeline (D2)
  - the rule that failure journeys reset every mode (D4)
  - the 25-minute run rule (D10)

  Update the spec path to `openspec/specs/browser-journeys/spec.md` plus this change. Verify that every command in the README runs as written, the stack commands only after the product owner's go-ahead.
- [x] 1.4 [product-analyst] In BACKLOG.md's AIM-10 block, set the Change line to name `aim-10-loan-journeys` on branch `test/AIM-10-loan-journeys`. In the Proves line, add the 360 px and 1280 px pass of F1 and F2 (G-29) and the width coverage in design D1. Verify by diff: only AIM-10's block changed.

## 2. A. F1 end to end, with the maker's view (D3) [web-e2e]

- [x] 2.1 Add `helpers/offer.ts`, `helpers/booking.ts` and `helpers/loan-records.ts`, plus the status-notice and main-scope helpers (design D7, D8), and add the part 2 inputs to `fixtures/applicants.ts`. Helpers hold no figures. Verify:
  - `pnpm --filter @whitebank-lending-mvp/e2e lint typecheck test` passes.
  - Each helper finds its controls inside `main` by role and the spec's wording.
- [x] 2.2 Extend the desktop serial group in `journeys/scored-case.spec.ts` with:
  - browser-journeys › "F1 offer and acceptance at desktop width"
  - "F1 booking submitted at desktop width"
  - "The maker sees no check action"
  - "F1 checked, booked and disbursed at desktop width"

  Each is its own test, as Paolo Tan, Marco Bautista and Ella Reyes in their own contexts. Verify: on a freshly started e2e stack (product owner's go-ahead), `playwright test --project=desktop journeys/scored-case.spec.ts` passes, and each test fails if its spec sentence is changed by one word.
- [x] 2.3 Extend the phone serial group in the same file with browser-journeys › "F1 at phone width" (Rafael Gomez, destination `100200300403`), as steps that mirror 2.2, with `expectNoHorizontalScroll` on every step's page and the maker's line after the submit. Verify that `playwright test --project=phone journeys/scored-case.spec.ts` passes on a freshly started stack.
- [x] 2.4 Rename part 1's F1 key-step screenshots in this file into part `1`, steps `01` to `03`, and number the new steps after them (design D9). Verify that a run with `E2E_KEY_STEPS=1` writes `1-01-…` onwards in `test-results/evidence/`, in step order.

## 3. B. F2 end to end, with the stale page (D4) [web-e2e]

- [x] 3.1 Add `helpers/review.ts` (recommendation form, approver panel, conflict message). Verify that lint, typecheck and `test` pass.
- [x] 3.2 Create `journeys/referred-case.spec.ts` with a desktop serial group and a phone serial group. Move part 1's "each outcome at desktop width: Joel Reyes is referred for review with two reasons @desktop-only" and "each outcome at phone width: Liza Navarro is referred for review for an income difference @phone-only" there unchanged, as each group's first step, and remove them from `outcomes.spec.ts`. Verify:
  - `playwright test --list --reporter=list` shows both titles exactly once per project, as before.
  - `outcomes.spec.ts` holds only Ramon Cruz.
- [x] 3.3 Desktop group: write browser-journeys › "F2 counter-offer recommended at desktop width". Then write one test titled after "F2 approved within authority at desktop width" and "Second approver confirms from a stale page", in the order of design D3. Then write "F2 offer, acceptance, booking and check at desktop width" (destination `100200300402`). Verify:
  - The group passes on a freshly started stack.
  - The stale page step fails if the console shows a status notice after the refusal, or if the case doesn't read "Approved" after "Reload".
- [x] 3.4 Phone group: write browser-journeys › "F2 at phone width" (Liza Navarro, counter-offer 150000 over 24 months, "Income evidence", approved by Ben Castro, destination `100200300404`), with `expectNoHorizontalScroll` on every step's page. Verify that the phone group passes on a freshly started stack.
- [x] 3.5 Name the F2 key-step screenshots part `2` (design D9). Verify, with `E2E_KEY_STEPS=1`, that they sort after part `1`.

## 4. Gate: A and B together [human] [web-e2e]

- [x] 4.1 With the product owner's go-ahead, reset and start the e2e stack. Run the full `e2e` script (desktop and phone), then `node scripts/check-evidence.mjs e2e`. Verify:
  - Exit status 0.
  - Every part 1 journey still passes.
  - The evidence check prints zero password matches.
  - The run time is recorded in the report.
  - A journey broken by an AIM-28/29 wording change is reported to the product owner, not loosened.

## 5. C. Failure and safe retry through the simulation controls [web-e2e]

- [x] 5.1 Add `helpers/simulation.ts`: `setMode`, `expectAllNormal` and the reset (design D4), driven as Leo Santiago through the admin console. Verify that lint, typecheck and `test` pass.
- [x] 5.2 Create `journeys/simulated-failures.spec.ts` with a desktop serial group:
  - Its first test is browser-journeys › "Admin console on a fresh e2e stack".
  - Its `afterAll` resets every service.
  - It covers "Booking timeout after commit, then a safe retry" (Maria Santos's second case, destination `100200300405`, with the applicant check of design D2 first), then "Bureau outage refers instead of declining" (her third case).

  Verify:
  - The group passes on a freshly started stack.
  - The booking exceptions step finds Maria's case worded "Booking failed" with the cause "timeout".
  - The retry ends with exactly one entry into "Booked".
- [x] 5.3 Write browser-journeys › "A failure journey leaves every service normal" as a test that fails a step on purpose, with core banking switched, and then asserts all modes "Normal". It goes in the `selfcheck` project, so it never fails a normal run. Verify that `pnpm --filter @whitebank-lending-mvp/e2e selfcheck` (after a full run, with the go-ahead) passes, and that `check-evidence.mjs` lists the deliberate failure as planned.
- [x] 5.4 Add the phone-only test browser-journeys › "Simulated services at phone width" to the same file, read only. Verify that it passes in the phone project and switches no mode.
- [x] 5.5 Name the failure key-step screenshots part `3`. Add the README's paragraph on mode resets and the 10-changes-per-minute budget (design D4). Verify that the screenshots sort after part `2`, and that the README matches the helper.

## 6. D. Unhappy paths [web-e2e]

- [x] 6.1 Create `journeys/unhappy-paths.spec.ts`:
  - phone-only browser-journeys › "Ben Castro on a ₱480,000.00 recommendation" (Rafael Gomez's second case, after the applicant check of design D2)
  - desktop-only "Rina Aquino on Nico Villareal's decline recommendation" (Nico's case from `duplicates.spec.ts`, found on the case list)

  Verify:
  - Both pass on a freshly started stack.
  - Each checks the spec's sentences in full inside the approver panel.
  - Ben's test fails if "Approve" is enabled.
- [x] 6.2 Add browser-journeys › "Loan operations opens a case outside his view by its address" to `journeys/unauthorized.spec.ts`, at both widths (Ramon Cruz). Verify that it passes in both projects, and that the page shows neither the reference nor "Ramon Cruz".

## 7. E. Records at the end of F1 and F2, and the full run [web-e2e]

- [x] 7.1 Add the records step to each F1 and F2 serial group:
  - browser-journeys › "F1 records at desktop width" and "F2 records at desktop width"
  - "Records at phone width", one step in each phone group

  Each names its key-step screenshots part `4`. Verify:
  - Each passes.
  - The schedule lines are counted in the "Schedule lines" region.
  - The history's account number and payout reference match the panels.
  - A run with `E2E_KEY_STEPS=1` satisfies browser-journeys › "Screenshots sort in the video's order".
- [x] 7.2 Add a harness test (no stack) for browser-journeys › "Screenshots sort in the video's order". It lists the screenshot names the journeys declare and checks the part order and step numbering (design D9). Verify that `pnpm --filter @whitebank-lending-mvp/e2e test` passes and fails if a part `2` name is renamed to sort before part `1`.
- [x] 7.3 With the go-ahead, reset and start the e2e stack. Run the full `e2e` script, then `selfcheck`, then `check-evidence.mjs e2e`. Verify:
  - Every journey passes at both widths (browser-journeys › "Suite passes on a freshly seeded stack").
  - The evidence check prints zero password matches.
  - The run takes under 25 minutes. Otherwise stop and ask the product owner about design D10's fallback, and don't apply it without a yes.
  - The admin console shows every service "Normal" after the run.

## 8. Docs and checks [web-e2e] [documenter]

- [x] 8.1 [documenter] Check `apps/e2e/README.md` against the built journeys: files, order, budget, pinned settings, evidence naming. Verify that each statement matches a file or command.
- [x] 8.2 Run `pnpm turbo run lint typecheck build test --filter @whitebank-lending-mvp/e2e` and `pnpm turbo run lint typecheck` at the root (design D12). Verify that both pass, and record the output in the report.
- [x] 8.3 Run `pnpm exec openspec validate aim-10-loan-journeys --strict`. Verify that it passes. Write in this file the Scenario-to-test map (spec scenario → file and test title) for every Scenario in the delta. For "Admin console on a fresh e2e stack", cite both the browser test and task 1.1's `docker compose … config` check, which proves the shell condition in its GIVEN.

**Scenario-to-test map** (browser-journeys › scenario → file › test title; from /spec-review)

| Scenario | Test |
|---|---|
| Admin console on a fresh e2e stack | `simulated-failures.spec.ts` › "Admin console on a fresh e2e stack" (desktop). The shell condition in its GIVEN is proved by task 1.1's `config` check, and the empty volume by `setup/fresh-stack.setup.ts`. |
| A failure journey leaves every service normal | `selfcheck/fault-reset.selfcheck.ts` › "deliberate failure (d) …" then "A failure journey leaves every service normal (e) …". Every normal run also asserts `expectAllNormal` in the failure group's `afterAll`. |
| F1 offer and acceptance at desktop width | `scored-case.spec.ts` › same title |
| F1 booking submitted at desktop width | `scored-case.spec.ts` › same title |
| The maker sees no check action | `scored-case.spec.ts` › same title. Also asserted after each submit at phone width and in F2. |
| F1 checked, booked and disbursed at desktop width | `scored-case.spec.ts` › same title |
| F1 at phone width | `scored-case.spec.ts` › "F1 at phone width: Paolo Tan prepares the offer and records the acceptance", "… Marco Bautista submits the booking and sees no check action", "… Ella Reyes checks, books and disburses" |
| F2 counter-offer recommended at desktop width | `referred-case.spec.ts` › same title |
| F2 approved within authority at desktop width | `referred-case.spec.ts` › "F2 approved within authority at desktop width, and Second approver confirms from a stale page" (design D3) |
| F2 offer, acceptance, booking and check at desktop width | `referred-case.spec.ts` › same title |
| F2 at phone width | `referred-case.spec.ts` › "F2 at phone width: Paolo Tan recommends a counter-offer", "… Ben Castro approves within his authority", "… Paolo Tan prepares the offer and records the acceptance", "… Marco Bautista submits the booking and sees no check action", "… Ella Reyes checks, books and disburses". The disbursed header line is in "Records at phone width: Liza Navarro …" |
| Second approver confirms from a stale page | `referred-case.spec.ts` › the same test as the F2 approval (design D3) |
| F1 records at desktop width | `scored-case.spec.ts` › same title |
| F2 records at desktop width | `referred-case.spec.ts` › same title |
| Records at phone width | `scored-case.spec.ts` › "Records at phone width: Rafael Gomez, …" and `referred-case.spec.ts` › "Records at phone width: Liza Navarro, …" |
| Booking timeout after commit, then a safe retry | `simulated-failures.spec.ts` › six steps titled "Booking timeout after commit, then a safe retry: …" (submit and accept, booking, check ends in Booking failed, Booking exceptions, retry, one loan account and history) |
| Bureau outage refers instead of declining | `simulated-failures.spec.ts` › same title |
| Simulated services at phone width | `simulated-failures.spec.ts` › same title (phone) |
| Ben Castro on a ₱480,000.00 recommendation | `unhappy-paths.spec.ts` › same title (phone), after its three GIVEN steps with the same title prefix |
| Rina Aquino on Nico Villareal's decline recommendation | `unhappy-paths.spec.ts` › same title (desktop), after its two GIVEN steps with the same title prefix |
| Screenshots sort in the video's order | `harness/evidence-names.harness.ts` › "the names the journeys declare" (three tests). The evidence folder of an `E2E_KEY_STEPS=1` run is checked by hand in task 9.3. |
| Loan operations opens a case outside his view by its address (MODIFIED requirement) | `unauthorized.spec.ts` › 'loan operations opens a case outside his view by its address and sees "not allowed"' (both widths). The requirement's other five scenarios keep part 1's tests. |

**/spec-review findings (task 9.1):**
- B1, the disbursed header line in "F2 at phone width": fixed in "Records at phone width: Liza Navarro …".
- N1, code-derived wording: recorded in design D13.
- N2, departures in D2, D4 and D8: recorded in design D13.
- N3, the offer facts: recorded in design D13.
- N4, the Impact table: proposal updated.
- N5, duplicated helpers: see the code review (task 9.2).
- N6, the stale comments: fixed.
- N6, the part 4 sort order: fixed. F1's records are `4-01-…` and F2's `4-02-…`. Desktop and phone steps still interleave in parts 1 and 2, which the spec allows. Noted for whoever edits the video.

**/code-review findings (task 9.2):**
- Fixed: the disbursed header line, the scenario map and the spec gaps (above).
- Fixed: the duplicated and weaker helpers. The failure journey now uses the shared steps, with the strict status-notice check.
- Fixed: one applicant-state guard; the order-harness assertion that could never fail; one mode-reset pattern; the "Records agree" labels matched in full; the records screenshot order; the README journey order and the worker-option rule; stale comments.
- Left as declared: the admin mode pill's `data-tone` check (a missing hook for frontend-dev).
- For the human before the PR: rebase on `main` (768d297: aim-28-29 archived, AIM-26 strict routing), then rerun the full suite and `check-evidence`.

**/security-review findings (task 9.2):**
- Passed, with two low findings. The e2e ports overlap with the default stack: recorded as a limitation by the product owner's decision (design, Risks). The administrator session in `.auth/` and traces: README warning added.

## 9. Review [human]

- [x] 9.1 Run /spec-review against this change. Verify that every finding is fixed or answered in this file.
- [x] 9.2 The reviewer agent runs /code-review on the diff, and the security-reviewer reviews the override (`compose.e2e.yaml`) and the saved sessions of six users. Verify that each is clean, or that its findings are fixed and rerun.
- [x] 9.3 (Product owner opened the evidence folder and the HTML report on 2026-11-29 and asked to archive.) Manual check by the product owner: open the evidence folder of a `E2E_KEY_STEPS=1` run and the HTML report of the last full run. Verify that they say so in this file.
- [x] 9.4 (Not needed: C, D and E were finished and pass in the full run.) If C, D or E isn't finished before the code freeze (Sun 29 Nov 23:59): with the product owner's decision, remove the unfinished requirements from `specs/browser-journeys/spec.md`, and list them as deferrals in BACKLOG.md (product-analyst) and the AIM-21 design notes. Verify that `pnpm exec openspec validate aim-10-loan-journeys --strict` passes.

## Workflow follow-up

- Write the AIM-10 part 2 entry in `docs/ai-evidence/log.md`: task and context, what Claude produced, how it was verified, what was corrected. The product owner does the ownership check.
- The human commits, one commit per layer.
- /opsx:archive on the branch, then check what it changed in `openspec/specs/browser-journeys/spec.md`.
- The solutions-architect updates `docs/architecture/`: closes G-29, closes G-28 in part (the clean-clone default stack run stays with AIM-24), and sets the delivery view row "Browser journeys F1, F2, failure (§8)".
- The `aim-28-29-ui-ux-hardening` lane reads these journeys for its task 5.1.
- The human opens the PR from the template: `[AIM-10] Walk F1, F2 and the failure journeys end to end in the browser`.
