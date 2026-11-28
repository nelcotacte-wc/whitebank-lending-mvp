# Tasks: AIM-10 (part 1) Browser test harness and the journeys main supports

**Dependencies:** `@playwright/test` (dev, in `apps/e2e` only, with pnpm) and the Chromium download. The product owner approved both on 2026-11-28. Nothing else: stop and ask before adding any other package or browser.

**Scenario references** use the spec folder and scenario name, for example browser-journeys › "Double click on submit".

**Agents** (AGENTS.md step 4):
- `[implementer]` builds the package, config, harness functions and helpers (groups 1 and 2). It writes no Scenario tests.
- `[web-e2e]` writes and runs every Scenario test, harness checks included, from the spec's Scenarios only (groups 3 to 7).
- `[human]` marks a gate that needs the product owner's go-ahead.

**Files this lane never edits:**
- `apps/backoffice/app/(console)/cases/**`
- `packages/ui/**`
- `apps/api/src/adapters/**` and `apps/api/src/config/**`
- `compose.yaml` and `README.md`
- `BACKLOG.md`, apart from AIM-10's block (Status, Proves and Change; tasks 2.6 and 9.3, by the product owner's instruction)
- `docs/ai-evidence/log.md`, apart from the AIM-10 entry (task 10.4)
- `docs/architecture/**`: the solutions-architect's
- `.github/**`, hooks and `.claude/settings*`

A test id needed in any of these goes on the missing-test-ids list in the report (task 8.3) and is not added.

**Docker:** ask the product owner before every `docker compose up`, `down`, `stop` or `start`, each time. Another lane may be using its stack. `docker compose … config` and `ps` only read and need no go-ahead.

**Serial groups:** tests that share a case run serially and in order inside their group (design D6). Sign-in for each role runs at both widths.

**Commits:** one per layer, each `[AIM-10]`, made by the human:
- `test(e2e): …` for `apps/e2e`, the ESLint entry, `.gitignore`, `.dockerignore` and the lockfile
- `docs(agents): …` for the AGENTS.md row
- `docs(product): …` for AIM-10's block in BACKLOG.md, `docs/product/decisions.md` and `docs/product/mvp-definition.md`
- `docs(ai-evidence): …` for the AIM-10 entry in `docs/ai-evidence/log.md`
- `docs(openspec): …` for this change

## 1. Package and dependency [implementer]

- [x] 1.1 Create `apps/e2e` (design D1):
  - `package.json` for `@whitebank-lending-mvp/e2e`: private, `"type": "module"`, with the scripts `build`, `test`, `e2e`, `selfcheck`, `lint` and `typecheck` from D1's table.
  - `tsconfig.json` extending `../../tsconfig.base.json` with `types: ["node"]`.
  - Add `apps/e2e/**/*.ts` and `apps/e2e/**/*.mjs` to the Node workspaces list in the root `eslint.config.mjs`. Ignore `**/playwright-report/**` and `**/test-results/**` there too, because a report from a failing run bundles its own JavaScript. That part was added during task 8.2.
  - Add `apps/e2e/.auth/` to the root `.gitignore`.

  Verify: `pnpm install` succeeds, and `pnpm --filter @whitebank-lending-mvp/e2e build`, `typecheck` and `lint` pass.
- [x] 1.2 Run `pnpm add -D @playwright/test --filter @whitebank-lending-mvp/e2e`, then `pnpm --filter @whitebank-lending-mvp/e2e exec playwright install chromium`. Verify:
  - `git diff --stat` shows only `apps/e2e/package.json` and `pnpm-lock.yaml` changed by this step.
  - `pnpm --filter @whitebank-lending-mvp/e2e exec playwright --version` prints a version.
  - Only Chromium is installed.
- [x] 1.3 Add `apps/e2e/compose.e2e.yaml` (design D3): the project name `whitebank-lending-e2e`, and the image `whitebank-lending-e2e-api` for `prepare-database` and `api`. Verify without starting anything: `docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml config --images` lists `whitebank-lending-e2e-api` and not `whitebank-lending-api`, and `config --volumes` lists the volume. Don't print the full `config` output, which would show the example environment values.

## 2. Harness [implementer]

- [x] 2.1 Add `playwright.config.ts` per design D4 and D8:
  - projects `harness` (no browser use), `setup`, `desktop` (1280 × 800) and `phone` (360 × 800), plus `selfcheck` only when `E2E_SELFCHECK=1`; Chromium for the browser projects
  - no `globalSetup`
  - `workers: 1`, `fullyParallel: false`, `retries: 0`
  - the `@desktop-only` and `@phone-only` `grepInvert` rules
  - `trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'`, `video: 'off'`
  - the list reporter, the HTML reporter with `open: 'never'`, and the JSON reporter, all under one output folder per run mode chosen by `E2E_RUN` (design D8)
  - `expect` timeout 15 s, test timeout 60 s
  - `assertLoopback` called when the config loads

  Verify: `pnpm --filter @whitebank-lending-mvp/e2e exec playwright test --list` lists `harness`, `setup`, `desktop` and `phone`, and not `selfcheck`.
- [x] 2.2 Add `harness/preflight.ts` (`assertLoopback`, `waitForStack`) and `harness/fresh-stack.ts` (`assertFreshStack`), per design D2 and D4. The messages name the address or the reset command, never a password. Verify: typecheck and lint pass. The tests are in task 3.1 and group 7.
- [x] 2.3 Add the helpers (design D5–D7):
  - `helpers/users.ts`: the six seeded users from the seed-data spec, with no password.
  - `helpers/sign-in.ts`: `signIn`, with the password read from the environment or `.env.example` and never printed.
  - `fixtures.ts`: an `as(user)` fixture with a new context per role.
  - `fixtures/applicants.ts`: the allocation table in D6.
  - `helpers/layout.ts`: `expectNoHorizontalScroll`.
  - `helpers/cases.ts`: `caseRows(page, applicant)`, table rows at desktop width and list items at phone width.

  Verify: typecheck and lint pass.
- [x] 2.4 Add the `setup` project's files, each with `trace: 'off'`:
  - `setup/preflight.setup.ts`: `assertLoopback`, `waitForStack`, and a check that the password is present.
  - `setup/auth.setup.ts`: sign in Paolo Tan, Rina Aquino and Marco Bautista once each and save their sessions to `apps/e2e/.auth/`.
  - `setup/fresh-stack.setup.ts`: as Paolo Tan, run `assertFreshStack`.

  Verify in task 4.1.
- [x] 2.5 Write `apps/e2e/README.md`: starting, resetting and stopping the e2e stack, and stopping another lane's stack with `stop` (D3); the scripts in D1 and how to run one journey; the env vars; the sign-in budget and the 60-second wait between quick reruns (D5); where evidence goes and what traces may hold (D8). Add one row to the "Where to edit" table in `AGENTS.md`: "Browser journey (Playwright) → apps/e2e/". Verify: every command in the README matches design D1, D3 and D9.

- [x] 2.6 [product-analyst] Record the AIM-10 split into two parts:
  - Set AIM-10's "Change:" line in BACKLOG.md to this change (part 1), and say that part 2 (F2, booking, disbursement, failure-and-retry) waits for slices 3 and 4b. Change no other item's lines.
  - Add a dated entry to `docs/product/decisions.md` in that file's format: AIM-10 split into parts 1 and 2, and `@playwright/test` with Chromium only approved by the product owner on 2026-11-28.

  Verify: `git diff BACKLOG.md` touches only AIM-10's block, and the new decisions entry sits first, matching the format of its neighbours.

## 3. Harness checks that run in `pnpm test` [web-e2e]

- [x] 3.1 Write `harness/preflight.harness.ts` (the `harness` project, no `page` fixture). Verify that `pnpm --filter @whitebank-lending-mvp/e2e test` passes with no stack running and no browser installed:
  - browser-journeys › "Non-loopback console address refused": `example.test` given for each of the three addresses is refused with the "only the local stack" message, and no request is made.
  - browser-journeys › "Console not running": `http://localhost:3999` for the staff console, and then for the API, each fails within the short timeout with a message naming that address and the start command.

## 4. Stack gate and setup [human, then web-e2e]

- [x] 4.1 [human] Ask the product owner to stop any other stack (`docker compose stop` in that lane) and to start the e2e stack, or to allow the agent to run the start command from D3. Then run `pnpm --filter @whitebank-lending-mvp/e2e exec playwright test --project setup`. Verify:
  - `docker compose -p whitebank-lending-e2e ps` shows every service healthy.
  - The setup project passes, three session files exist in `apps/e2e/.auth/`, and `git status` doesn't list them.

## 5. Sign-in journeys [web-e2e]

- [x] 5.1 Write `journeys/sign-in.spec.ts` with `trace: 'off'`. Verify that these pass in the desktop and phone projects (or only the one their tag names):
  - browser-journeys › "Staff roles land on the staff console" and "Tenant administrator lands on the admin console"
  - browser-journeys › "Landing page fits at phone width" (`@phone-only`; saved sessions, no sign-in)
  - browser-journeys › "Sign out" (`@desktop-only`, Ben Castro)
  - browser-journeys › "Loan officer at the admin console" and "Tenant administrator at the staff console" (both `@desktop-only`)

## 6. Capture, outcomes and the decision record [web-e2e]

- [x] 6.1 Write `journeys/capture.spec.ts`. Verify that these pass:
  - browser-journeys › "Submit lands on the new case page" (both widths, Ramon Cruz)
  - browser-journeys › "Amount outside the product limits" (both widths; the case list count is unchanged)
  - browser-journeys › "Form fits at phone width" (`@phone-only`)
- [x] 6.2 Write `journeys/outcomes.spec.ts` for the referred and auto-declined rows: Joel Reyes and Ramon Cruz at desktop width, Liza Navarro and Ramon Cruz at phone width. Write `journeys/scored-case.spec.ts` as one `test.describe.serial` group per width (design D6), with the auto-approved row (Maria Santos or Rafael Gomez), then the decision record, then the replay. Verify that these pass:
  - browser-journeys › "Each outcome at desktop width" (`@desktop-only`) and "Each outcome at phone width" (`@phone-only`). Both outcome Scenarios are covered across both files, and the report maps each to both.
  - browser-journeys › "Decision record with simulated labels" and "Replay check matches" (both widths)
  - browser-journeys › "Decision record at phone width" (`@phone-only`)

## 7. Authorization, duplicates and self-checks [web-e2e]

- [x] 7.1 Write `journeys/unauthorized.spec.ts`, using a separate context for each role. Verify that these pass at both widths:
  - browser-journeys › "Approver has no way to start an application"
  - browser-journeys › "Approver opens the new application page by its address" and "Loan operations opens the new application page by its address"
  - browser-journeys › "Approver opens a case outside her view by its address" (Paolo Tan creates the Ramon Cruz case in the same test)
  - browser-journeys › "Signed-out browser opens a console page"
- [x] 7.2 Write `journeys/duplicates.spec.ts`. Verify that these pass:
  - browser-journeys › "Double click on submit" (both widths, Ramon Cruz; the count rises by exactly one)
  - browser-journeys › "Second application for an applicant with an open one" (`@desktop-only`, Nico Villareal)
- [x] 7.3 Write `selfcheck/fresh-stack.selfcheck.ts`, `selfcheck/evidence.selfcheck.ts` and `scripts/check-evidence.mjs` (design D4 and D8):
  - The fresh-stack self-check, on a stack that already holds applications, expects `assertFreshStack` to fail with the reset command, and the case count to stay unchanged.
  - The evidence self-check has a deliberately failing journey on the sign-in page (no password typed) and a passing journey.
  - It also has a deliberately failing sign-in journey (trace off, Ella Reyes) that asserts the password field is `type="password"` before it fails.

  Verify, after the full run in 8.1, with `pnpm --filter @whitebank-lending-mvp/e2e selfcheck`:
  - browser-journeys › "Stack holds applications from an earlier run"
  - browser-journeys › "Failing journey keeps a trace and a screenshot": the script finds both for the failing journey, the report names them, and the passing journey has neither
  - browser-journeys › "Kept evidence holds no password": a screenshot and no trace for the sign-in failure, and zero password matches in any `trace.zip`, with only the count printed

  The script exits 0 only when every check holds. It fails closed (design D8) on a missing report, an unplanned failure or skip, or a setup failure.

- [x] 7.4 [implementer] Fix the review findings in the harness. Use design D8 as amended, and the reviewer's and security-reviewer's reports of 2026-11-28.
  - **`helpers/sign-in.ts`:** set the password with no titled fill step, then leave no password on a page that stays on `/sign-in`.
  - **`harness/fresh-stack.ts`:** tell an invalid session, a case list that didn't load, and a list with cases apart, and keep `{ cause }`. Only the last gets the reset message.
  - **`harness/preflight.ts`:**
    - refuse an address with credentials or a protocol other than http(s)
    - word the shared deadline correctly
    - never echo credentials
  - **`fixtures.ts`:** a clear error when a user has no saved session.
  - **`helpers/evidence.ts`:** do nothing unless `E2E_KEY_STEPS=1`.
  - **`.dockerignore`:** add the three paths.
  - **README:** the stop command, the session lifetime for `selfcheck`, the `E2E_KEY_STEPS` flag, the full D9 steps, and the evidence rules.
  - **The reviewer's nits** in harness and helper files.

  Verify:
  - `test`, `lint` and `typecheck` pass.
  - `journeys/sign-in.spec.ts` still passes on the current stack (`--no-deps`, at least 60 s after the last sign-in).
  - `playwright-report/adhoc` or `e2e`, decoded, holds no `Fill "` step with the password, printing only counts.
- [x] 7.5 [web-e2e] Update the tests for the amended Scenarios.
  - **`scripts/check-evidence.mjs`:**
    - take a mode (`selfcheck` by default, or `e2e`)
    - search every kept file of that mode for the password: the output folder including `error-context.md`, the JSON report, and the decoded HTML report
    - in `e2e` mode, also confirm the run kept no key-step screenshot unless `E2E_KEY_STEPS=1`
  - **Self-check (b):** clear the Password field before it fails on purpose.
  - **`harness/preflight.harness.ts`:** cases for an address with credentials (the message holds neither the user nor the password) and for `file://localhost`.
  - **A test for "Key-step screenshots only on request"** using a repeatable Ramon Cruz journey: run it once without the flag (no screenshot kept) and once with `E2E_KEY_STEPS=1` (named screenshots kept). The test may live in `selfcheck/`.
  - **`openCaseList(page)`** where the journeys count cases, if the implementer adds it.

  Verify: `test`, `lint` and `typecheck` pass, and the key-step test passes both ways on the current stack.

## 8. Full run, workspace and report [web-e2e, then implementer]

- [x] 8.1 [web-e2e] Full run on a freshly reset e2e stack (ask before the reset, as in 4.1): `pnpm --filter @whitebank-lending-mvp/e2e e2e`. Verify browser-journeys › "Suite passes on a freshly seeded stack": both projects pass and the run exits 0. If anything fails, record the trace and screenshot paths under `test-results/e2e/` before running anything else. Then run `node apps/e2e/scripts/check-evidence.mjs e2e`, which proves "Kept evidence holds no password" for a full run that includes signing in. Then run task 7.3's self-check on the same stack.
- [x] 8.2 [implementer] Run `TEST_DB_NAME=whitebank_test_aim10 pnpm turbo run lint typecheck test build` (design D10). Verify:
  - local-stack › "Root tasks pass": all green, with all nine workspaces in turbo's task summary.
  - local-stack › "Root tests do not run the browser journeys": stop no stack for this. Run `pnpm --filter @whitebank-lending-mvp/e2e test` with `E2E_BACKOFFICE_URL=http://localhost:3999` and `PLAYWRIGHT_BROWSERS_PATH` pointed at an empty folder. It still passes, which shows `test` needs neither the stack nor a browser.
  - `git status` shows changes only in the files the proposal's Impact table lists.
  - The report says that "Root tests do not run the browser journeys" is shown at package level here, and that "Root tasks pass" covers the root command.
- [x] 8.3 Stop for review and report:
  - each Scenario: pass, fail or flaky, with the command to rerun it
  - failures with their trace and screenshot paths
  - flaky steps (reruns up to 2 times only)
  - the missing-test-ids list, with the file each id belongs in and the lane that owns it
  - Scenarios not covered, and why

## 9. Review fixes (spec review and code review, 2026-11-28)

- [x] 9.1 [implementer] Fix the helpers, config and docs.
  - **`helpers/application.ts`:**
    - drop the refill retry: wait for one user-visible sign the form is ready, fill once, assert once (design D7)
    - split it into `selectApplicant`, `fillAmounts`, `giveConsents` and `expectFormHolds`
    - name the timeouts
    - export `CONSENTS` and `FORM_LABELS`
  - **Viewports:** one viewports module shared by the config and the journeys (`PHONE_WIDTH`).
  - **`helpers/layout.ts`:** add `expectWithinViewportWidth`.
  - **Case-page and decision-record helpers:** use roles where they exist, reuse `afterHeading`, export `escapeRegExp`, and keep one form of `decisionSummary`.
  - **`helpers/evidence.ts`:** throw when there is no viewport, and export `EVIDENCE_DIR`.
  - **`helpers/sign-in.ts`:** export `typePassword`.
  - **`fixtures/applicants.ts`:** pick the Ramon Cruz inputs per project.
  - **`harness/fresh-stack.ts`:** the session message names no user.
  - **The config:** an `E2E_RUN` mode for the spawned harness runs.
  - **README:** the single-journey example doesn't use `E2E_RUN=e2e`.

  Verify: `test`, `lint` and `typecheck` pass.
- [x] 9.2 [web-e2e] Fix the tests.
  - **Harness tests**, for the Scenarios' suite-level clauses: "Non-loopback console address refused", "Console not running", stops before any journey, non-zero exit.
    - A run of the config with a non-loopback address is refused.
    - `desktop` and `phone` depend on the setup chain.
    - A spawned run against a dead console port fails in `setup-preflight`, with no journey run.
  - **`check-evidence.mjs`:**
    - `e2e` mode requires a full run: every project, the `setup-auth` tests, and the sign-in journeys at both widths
    - search `playwright-report/<mode>/` recursively, including `data/`
    - add the form-encoded and base64 forms of the password
    - split it into one function per check, with no module state and no nested ternaries
  - **Self-checks:**
    - (a) through `as(paolo)`
    - (b) types with `typePassword` and asserts the field held a value before clearing it
    - the fresh-stack self-check also asserts "The stack must be freshly seeded"
    - key-steps asserts the outcome heading exactly
  - **Journeys:**
    - full rendered text instead of the partial matches
    - the double-click and out-of-limit counts re-checked after reopening the list
    - the signed-out check covers the phone list
    - the shared labels, viewport and `escapeRegExp`
    - `requireCaseUrl`, `expectNoApplicantNames`, and the per-project Ramon Cruz inputs

  Verify: `test`, `lint` and `typecheck` pass, and the repeatable journeys pass with `--no-deps` on the current stack.
- [x] 9.3 [product-analyst] In AIM-10's block: set "Status" to the form other in-progress items use, and fold the "Parts:" line into the "Change:" line the way AIM-7/8 records its split.
- [x] 9.4 Reset the e2e stack (ask first), then rerun 8.1 and the self-check. Rerun the workspace check, then a fresh spec review and code review. Done 2026-11-28:
  - 52 of 52, and every evidence and self-check passes.
  - The workspace is green.
  - Both reviews have no blocking findings. Their non-blocking items are group 10.

## 10. Last review round (non-blocking items, product owner: fix all, rerun once)

- [x] 10.1 [implementer] Helpers, config and README.
  - **Hydration wait:** `expect.poll` on `applicationForm(page)` with a message saying the form never hydrated, and a corrected comment: the marker is set when React hydrates the node in render.
  - **Structural selectors into helpers:**
    - a history-time helper replacing `item.locator('time')` in `scored-case.spec.ts`
    - the `items.locator('span')` comment and code agree
    - `getByRole('option')` in `application.ts`
    - row roles in `fresh-stack.ts`
  - **Case list:** export `CASE_LIST_NAME` from `helpers/cases.ts`, and count cases one way everywhere.
  - **New helpers:** `readCaseReference(page)`, one "read the case list twice" helper, and `expectEachOnScreen(locators)`.
  - **Run-mode logic:** move the `E2E_RUN` logic from `playwright.config.ts` into a linted module.
  - **README:** run `node scripts/check-evidence.mjs e2e` after a full run, and point at `openspec/specs/browser-journeys/spec.md`, noting the change folder until archive.

  Verify: `build`, `test`, `lint` and `typecheck` pass. Report each export change.
- [x] 10.2 [web-e2e] Evidence script and harness tests.
  - **`check-evidence.mjs`:**
    - `e2e` mode requires every `journeys/*.spec.ts` file on disk in `desktop` or `phone`, so a run filtered to one file fails
    - split `checkSelfcheck`
    - boolean names as questions
    - a "kept in step with `helpers/evidence.ts`" note on `EVIDENCE_DIR`
    - shifted base64 needles
  - **`preflight.harness.ts`:**
    - timeouts that fit two spawns
    - check the exit code and stderr before parsing the JSON
    - try/finally cleanup
    - a dead port found by binding port 0, not a fixed 3999
    - a named buffer constant
    - no nested ternary
    - assert which file `setup-preflight`, `setup-auth` and `setup` run

  Verify: `test`, `lint` and `typecheck` pass. A filtered `e2e` report copy (sign-in only) fails the full-run check. The last full report still passes.
- [x] 10.3 [web-e2e] Journeys and self-checks use the helpers from 10.1: `CASE_LIST_NAME`, `readCaseReference`, the read-twice helper, `expectEachOnScreen`, the history-time helper, and `DESKTOP_VIEWPORT` in key-steps. Verify: lint and typecheck pass, and the repeatable journeys pass with `--no-deps` under `E2E_RUN=probe`.
- [x] 10.4 [product-analyst, documenter] Records.
  - **Product-analyst:**
    - settle the Playwright open point in `docs/product/mvp-definition.md`
    - add a `docs/product/decisions.md` entry: F1 and F2 through acceptance stay in AIM-10 part 2 (2026-11-28)
  - **Documenter:** write the AIM-10 entry in `docs/ai-evidence/log.md` in the existing entries' format, with the task, context, output, verification and corrections. Leave the product owner's ownership check to them.

  Verify: diffs touch only those entries.
- [x] 10.5 Reset the e2e stack (ask first), then:
  - the full run and `check-evidence.mjs e2e`
  - the self-check
  - the workspace check
  - one confirming review, covering the code and the spec together

## 11. Third code review (2026-11-28, product owner: fix all six)

No journey runs in this group: slice 3's stack owns ports 3000–3002, and the e2e stack is stopped. Verify with `test`, `lint` and `typecheck`. The full rerun comes after the rebase onto main (follow-up).

- [x] 11.1 [implementer] Fix the harness and helpers.
  - **`harness/preflight.ts`:**
    - `waitForStack` names the last outcome ("No 200 from <address> within N ms (last: HTTP 503)" or the connection error) and keeps the cause
    - extract `answersOnce` so nesting is ≤ 2
  - **`helpers/sign-in.ts`:**
    - extract `clearPasswordIfStillShown` so nesting is ≤ 2
    - `consoleUrl`'s parameter becomes `consoleName`
  - **Saved-session users:** export `SAVED_SESSION_USERS` from `helpers/users.ts`, use it in `setup/auth.setup.ts`, and build the `fixtures.ts` message from it.
  - **README:** `unzip` is needed by `selfcheck` and `check-evidence.mjs`.
- [x] 11.2 [web-e2e] Fix the tests and the evidence script.
  - **`scripts/check-evidence.mjs`:**
    - add `// @ts-check` and fix the three typedefs it exposes
    - extract `countOccurrences` so nesting is ≤ 2
    - mark its saved-session list "kept in step" with `helpers/users.ts`
  - **`harness/preflight.harness.ts`:** assert the new `waitForStack` wording, including the last status.
  - **`journeys/sign-in.spec.ts`:** use `SAVED_SESSION_USERS`.
- [x] 11.3 [human, then web-e2e] After the human commits and rebases onto main (`2e82a62`, AIM-25), reset the e2e stack (ask first), then rerun:
  - the full `e2e` run and `check-evidence.mjs e2e`
  - `selfcheck`
  - the workspace check (`TEST_DB_NAME=whitebank_test_aim10`)

  Verify: everything passes on the rebased tree. Update the run numbers in the AIM-10 entry of `docs/ai-evidence/log.md`, and the base `098e444` named in proposal.md.

## Workflow follow-up

- Hand the CI job in design D9 to the human, who adds it to `.github/workflows/ci.yml`.
- **Archive** on the branch (`/opsx:archive`) and check `openspec/specs/browser-journeys/` and `openspec/specs/local-stack/`. Before archiving, check whether slice 4b or AIM-25 also modifies `local-stack`; AIM-25 changes its paths. If one is on `main` first, rebase onto it and merge the two deltas by hand.
- **The solutions-architect** refreshes `docs/architecture/` itself:
  - the AIM-10 row in `09-delivery-view.md`
  - G-28 and G-29, which move to part 2
- **Missing hooks for the frontend-dev:**
  - a form-ready hook in `packages/ui/src/components/application-form.tsx`: keep "Submit application" disabled until hydrated, or set `data-ready` (design D7, as built)
  - any test ids part 1 lists as missing
- **AIM-10 part 2** is a separate change:
  - F1 continues the desktop Maria Santos group through offer and acceptance.
  - F2: Joel Reyes recommended, approved by Rina Aquino within her authority, offer accepted. It includes maker-checker and authority refusals in the browser.
  - Once slice 4b is on `main`: booking with maker-checker, disbursement, a second booking attempt, and failure-and-retry (a simulated bureau outage routed to review, and a core timeout retried with the same key). The outage journeys need the e2e stack started with the fault mode set, which needs its own go-ahead.
