# Browser journeys (`@whitebank-lending-mvp/e2e`)

Playwright journeys for the staff and admin consoles, run in Chromium against a local stack of synthetic data. They reach only the staff console, the admin console and the API's health check, all on the loopback address. The suite imports no workspace package: journeys assert the wording the specs give, not the app's own labels.

Spec: `openspec/specs/browser-journeys/spec.md`. Until the AIM-10 change is archived, it is at `openspec/changes/aim-10-browser-harness/` (with its design, D1 to D10).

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

### Another stack is running

Before starting, stop any other stack with `docker compose stop` in that lane's folder. `stop` keeps that lane's containers and volume. Never use `down -v` on it. The e2e stack uses the same host ports (3000, 3001, 3002, 5433), so both cannot run at once.

## Scripts

Run from the repository root with `pnpm --filter @whitebank-lending-mvp/e2e <script>`.

| Script | Needs |
|---|---|
| `build`, `typecheck` | nothing (`tsc --noEmit`) |
| `lint` | nothing |
| `test` | nothing: no stack, no browser, no database. Runs the `harness` project, which calls the preflight functions directly. |
| `e2e` | the e2e stack and Chromium. Runs the `desktop` (1280 x 800) and `phone` (360 x 800) projects, which pull in `setup`. |
| `selfcheck` | the e2e stack (after a full `e2e` run, within the 30-minute session lifetime, because it reuses Paolo Tan's saved session), Chromium, and `unzip` on PATH. Runs the `selfcheck` project, then `scripts/check-evidence.mjs`. |

After a full `e2e` run, check what it kept (needs `unzip` on PATH; the check searches the `e2e` mode's folders and the reports for the password, and prints only counts):

```
pnpm --filter @whitebank-lending-mvp/e2e exec node scripts/check-evidence.mjs e2e
```

Install Chromium once (only Chromium is used):

```
pnpm --filter @whitebank-lending-mvp/e2e exec playwright install chromium
```

Run one journey (it still runs `setup` first, so the stack must be freshly seeded):

```
pnpm --filter @whitebank-lending-mvp/e2e exec playwright test --project desktop journeys/<file>.spec.ts
```

Without `E2E_RUN` the run uses the mode `adhoc`, so it never empties the `e2e` evidence of a full run.

To list the tests without writing reports, pass `--reporter=list` (the config's HTML and JSON reporters would otherwise write to the mode's folders):

```
pnpm --filter @whitebank-lending-mvp/e2e exec playwright test --list --reporter=list
```

Width-specific journeys carry `@desktop-only` or `@phone-only` in their title. The `phone` project skips `@desktop-only`, and the `desktop` project skips `@phone-only`.

### Projects and order

- `harness`: `harness/**/*.harness.ts`. No browser, no dependency on `setup`.
- `setup`: runs in order, each step a project that depends on the one before: `setup-preflight` (`setup/preflight.setup.ts`: loopback addresses, stack answering, password present), `setup-auth` (`setup/auth.setup.ts`: sign in Paolo Tan, Rina Aquino and Marco Bautista and save their sessions to `apps/e2e/.auth/`), then `setup` (`setup/fresh-stack.setup.ts`: as Paolo Tan, expect an empty case list). Separate projects are used because Playwright orders files inside one project alphabetically. If any step fails, no journey runs.
- `desktop` and `phone`: `journeys/**/*.spec.ts`, both depend on `setup`.
- `selfcheck`: `selfcheck/**/*.selfcheck.ts`, present only when `E2E_SELFCHECK=1`. It does not depend on `setup` (the fresh-stack setup would refuse the used stack) and reuses Paolo Tan's saved session.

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

## Sign-in budget

The API limits sign-ins to 5 per email per 60 s, counted per API process. The journeys stay under it:

| User | Setup | Landing (desktop + phone) | Wrong console | Sign out | Total |
|---|---|---|---|---|---|
| Paolo Tan | 1 | 2 | 1 (admin) | none | 4 |
| Rina Aquino | 1 | 2 | none | none | 3 |
| Marco Bautista | 1 | 2 | none | none | 3 |
| Ben Castro | none | 2 | none | 1 | 3 |
| Ella Reyes | none | 2 | none | none | 2 |
| Leo Santiago | none | 2 | 1 (staff) | none | 3 |

The self-check's failing sign-in uses Ella Reyes, making 3. The wrong-console and sign-out journeys are desktop only for this reason. A stack reset starts a new API process, which clears the limit. When rerunning a single journey by hand, wait 60 seconds between runs.

## Evidence

Each run mode writes to its own folders, so `pnpm test` or `selfcheck` never wipes the evidence of a failing `e2e` run (Playwright empties its output folder at the start of every run):

| Mode | Output and traces | HTML report | JSON report |
|---|---|---|---|
| `harness` (`test`) | `test-results/harness/` | `playwright-report/harness/` | `test-results/harness-results.json` |
| `e2e` | `test-results/e2e/` | `playwright-report/e2e/` | `test-results/e2e-results.json` |
| `selfcheck` | `test-results/selfcheck/` | `playwright-report/selfcheck/` | `test-results/selfcheck-results.json` |

The JSON report sits beside the output folder, not inside it, so it is not wiped at the start of a run. A run with no `E2E_RUN` uses the mode `adhoc`, and runs spawned by harness self-tests use `probe`. All of these folders, and `apps/e2e/.auth/`, are git-ignored.

Traces and screenshots are kept only for a failing journey (`retain-on-failure`, `only-on-failure`); video is off. Key-step screenshots of passing journeys are kept only when a run sets `E2E_KEY_STEPS=1`, in `apps/e2e/test-results/evidence/`, named after the step and the width. That folder sits beside the mode folders, so a later run does not wipe it. No key-step screenshot is taken while a typed password is on the page.

### No password in any kept file

Turning traces off is not enough, so three things together keep the demo password out:

- **No traces of password steps.** `auth.setup.ts`, the sign-in journeys and the self-check's sign-in set `trace: 'off'`.
- **No titled fill step.** Playwright titles a `fill` step `Fill "<value>"` and the HTML report keeps it even for passing tests. So `signIn` sets the password through `locator.evaluate`, with the native value setter and an `input` event, whose step title shows no arguments.
- **No password left on a failing page.** On any failure Playwright writes an accessibility snapshot of the page, input values included, to `error-context.md`, whatever the trace setting. So `signIn` waits until the page leaves `/sign-in` or shows an alert, and if it is still on `/sign-in` it clears the Password field before any assertion can fail. The self-check's deliberate sign-in failure clears it too.

Password inputs are `type="password"`, so any screenshot shows them masked. `scripts/check-evidence.mjs` searches every kept file of a run for the password (the output folder, the JSON report and the decoded HTML report) and prints only counts.

What else a kept trace may hold:

- A session cookie. Traces of other journeys can hold it in request headers. It is a 30-minute token for a local stack of synthetic data, in ignored folders, and with `JWT_SECRET` unset in `.env.example` each API process signs with a random key, so a captured cookie dies when that stack restarts. CI artifacts are kept for 7 days.
- Synthetic data only, from the seed and the fixtures.

`.dockerignore` excludes `apps/e2e/.auth`, `**/test-results` and `**/playwright-report`, so `up --build` never sends saved sessions or reports to the Docker daemon.

## Pipeline (recommended, added by the human)

Add a job `e2e` to `.github/workflows/ci.yml` that runs after the existing build job:

1. Check out, set up pnpm and Node 22, and run `pnpm install --frozen-lockfile`.
2. `docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml up --build -d --wait`
3. `pnpm --filter @whitebank-lending-mvp/e2e exec playwright install --with-deps chromium`
4. `pnpm --filter @whitebank-lending-mvp/e2e e2e`
5. On failure only, upload `apps/e2e/playwright-report` and `apps/e2e/test-results` as an artifact kept for 7 days.
6. Always run `docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml down -v`.
