# Browser journeys (`@whitebank-lending-mvp/e2e`)

Playwright journeys for the staff and admin consoles, run in Chromium against a local stack of synthetic data. They reach only the staff console, the admin console and the API's health check, all on the loopback address. The suite imports no workspace package: journeys assert the wording the specs give, not the app's own labels.

Spec: `openspec/specs/browser-journeys/spec.md`, plus the part 2 change `openspec/changes/aim-10-loan-journeys/` (its deltas and design D1 to D12) until that change is archived. Part 1's design is in `openspec/changes/archive/2026-11-28-aim-10-browser-harness/` (D1 to D10).

## The e2e stack

The e2e stack is the same `compose.yaml` with its own project name (`whitebank-lending-e2e`) and API image tag, from `apps/e2e/compose.e2e.yaml`. It has its own database volume, so resetting it never touches another stack's data. Run these from the repository root.

Start, on an empty volume:

```
docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml up --build -d --wait
```

Reset before a rerun:

```
docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml down -v
```

Then start again. To stop the e2e stack without removing its data:

```
docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml stop
```

A rerun without a reset fails at the fresh-stack check, by design: the journeys need a stack that holds no applications.

### Pinned simulation settings

`compose.e2e.yaml` sets these on the `api` service, for the e2e project only (AIM-10 part 2, design D6):

| Variable | Value |
|---|---|
| `SIM_CONTROLS_ENABLED` | `true` |
| `SIM_CREDIT_BUREAU_MODE`, `SIM_KYC_AML_MODE`, `SIM_E_SIGNATURE_MODE`, `SIM_CORE_BANKING_MODE`, `SIM_DISBURSEMENT_MODE` | `normal` |
| `SIM_SERVICE_TIMEOUT_MS` | `3000` (the Compose default) |

`compose.yaml` passes the shell's values through. Without the pin, a shell that exports `SIM_CONTROLS_ENABLED=false` would give a stack where the failure journeys cannot switch a mode, and a shell that exports a fault mode would start a stack where every journey meets a fault. Compose merges `environment` by key, so the pin wins for this project and `compose.yaml` and every other stack behave as before. Production still refuses to start with the controls on (simulated-service-modes).

To see what the e2e project resolves to, print only these keys (the full config can hold secrets, so never print it whole):

```
docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml config --format json | jq '.services.api.environment | {SIM_CONTROLS_ENABLED, SIM_CREDIT_BUREAU_MODE, SIM_KYC_AML_MODE, SIM_E_SIGNATURE_MODE, SIM_CORE_BANKING_MODE, SIM_DISBURSEMENT_MODE, SIM_SERVICE_TIMEOUT_MS}'
```

`config` only reads: it starts and stops nothing.

### Another stack is running

Before starting, stop any other stack with `docker compose stop` in that lane's folder. `stop` keeps that lane's containers and volume. Never use `down -v` on it. The e2e stack uses the same host ports (3000, 3001, 3002, 5433), so both cannot run at once.

**Known limitation.** The suite can't tell which stack answers on those ports. If a freshly reset default stack (`whitebank-lending`) is up instead of the e2e stack, the suite passes its checks and runs against it. It then switches that stack's simulated fault modes and writes its append-only records. Every worktree's e2e project also has the same name, so don't run the e2e suite from two worktrees at once. Check `docker compose ls` before a run. A follow-up will give the e2e stack its own ports.

## Scripts

Run from the repository root with `pnpm --filter @whitebank-lending-mvp/e2e <script>`.

| Script | Needs |
|---|---|
| `build`, `typecheck` | nothing (`tsc --noEmit`) |
| `lint` | nothing |
| `test` | nothing: no stack, no browser, no database. Runs the `harness` project: the preflight functions, called directly, and the key-step screenshot names, read from the journeys' source. |
| `e2e` | the e2e stack and Chromium. Runs the `desktop` (1280 x 800) and `phone` (360 x 800) projects, which pull in `setup`. |
| `selfcheck` | the e2e stack (after a full `e2e` run, within the 30-minute session lifetime, because it reuses the saved sessions of Paolo Tan and, for the fault-reset tests, Leo Santiago), Chromium, and `unzip` on PATH. Runs the `selfcheck` project, then `scripts/check-evidence.mjs`. |

After a full `e2e` run, check what it kept (needs `unzip` on PATH; the check searches the `e2e` mode's folders and the reports for the password, and prints only counts):

```
pnpm --filter @whitebank-lending-mvp/e2e exec node scripts/check-evidence.mjs e2e
```

After a run that set `E2E_KEY_STEPS=1`, run the check with the same variable. Without it, the check fails on the key-step files, by design:

```
E2E_KEY_STEPS=1 pnpm --filter @whitebank-lending-mvp/e2e exec node scripts/check-evidence.mjs e2e
```

The check also fails a partial run (a single journey, a filtered run or `--no-deps`): a full run needs all five projects, all six saved sessions, the sign-in journeys at both widths, and a `desktop` or `phone` test from every `journeys/*.spec.ts` file.

Install Chromium once (only Chromium is used):

```
pnpm --filter @whitebank-lending-mvp/e2e exec playwright install chromium
```

Run one journey (it still runs `setup` first, so the stack must be freshly seeded):

```
pnpm --filter @whitebank-lending-mvp/e2e exec playwright test --project=desktop journeys/<file>.spec.ts
```

Use `--project=` with the `=`: this Playwright version reads a bare `--project desktop journeys/<file>.spec.ts` as a list of projects. For the phone width, use `--project=phone`.

Without `E2E_RUN` the run uses the mode `adhoc`, so it never empties the `e2e` evidence of a full run.

To list the tests without writing reports, pass `--reporter=list` (the config's HTML and JSON reporters would otherwise write to the mode's folders):

```
pnpm --filter @whitebank-lending-mvp/e2e exec playwright test --list --reporter=list
```

Width-specific journeys carry `@desktop-only` or `@phone-only` in their title. The `phone` project skips `@desktop-only`, and the `desktop` project skips `@phone-only`.

### Projects and order

- `harness`: `harness/**/*.harness.ts`. No browser, no dependency on `setup`.
- `setup`: runs in order, each step a project that depends on the one before: `setup-preflight` (`setup/preflight.setup.ts`: loopback addresses, stack answering, password present), `setup-auth` (`setup/auth.setup.ts`: sign in each of the six seeded users once and save their sessions to `apps/e2e/.auth/`, see "Saved sessions"), then `setup` (`setup/fresh-stack.setup.ts`: as Paolo Tan, expect an empty case list). Separate projects are used because Playwright orders files inside one project alphabetically. If any step fails, no journey runs.
- `desktop` and `phone`: `journeys/**/*.spec.ts`, both depend on `setup`.
- `selfcheck`: `selfcheck/**/*.selfcheck.ts`, present only when `E2E_SELFCHECK=1`. It does not depend on `setup` (the fresh-stack setup would refuse the used stack). It reuses the saved sessions of Paolo Tan and Leo Santiago, and signs in Ella Reyes once for its deliberate sign-in failure. Its seven planned tests are the fresh-stack check, the passing journey (c), the key-step check, three deliberate failures (a), (b) and (d), and the fault-reset check (e).

There is no Playwright `globalSetup`, so `pnpm test` never needs the stack. Runs use one worker, no parallelism and no retries. The `expect` timeout is 15 s and the test timeout is 60 s.

## Environment variables

| Variable | Default | Use |
|---|---|---|
| `E2E_BACKOFFICE_URL` | `http://localhost:3001` | staff console |
| `E2E_ADMIN_URL` | `http://localhost:3002` | admin console |
| `E2E_API_URL` | `http://localhost:3000` | the API's health check only |
| `E2E_STACK_WAIT_MS` | `15000` | how long setup waits for the API and both consoles to answer, shared by all three; a positive whole number. The harness's spawned run sets a short value so it never depends on the default. |
| `SEED_DEMO_PASSWORD` | from the repository's `.env.example` | the seeded users' password. Never printed. |
| `E2E_RUN` | set by each script; `adhoc` when unset | `harness`, `e2e`, `selfcheck`, `adhoc` or `probe`: picks the output folders. `probe` is used by harness self-tests that spawn Playwright, so they never empty the `adhoc` or `e2e` folders. |
| `E2E_SELFCHECK` | unset | `1` adds the `selfcheck` project |
| `E2E_KEY_STEPS` | unset | `1` keeps named key-step screenshots of passing journeys in `apps/e2e/test-results/evidence/` (for the AIM-22 evidence or the AIM-23 video). Without it, no key-step screenshot is taken. |

Every address must be on `localhost`, `127.0.0.1` or `[::1]`. Any other host stops the run before a browser starts.

## Saved sessions

`setup-auth` signs in all six seeded users once each (`SAVED_SESSION_USERS` in `helpers/users.ts`) and saves each session to `apps/e2e/.auth/<key>.json` (git-ignored): Paolo Tan, Rina Aquino, Ben Castro, Marco Bautista, Ella Reyes and Leo Santiago. A journey opens a role's own browser context with that session through the `as(user)` fixture, so it never signs in again.

A saved session is a stateless 30-minute token (`SESSION_TTL_MINUTES`). Signing out only clears the cookie of the context that signs out, with no revocation (ADR-002), so the sign-out test in `sign-in.spec.ts` (desktop) leaves Ben Castro's saved session valid. Sessions are made when setup starts, so a full run must finish within 25 minutes (see "Run time").

## Sign-in budget

The API limits sign-ins to 5 per email per 60 s, counted per API process. The journeys stay under it (design D5):

| User | Setup | First page (desktop + phone) | Wrong console | Sign out | Total |
|---|---|---|---|---|---|
| Paolo Tan | 1 | 2 | 1 (admin) | none | 4 (`back-and-sign-in` uses the saved session) |
| Rina Aquino | 1 | 2 | none | none | 4 (1 in `back-and-sign-in`, desktop only) |
| Marco Bautista | 1 | 2 | none | none | 3 |
| Ben Castro | 1 | 2 | none | 1 | 4 (`back-and-sign-in` signs out with the saved session, no new sign-in) |
| Ella Reyes | 1 | 2 | none | none | 3 (+1 in `selfcheck`, a separate run) |
| Leo Santiago | 1 | 2 | 1 (staff) | none | 4 |

The self-check's failing sign-in uses Ella Reyes. The wrong-console and sign-out journeys are desktop only for this reason. A stack reset starts a new API process, which clears the limit. When rerunning a single journey by hand, wait 60 seconds between runs.

Admin console mode changes have their own limit: 10 per minute per administrator (see "Failure journeys").

## Journey order and applicants

Playwright runs one worker and each file's tests in declaration order. Files run in alphabetical order, except that a file with its own worker-level `test.use` option may be scheduled after the others: Playwright groups tests by their worker-level options. In the observed full run, `sign-in.spec.ts` ran last in each project, because it sets `test.use({ trace: 'off' })`; it takes no applicant, so the timeline does not depend on it. **Rule:** don't add a worker-level `test.use` option (`trace`, `storageState`, `viewport` and the like) to `scored-case`, `referred-case`, `simulated-failures`, `unhappy-paths` or `duplicates`, because a file that moves breaks the applicant timeline below, which depends on those files running in this order. Each width has its own applicants, and an open application blocks a second one for the same applicant, so a journey that needs an applicant whose first case must close first runs in a file that sorts after the journey that closes it (design D2). The applicant timeline (F1 is the auto-approved case, F2 the referred case, C1 the booking timeout and safe retry, C2 the bureau outage, D1 the recommendation above the approver's authority, D2 the decline recommendation):

```
desktop                                            phone
capture       Ramon (closed)                       capture       Ramon (closed)
duplicates    Ramon; Nico REFERRED (open)          duplicates    Ramon
outcomes      Ramon                                outcomes      Ramon
referred-case Joel: referred -> F2 -> DISBURSED     referred-case Liza: referred -> F2 -> DISBURSED
scored-case   Maria: auto-approved, record,        scored-case   Rafael: auto-approved, record,
              replay -> F1 -> DISBURSED                          replay -> F1 -> DISBURSED
simulated-    Maria #2: C1 -> DISBURSED            simulated-    admin page at 360 px (read only)
failures      Maria #3: C2 -> REFERRED (open)      failures
unauthorized  Ramon; Marco refused                 unauthorized  Ramon; Marco refused
unhappy-paths Nico: decline recommended            unhappy-paths Rafael #2: 500k -> RECOMMENDED
sign-in       (no applicant; runs last)            sign-in       (no applicant; runs last)
```

The files in `journeys/` are `admin-read-only` (AIM-35: Leo Santiago's Users and roles and Credit policy pages and the admin navigation, read only, at both widths; saved session, no sign-in, no applicant), `back-and-sign-in` (desktop only: Back and the sign-in page; no applicant), `capture`, `case-tabs` (the case page tabs; Ramon Cruz only, no sign-in beyond the saved Paolo Tan session), `duplicates`, `older-cases` (desktop only; creates no case, see below), `outcomes` (Ramon Cruz only), `referred-case` (F2), `scored-case` (F1), `sign-in`, `simulated-failures` (C1, C2 and the phone page), `unauthorized` and `unhappy-paths` (D1, D2). The table gives each file's applicants in the order they run.

`older-cases` ("Older cases in the browser", AIM-34) takes no applicant and creates no case: as Paolo Tan, at 1280 px, it counts the cases across the list's pages and asserts "Show older cases" is there exactly when the stack holds more than 20, then follows it, expects "Back to newest", and follows that back to the newest 20. It never skips. It needs the cases the other journeys create, so it sets `test.use({ trace: 'retain-on-failure' })` (the config's own value) only to be scheduled after the other files, like `sign-in.spec.ts`; on a stack with 20 cases or fewer it asserts the one-page state instead. The case list helpers (`helpers/cases.ts`, `helpers/booking-failure.ts`) and the fresh-stack checks read the list across its pages by following "Show older cases" until it is gone, since the suite itself reaches more than 20 cases.

The timeline leaves out the files that take no applicant from F1 to D2: `admin-read-only` (both widths), and `back-and-sign-in` and `older-cases` (desktop only). `case-tabs` (both widths) creates its own case for Ramon Cruz, whose applications are auto-declined and so are not open, so it does not wait for the other files either.

Within a file, a case's steps form a `test.describe.serial` group: if one step fails, the later steps are skipped rather than run on the wrong state. A journey that continues another file's case finds its applicant on the case list and checks the expected state first. If the check fails, it stops with a message naming the journey that should have left the case that way, and never works around the state. Fix the earlier failure first.

## Failure journeys

The failure journeys switch a simulated service's mode as Leo Santiago through the admin console, never through the API (the browser suite only talks to the consoles). Modes apply to the whole stack, so:

- **Every failure journey resets every mode.** The group's `afterAll` opens the admin console with Leo's saved session and sets every service that is not "Normal" back to `normal` (no confirmation needed), and each mode switch runs inside `restoreNormalIfStepFails`, which restores the service on a failed step and rethrows the step's own error (see below). A failure in one journey therefore cannot change the outcome of another (design D4).
- **Mode changes are limited to 10 per minute per administrator.** The desktop failure file makes at most 4 changes, plus a reset only for a service left non-normal.
- An aborted run (Ctrl-C) can leave a mode set. Reset the stack before the next run (see "The e2e stack"): a restart resets every mode, and the fresh-stack check refuses a used stack anyway.

`helpers/simulation.ts` holds the mode steps (`setMode`, `expectAllNormal`, `restoreNormalIfStepFails`, `resetAllToNormal`). `journeys/simulated-failures.spec.ts` registers `resetAllToNormal` in its group's `test.afterAll`, which opens the admin console in a fresh context with Leo Santiago's saved session, sets each service that is not "Normal" back to "Normal" (one mode change each, none for a service already normal) and asserts that every service reads "Normal" with no warning. Each switch also runs inside `restoreNormalIfStepFails`: if the step throws, the service is set back to "Normal" and the step's own error is rethrown (a restore that fails is added to the test's annotations as `mode-restore-failed`, never masks the error, and the `afterAll` reset still runs). So a failed step does not leave the next test on a faulty service. The one deliberate carry-over is core banking after "Timeout after commit", which stays switched until the retry step switches it back. The desktop failure file makes 4 mode changes (core banking to "Timeout after commit" and back, the credit bureau to "Outage" and back), and the `selfcheck` project's fault-reset test makes 2 (one switch, one reset), in a separate run. The API allows 10 changes per minute per administrator (a refused one answers 429, and the card says the change was not made), so a journey that switches more must stay under 10 in any 60 seconds. The phone group only reads the simulated services page and switches nothing. `selfcheck` runs a deliberately failing step with core banking switched, then asserts that the admin console shows every service "Normal" (`selfcheck/fault-reset.selfcheck.ts`, listed as planned in `scripts/check-evidence.mjs`).

## Run time

A full `e2e` run must finish within 25 minutes, because the saved sessions live 30 minutes from the start of setup (design D10). The measured full run (task 7.3 of the change) took about 1.5 minutes: 95 tests in 82 seconds. If a run takes longer, do not raise `SESSION_TTL_MINUTES` yourself: the fallback (60 minutes in the e2e override only) needs the product owner's yes and the security-reviewer.

## Evidence

Each run mode writes to its own folders, so `pnpm test` or `selfcheck` never wipes the evidence of a failing `e2e` run (Playwright empties its output folder at the start of every run):

| Mode | Output and traces | HTML report | JSON report |
|---|---|---|---|
| `harness` (`test`) | `test-results/harness/` | `playwright-report/harness/` | `test-results/harness-results.json` |
| `e2e` | `test-results/e2e/` | `playwright-report/e2e/` | `test-results/e2e-results.json` |
| `selfcheck` | `test-results/selfcheck/` | `playwright-report/selfcheck/` | `test-results/selfcheck-results.json` |

The JSON report sits beside the output folder, not inside it, so it is not wiped at the start of a run. A run with no `E2E_RUN` uses the mode `adhoc`, and runs spawned by harness self-tests use `probe`. All of these folders, and `apps/e2e/.auth/`, are git-ignored.

Traces and screenshots are kept only for a failing journey (`retain-on-failure`, `only-on-failure`); video is off. Key-step screenshots of passing journeys are kept only when a run sets `E2E_KEY_STEPS=1`, in `apps/e2e/test-results/evidence/`, as `<part>-<step>-<flow>-<what>-<applicant>-<width>.png` (for example `1-01-f1-auto-approved-maria-santos-1280.png`). The part is 1 for F1, 2 for F2, 3 for a failure or retry and 4 for the records, and the step numbers run per applicant, so the files sort in the video's order. Part 1's other screenshots (capture, duplicates, outcomes, unauthorized) have no numeric prefix and sort after part 4. `harness/evidence-names.harness.ts` checks that order from the journeys' source, without a stack. That folder sits beside the mode folders, so a later run does not wipe it. No key-step screenshot is taken while a typed password is on the page.

### No password in any kept file

Turning traces off is not enough, so three things together keep the demo password out:

- **No traces of password steps.** `auth.setup.ts`, the sign-in journeys and the self-check's sign-in set `trace: 'off'`.
- **No titled fill step.** Playwright titles a `fill` step `Fill "<value>"` and the HTML report keeps it even for passing tests. So `signIn` sets the password through `locator.evaluate`, with the native value setter and an `input` event, whose step title shows no arguments.
- **No password left on a failing page.** On any failure Playwright writes an accessibility snapshot of the page, input values included, to `error-context.md`, whatever the trace setting. So `signIn` waits until the page leaves `/sign-in` or shows an alert, and if it is still on `/sign-in` it clears the Password field before any assertion can fail. The self-check's deliberate sign-in failure clears it too.

Password inputs are `type="password"`, so any screenshot shows them masked. `scripts/check-evidence.mjs` searches every kept file of a run for the password (the output folder, the JSON report and the decoded HTML report) and prints only counts.

What else a kept trace may hold:

- A session cookie. Traces of other journeys can hold it in request headers. It is a 30-minute token for a local stack of synthetic data, in ignored folders, and with `JWT_SECRET` unset in `.env.example` each API process signs with a random key, so a captured cookie dies when that stack restarts. The e2e workflow's artifact is kept for 14 days (see "Pipeline").
- The tenant administrator's session. `apps/e2e/.auth/leo-santiago.json`, and the traces of a failing failure journey or of the fault-reset self-check, hold Leo Santiago's session cookie, which can switch simulated fault modes. Don't share these files or attach them anywhere. The e2e workflow uploads its report and traces on every run, so keep the artifact access private. If you set `JWT_SECRET` in a local `.env`, both local stacks sign with the same key, so a captured cookie stays valid on the other stack until it expires.
- Synthetic data only, from the seed and the fixtures.

`.dockerignore` excludes `apps/e2e/.auth`, `**/test-results` and `**/playwright-report`, so `up --build` never sends saved sessions or reports to the Docker daemon.

## Pipeline

`.github/workflows/e2e.yml` runs the browser journeys in GitHub Actions. It is a separate workflow from `ci.yml`, and it runs only when someone starts it by hand (`workflow_dispatch`). A new run for the same ref cancels the one still running. Its steps, in order:

1. Check out, set up pnpm and Node 22, and run `pnpm install --frozen-lockfile`.
2. Load the synthetic settings of `.env.example` into the job's environment (its `NAME=value` lines only).
3. `pnpm --filter @whitebank-lending-mvp/e2e exec playwright install --with-deps chromium`
4. `docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml up --build -d --wait`
5. `pnpm --filter @whitebank-lending-mvp/e2e e2e` (the `desktop` and `phone` projects)
6. Always upload `apps/e2e/playwright-report/e2e` and `apps/e2e/test-results/e2e` as the artifact `e2e-report`, kept for 14 days.
7. On failure only, print the last 300 lines of the stack's logs.
8. Always run `docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml down -v`.

The uploaded traces of a failing journey can hold Leo Santiago's session cookie (see "What else a kept trace may hold"), so the artifact is for people with access to this repository's runs only.
