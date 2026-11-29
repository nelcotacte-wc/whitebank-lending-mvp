# Design: AIM-10 (part 2) The loan journeys end to end in the browser

## Context

See proposal.md for why. Part 1's design (`openspec/changes/archive/2026-11-28-aim-10-browser-harness/design.md`, D1 to D10) stands unless a decision below changes it. These facts, from `main` at 5e71b9b, shape the approach:

- **Applicants.** There are six seeded applicants, and an open application blocks a second one for the same applicant. "Open" means any status but AUTO_DECLINED, DECLINED, BOOKED or DISBURSED. Part 1 gives each width its own applicants:
  - desktop: Maria Santos (auto-approved), Joel Reyes (referred), Nico Villareal (referred, left open)
  - phone: Rafael Gomez (auto-approved), Liza Navarro (referred)
  - Ramon Cruz at both widths: always AUTO_DECLINED, so reusable.

  No applicant is spare. A second case for an applicant needs the first one closed.
- **Recommended terms** are the request capped at four times the verified income, rounded down to ₱10,000.00 (`packages/base/src/decisioning/engine/decide.ts`). So:

  | Applicant and request | Recommended terms |
  |---|---|
  | Joel Reyes | ₱160,000.00 over 24 months |
  | Liza Navarro | ₱180,000.00 over 24 months |
  | Rafael Gomez at ₱500,000.00 | ₱480,000.00 (the spec's authority example) |
  | Maria Santos at ₱500,000.00 | ₱340,000.00 |

  Only Rafael and Maria can exceed Ben Castro's ₱250,000.00.
- **Case views** (`packages/base/src/applications/case-views.ts`):
  - Approvers see only RECOMMENDED, APPROVED and DECLINED.
  - Loan operations and the supervisor see OFFER_ACCEPTED onwards.
  - Approver journeys therefore start from RECOMMENDED. Loan operations' "outside the view" case can be any auto-declined case.
- **Stale approvals.** The approval service checks the version before the status (`approver-decision.service.ts`). An approval from a stale page on a case already APPROVED gets `CONCURRENT_UPDATE`, and the console shows "This case was changed by someone else. Reload the case to see its current state.". Each page render makes a new idempotency key, so a reload is a new request.
- **Sessions.**
  - They are stateless JWTs that live 30 minutes (`SESSION_TTL_MINUTES`). Signing out only clears the console's cookie (ADR-002: no revocation). So a saved session stays valid after the same user signs out in another context.
  - Saved sessions exist only for Paolo Tan, Rina Aquino and Marco Bautista.
- **Simulation controls.**
  - The API reads `SIM_CONTROLS_ENABLED` at start-up. Unset means on outside production.
  - `compose.yaml` passes the shell's value through (`${SIM_CONTROLS_ENABLED:-}`), and the five `SIM_*_MODE` the same way.
  - The admin console infers "off" from the API's 404 and has no setting of its own.
  - Mode changes are limited to 10 per minute per administrator, and a restart resets every mode.
- **UI wording on `main`.** The check confirmation's body is the spec's sentence under the title "Book and disburse this loan?". The authority alert reads "Approve is unavailable. " followed by the spec's sentence, and the next-step sentence is a separate paragraph. No `data-testid` exists. Every control the journeys need has a role and an accessible name.
- **The UI/UX lane.** `aim-28-29-ui-ux-hardening` is merged but not archived. Its deltas (status notices, the "Automated decision" label, the header's decision line, the schedule's "Schedule lines" scroll region) are on `main`, so the journeys assert them. Its open task 6.2 may add a sidebar with link names that repeat those on the page.

## Goals / Non-Goals

**Goals:**
- F1 and F2 run end to end at both widths on one freshly seeded e2e stack, in one command, with A and B usable before C, D and E exist.
- Failure journeys always leave the services normal, so a failure in one journey can't change the outcome of another.
- No change to part 1's harness behaviour, its spec scenarios or its evidence rules.

**Non-Goals:**
- Any app, API, migration or `compose.yaml` change. A gap found in the app is reported, never patched from this lane.
- The self-check refusal through a role change (needs the owner login; proposal "Departure from the request"), the payout retry and payout failure journeys, and approver decline and return. The API tests cover these, and the request doesn't ask for them in the browser.
- Running every journey at both widths (D1).

## Decisions

### D1. Width coverage per journey

| Journey | Desktop | Phone | Why |
|---|---|---|---|
| A. F1 | Maria Santos | Rafael Gomez | Both widths' auto-approved cases from part 1 |
| B. F2 | Joel Reyes, approved by Rina Aquino | Liza Navarro, approved by Ben Castro | Both widths' referred cases. At phone width, Ben's authority covers ₱150,000.00, so the "within your authority" panel is seen too |
| C. Core timeout after commit, retry | Maria Santos (2nd case) | — | Fault modes are stack-wide, and phone width has no free applicant that can be auto-approved after F1 and F2 |
| C. Bureau outage refers | Maria Santos (3rd case) | — | Same. It reuses the spec's own example (automated-decision, "Bureau outage refers a clean applicant") |
| C. Simulated services page fits | — (C's steps use it at desktop) | Leo Santiago, read only | Covers the 360 px scenario of simulated-service-modes without switching a mode |
| D1. Above authority | — | Rafael Gomez (2nd case, ₱500,000.00) | Only Rafael gives the spec's exact ₱480,000.00 example. Maria is needed for C at desktop |
| D2. Decline recommendation | Nico Villareal | — | Nico is open only at desktop (part 1) |
| D3. Maker sees no check action | inside A | inside A | A step of F1 |
| D4. Stale page | inside B (Ben stale, Rina approves) | — | Needs two approvers on one RECOMMENDED case. Ben's approval must be available, which only Joel's ₱120,000.00 gives at desktop |
| D5. Loan operations outside its view | Ramon Cruz | Ramon Cruz | Ramon is reusable |
| E. Records | end of A and B | end of A and B | |

*Alternative:* every journey at both widths. That needs a second free auto-approvable applicant at phone width, and so new seed data, which is out of this lane. Or it needs the fault journeys twice, which doubles the stack-wide fault windows for no new behaviour.

### D2. Order and applicant timeline

Playwright runs a project's files alphabetically with one worker (part 1, D4 "As built"), and each file's tests in declaration order. *As run:* `sign-in.spec.ts` ran last in each project, because it sets its own `test.use({ trace: 'off' })`. It takes no applicant, so the timeline below holds. A file with its own worker-level `test.use` option may be scheduled after the others, so don't add one to `scored-case`, `referred-case`, `simulated-failures`, `unhappy-paths` or `duplicates`. A file's tests run together, so a fault set in one file can't leak into another file's journey while it runs. The new and changed files put each applicant's cases in this order:

```
desktop                                            phone
capture       Ramon (closed)                       capture       Ramon (closed)
duplicates    Ramon; Nico REFERRED (open)          duplicates    Ramon
outcomes      Ramon                                outcomes      Ramon
referred-case Joel: referred -> F2 -> DISBURSED     referred-case Liza: referred -> F2 -> DISBURSED
scored-case   Maria: auto-approved, record,        scored-case   Rafael: auto-approved, record,
              replay -> F1 -> DISBURSED                          replay -> F1 -> DISBURSED
sign-in                                            sign-in
simulated-    Maria #2: C1 -> DISBURSED            simulated-    admin page at 360 px (read only)
failures      Maria #3: C2 -> REFERRED (open)      failures
unauthorized  Ramon; Marco refused (D5)            unauthorized  Ramon; Marco refused (D5)
unhappy-paths Nico: decline recommended (D2)       unhappy-paths Rafael #2: 500k -> RECOMMENDED (D1)
```

- **Within a file, a case's steps form a `test.describe.serial` group.** If one step fails, the later steps are skipped rather than run on the wrong state. This extends part 1's D6 to the whole journey.
- **Continuing another file's case.** Two journeys do this:
  - D2 continues Nico's case from `duplicates`.
  - C and D1 need an applicant whose case an earlier file closed.

  Each finds its applicant on the case list and checks the expected state first. If that check fails, it stops with a message naming the journey that should have left the case that way, for example: "Maria Santos still has an open application: F1 (scored-case.spec.ts) did not finish. Fix that failure first." It never works around the state. One helper does this, `expectApplicantState(page, applicant, expectation, from)`.
- **Joel Reyes and Liza Navarro move to a new `referred-case.spec.ts`.** It mirrors `scored-case.spec.ts`. Part 1's two tests move from `outcomes.spec.ts` with their titles unchanged, as the first step of each group. `outcomes.spec.ts` keeps Ramon Cruz.

*Alternatives:*
- One file per width for everything. That's a 40-step serial chain where the first failure hides all of C and D.
- Playwright project dependencies (a `desktop-faults` project after `desktop`). A failure anywhere in `desktop` would skip every fault journey, even unrelated ones.
- Reset the stack between files. That's not possible from the suite (part 1, D3).

### D3. Two approvers and the stale page (inside B, desktop)

Ben Castro's page must stay open while Rina Aquino approves, and Playwright closes a test's contexts when the test ends. So one test in the F2 desktop group covers two scenarios, "F2 approved within authority at desktop width" and "Second approver confirms from a stale page", in this order:

1. Ben opens Joel's RECOMMENDED case in his own context, and "Approve" is available.
2. Rina opens the case in her context. The test checks her authority panel, the confirmation, the approval, the header and the notice.
3. Ben presses "Approve" on his open page and confirms. The test checks the conflict message, the "Reload" control and that no `role="status"` notice appeared.
4. "Reload" shows Rina's approval.

The test's title names both scenarios, and tasks.md maps both to it. The group then continues from APPROVED.

*Alternative:* Ben's stale page on a later step (for example the booking submit). That would need a second loan operations user, which the seed doesn't have.

### D4. Switching fault modes through the admin console, and always resetting them

- `helpers/simulation.ts` drives the admin console as Leo Santiago, never the API, because the browser suite only talks to the consoles (part 1, D2).
  - `setMode(page, service, mode)` picks the mode in "Mode for the simulated <service>" and applies it. It confirms when a dialog opens (any mode but `normal`) and waits for the `role="status"` result.
  - `expectAllNormal(page)` checks that every service reads "Normal" and that no warning is shown.
- **Reset.** A failure group registers `test.afterAll` (and each mode switch sits in a `try … finally`). It opens the admin console in a fresh context with Leo's saved session, and sets every service that isn't "Normal" back to `normal`, which needs no confirmation. Its first test asserts `expectAllNormal`, which is the "Admin console on a fresh e2e stack" scenario at the same time.
- **Budget.** The desktop failure file makes at most 4 mode changes, plus resets only for services left non-normal. That stays under 10 per minute.
- An aborted run (Ctrl-C) can leave a mode set. Every run starts on a freshly started stack (part 1's fresh-stack check plus the reset command), and a restart resets the modes, so the next run can't inherit it.

*Alternative:* start the stack with `SIM_CORE_BANKING_MODE=timeout_after_commit`. That needs a restart between journeys and proves nothing about the admin switch the video uses.

### D5. Saved sessions and the sign-in budget

`SAVED_SESSION_USERS` becomes all six users. `setup-auth` signs each in once. Signing out (Ben, sign-in journey) clears only that context's cookie. The token is stateless, so Ben's saved session stays valid for the journeys after it.

| User | Setup | Landing (desktop + phone) | Wrong console | Sign out | Total |
|---|---|---|---|---|---|
| Paolo Tan | 1 | 2 | 1 (admin) | — | 4 |
| Rina Aquino | 1 | 2 | — | — | 3 |
| Marco Bautista | 1 | 2 | — | — | 3 |
| Ben Castro | 1 | 2 | — | 1 | 4 |
| Ella Reyes | 1 | 2 | — | — | 3 (+1 in `selfcheck`, a separate run) |
| Leo Santiago | 1 | 2 | 1 (staff) | — | 4 |

Each total stays at or under the limit of 5. The README's table changes to match.

### D6. The e2e stack pins its simulation settings

`apps/e2e/compose.e2e.yaml` adds an `environment` map to the `api` service: `SIM_CONTROLS_ENABLED: "true"`, the five `SIM_*_MODE: normal` and `SIM_SERVICE_TIMEOUT_MS: "3000"` (the Compose default). Compose merges `environment` by key, so these override the base file's shell pass-through for the e2e project only.
- *Why:* a developer whose shell exports `SIM_CONTROLS_ENABLED=false` or a fault mode would otherwise get a stack where C fails, or where every journey sees a fault.
- *Check:* print only these keys with `docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml config --format json`, filtered to the `api` service's seven keys, in a shell that sets the opposite values. The command needs no running stack, and it never prints any other value.
- *Security:* this enables the fault switch only on the e2e project, which runs `NODE_ENV=development` on loopback with synthetic data. In production, `SIM_CONTROLS_ENABLED=true` still refuses to start (simulated-service-modes). The security-reviewer reviews the override.

### D7. Selectors and wording

Part 1's D7 rules hold:
- Use roles and labels with the spec's wording.
- Match rendered text in full.
- Reach `dt`/`dd` pairs and blocks without a role only through named helpers.

Additions:
- **Scope to `main`.** Every in-page link and button is found inside `page.getByRole('main')`, so a sidebar link with the same name (AIM-28 task 6.2) can't be the one clicked.
- **Controls the spec doesn't name.** The check action and the dialogs' confirm buttons (rendered "Check, book and disburse", "Confirm and book", "Confirm …") are found by role inside their named panel or dialog. The journey asserts the spec's sentences in the dialog body, never the rendered titles.
- **Status notices** are found with `getByRole('status')` inside `main` and matched in full. The journey also checks that no `role="alert"` was added.
- **Schedule.** The schedule lines are counted inside the region named "Schedule lines": table rows at 768 px and up, list items below. Lines below the region's scroll are checked with `toHaveText`, without scrolling them into view.
- **Generated values.** `SIM-LA-`, `SIM-DB-`, `SIM-ES-` and `SIM-QT-` references are read once from the panel that shows them, then matched in full where the spec says they reappear (notice, history). They're never asserted as a bare prefix where the spec names the value.
- **Creation entries (spec gap).** Three strings of the history tables come from code and part 1's journeys, not from a spec: "New → Draft", "Application captured by the loan officer." and "Submitted by the loan officer with all three consents recorded." (`submit-application.service.ts`). application-lifecycle only says "the creation entry". The journeys keep part 1's assertions. The gap is reported in the item's output, so application-lifecycle can state the wording in a later change.
- **Wording that differs from a spec.** If a journey finds wording that differs from a spec (including the UI/UX deltas), the journey stays as the spec says and fails. The difference is reported to the product owner, naming the spec line and what rendered. The web-e2e agent never loosens an assertion and never edits app code.

### D8. Helpers per panel

These sit in `helpers/` beside part 1's `case-page.ts`, one file per area. Each takes the expected values from the journey, which takes them from the spec. Helpers hold no figures.
- `review.ts`: recommend, approve, the approver panel
- `offer.ts`: prepare, accept
- `booking.ts`: submit, check, retry, the exceptions list
- `loan-records.ts`: loan account, schedule, disbursement, records agree, history

`fixtures/applicants.ts` gains the part 2 inputs: second and third Maria Santos cases, the second Rafael Gomez case, the destinations `100200300401` to `100200300405`, the counter-offers and their notes. All are synthetic.

### D9. Key-step screenshots in the video's order

`screenshotEvidence(page, name)` is unchanged. Names follow `<part>-<step>-<flow>-<what>-<applicant>`, and `screenshotEvidence` appends `-<width>.png`:
- part: `1` F1, `2` F2, `3` failure or retry, `4` records
- step: two digits in journey order

Part 1's F1 screenshots (`f1-auto-approved-…`, `f1-decision-record-…`, `f1-replay-matches-…`) are renamed into part `1`, steps `01` to `03`. Part 1's other names (outcomes, capture) don't start with a digit, so they sort after part 4 and are outside the video set. A harness test checks the naming rule on the names the journeys declare, by listing them, with no stack.

### D10. Session lifetime

Saved sessions are made when setup starts and live 30 minutes. Part 2 adds about 40 tests, three service timeouts and one five-step failure journey per run.
- **Rule:** the full `e2e` run must finish within 25 minutes. Task 7.3 measures it. *As run:* 95 tests in 82 s.
- **If it doesn't:** the change raises `SESSION_TTL_MINUTES` to 60 (the allowed maximum) in the e2e override only, after asking the product owner. The security-reviewer reviews it.

It isn't done up front, because the stack under test should match the demo stack unless there's a reason.

### D11. Who writes the tests

The journeys are this change's tests. The web-e2e agent writes them from the Scenarios, group by group (AGENTS.md step 5), and runs each group. No app code changes, so there is nothing for the qa-tester to write unit tests against. That is a departure from AGENTS.md step 4, as in part 1. The reviewer checks the Scenario-to-test map in tasks.md.

### D12. Verifying the rest of the workspace

Part 1's D10 lesson applies: Turbo drops undeclared env vars. Run:

```
pnpm turbo run lint typecheck build test --filter @whitebank-lending-mvp/e2e
```

`pnpm test` for `apps/e2e` stays stack-free. The other packages are untouched, so their suites need no rerun beyond `pnpm turbo run lint typecheck` at the root.

### D13. As built: spec gaps, code-derived wording and departures

**Code-derived wording.** No spec words these strings, so the journeys match the console's rendered wording in full, as constants in the journey or helper that uses them. Each is a spec gap for its capability to adopt in a later change:
- The creation entries of the history (D7).
- The approval's history reason, for example "Approved ₱120,000.00 over 36 months, grade C, within authority ₱1,000,000.00 (A, B, C)." (credit-approval names the entry only).
- The system's "Submitted → Referred for review" reason, matched like part 1's auto-approval reason.
- The admin console's mode-switch confirmations for the bureau outage and timeout after commit, the "Retry booking" confirmation, the warning sentence naming a service, and the card's "is now …" line (simulated-service-modes and loan-booking paraphrase them).
- The booking attempt line ("Attempt 1: failed, cause timeout").
- The phone width's submit and check confirmations for Rafael Gomez, Liza Navarro's approval notice and her acceptance difference line. The specs word these for the desktop applicants only, so the journeys use the same sentences with the phone figures.
- Rafael Gomez's above-limit referral is asserted by its code `REF_ABOVE_AUTO_LIMIT`, because automated-decision gives no staff wording for it.

**Assertion shape.**
- The offer panel renders amount, tenor and instalments as separate facts ("₱150,000.00", "24 months", "24 × ₱8,050.00"). The journeys assert those facts, which carry the spec's figures.
- The "Booking exceptions" row shows "Booking failed" as both the status and the exception, so each column is asserted in full by its position.
- "Records agree" rows are found by the spec's words and their value must read exactly "Agrees".

**Departures from this design, as built.**
- **D2:** the applicant check is `expectApplicantState(page, applicant, statuses, leftBy)` in `helpers/cases.ts`, with `applicantCaseAddress` beside it. It uses retrying assertions and an exact status match.
- **D4:** each mode switch runs its step inside `restoreNormalIfStepFails`. If the step throws, that helper restores the service and rethrows the original error. A failed restore is recorded as a `mode-restore-failed` annotation, never swallowed. After "Timeout after commit", core banking deliberately stays switched into the next step (the booking exceptions list), and the retry step switches it back. The group's `afterAll` resets every service in any case.
- **D8:** the booking retry and the exceptions list live in `helpers/booking-failure.ts`, not `booking.ts`. The failure journey reuses `loan-journey.ts`'s offer, acceptance, submit and check steps through `LoanFlowSteps` (the steps without screenshot names), so it writes only part 3 screenshots.
- **Part 1 file changed:** `journeys/sign-in.spec.ts` now matches the landing lines "Signed in as <name>" and "Role <role>" in full, instead of the name anywhere on the page. That's stricter. Once a failure journey has run, the admin console also names Leo Santiago in its recent mode changes, which made the page-wide match ambiguous.

## Risks / Trade-offs

- [The e2e stack uses the same host ports as the default stack (3000 to 3002, 5433), and every worktree's e2e project has the same name] → From the security review. If a freshly reset default stack is up, the suite runs against it: it switches its fault modes and writes its append-only records. Two worktrees running e2e at once share one project. The damage stays in local synthetic data, and a restart resets the modes. This gap was in part 1 too. The product owner (2026-11-29) chose to record it as a limitation for this release. The follow-up gives the e2e project its own ports (`ports: !override` in the override) and points the preflight defaults at them, with a harness check that they never equal `compose.yaml`'s.

- [A failing F1 or F2 hides C or D] → The precondition message names the earlier failure. A and B are delivered and run first, so C and D are written against a passing A and B.
- [A phone-width figure in the spec delta is wrong] → Rafael's and Liza's figures come from ADR-001's rules (repayment-schedule spec). The proposal-verifier rechecks them. If the core shows something else, the journey fails and the product owner hears of it. The figure is never edited to match the app without a spec decision.
- [AIM-28/29 changes asserted wording] → Report, don't loosen (D7). Its archive may land first. The journeys follow its deltas either way.
- [A fault mode survives a failing journey] → `afterAll` reset (D4). The next run starts on a fresh stack in any case.
- [The run outlives the 30-minute sessions] → Measure. Then use D10's fallback, with the product owner's approval.
- [The core holds account A before the retry, but the browser can't count core accounts] → The browser checks one loan account on the case, one entry into "Booked", that history and panel name the same account, and "Records agree". The API tests (`loan-booking` "Timeout after commit, then a safe retry") count the core's accounts.
- [Freeze at Sun 23:59] → Tasks deliver A, then B, each runnable on its own. C, D and E follow. If time runs out, the change can be archived with C, D or E unchecked and recorded as deferred. That needs the product owner's decision and a matching edit to this delta (task 9.4).

## Migration Plan

No data or deployment change. To roll back, revert the journey files, the helpers, the setup and README edits, and the override's `environment` map.

## Open Questions

None that change the approach.
