# Design: AIM-10 (part 1) Browser test harness and the journeys main supports

## Context

See proposal.md for why. The facts below shape the approach (from the explorer's survey of `main` at 405cb28):

- **Compose stack.** `compose.yaml` publishes the API on 127.0.0.1:3000, the staff console (backoffice) on :3001 and the admin console on :3002, with health checks, after `prepare-database` has migrated and seeded. The project is named `whitebank-lending`, and the API image has the fixed tag `whitebank-lending-api`. Only one stack can run at a time on the development machine, because the ports are fixed. Another lane may be using it.
- **The browser only talks to the consoles.** Server Components and Server Actions call the API from the console server. Sessions are httpOnly cookies, `wb_backoffice_session` and `wb_admin_session`, on the same host.
- **Seeded data.** Six staff users share the demo password `SEED_DEMO_PASSWORD` (`.env.example`, synthetic). There are six applicants. The fixtures give fixed outcomes per applicant: the automated-decision outcome table. Rafael Gomez and Liza Navarro can also be auto-approved when the amount is at most ₱300,000.00 and the incomes match, since score and grade don't depend on the amount.
- **Constraints from the specs.**
  - An open application (anything but AUTO_DECLINED, DECLINED, BOOKED or DISBURSED) blocks another for the same applicant (loan-applications).
  - Sign-in allows 5 attempts per email per 60 s and 60 per address (staff-sign-in).
  - The only reset is `down -v`.
- **Selectors.** There is no `data-testid` anywhere. Every screen the journeys use has accessible roles and labels:
  - sign-in: "Email", "Password", "Sign in", errors in `role=alert`
  - landing: "Signed in as …", "Role …", "Sign out", "Case list", "New application"
  - form: labelled fields, the three consent checkboxes, "Submit application"
  - case page: the section "Decision outcome", the h3 headings of the decision record, "Run replay check", the section "Replay result"
  - "not allowed" view: the h1 "You are not allowed to open this page"
  - case list: a table from 768 px up, and below that a list labelled "Cases, newest first"
- **CI** (`.github/workflows/ci.yml`) runs `pnpm turbo lint typecheck test build` against Postgres. It has no e2e job, and this lane doesn't edit it.

## Goals / Non-Goals

**Goals:**
- A harness that later slices extend by adding journeys, not by changing setup.
- Deterministic runs on one freshly seeded stack, at both widths, in one command.
- No interference with other lanes: their stack, their data, their files.

**Non-Goals:**
- Starting, stopping or resetting Docker from the suite. The human runs those commands.
- API-level role tests through the browser. The browser never calls the API directly, and `apps/api/test/access.e2e-spec.ts` already covers every role against every endpoint.
- Other browsers, visual regression, accessibility audits and load.
- Journeys past the automated decision. They are listed in tasks.md under "Workflow follow-up" as AIM-10 part 2. Booking, disbursement and failure-and-retry are gated on slice 4b reaching `main`. F1 and F2 through offer acceptance stay in part 2 by the product owner's decision.

## Decisions

### D1. A workspace package, `apps/e2e`

`@whitebank-lending-mvp/e2e`, private, with `@playwright/test` as its only dev dependency. Scripts:

| Script | Command | Needs |
|---|---|---|
| `build` | `tsc --noEmit` (as in `packages/ui`) | nothing |
| `test` | `playwright test --project harness` | nothing: no stack, no browser, no database |
| `e2e` | `playwright test --project desktop --project phone` (pulls in `setup`) | the e2e stack and Chromium |
| `selfcheck` | `E2E_SELFCHECK=1 playwright test --project selfcheck; node scripts/check-evidence.mjs` | the e2e stack and Chromium |
| `lint` | `eslint . --max-warnings 0` | nothing |
| `typecheck` | `tsc --noEmit` | nothing |

So `pnpm build`, `lint` and `test` cover all nine workspaces, and `pnpm test` still needs only the database (local-stack delta). The `harness` project's tests call the preflight functions directly and never use the `page` fixture, so Playwright starts no browser. CI therefore runs them without installing Chromium and without a CI edit.

The package imports **no workspace package**. Journeys assert the literal strings in the specs, not the app's own label constants, so a wrong label in the app fails the test instead of passing with it. The `tsconfig.json` extends `tsconfig.base.json`, with `types: ["node"]`. The root `eslint.config.mjs` gains `apps/e2e/**/*.ts` in its Node workspaces list.

*Alternatives:*
- A root `e2e/` folder outside the workspace. Turbo wouldn't lint or typecheck it, and the dependency would land in the root package.
- Folders inside `apps/backoffice`. That mixes Vitest and Playwright, and the admin console journeys don't belong there.

### D2. Target and safety checks (`harness/preflight.ts`)

There is no Playwright `globalSetup`, because it would run before every project, including `harness`, and then `pnpm test` would need the stack. Instead, `harness/preflight.ts` exports two plain functions, and the first test of the `setup` project (`setup/preflight.setup.ts`) calls both:

- **Addresses.** They come from `E2E_BACKOFFICE_URL` and `E2E_ADMIN_URL` (defaults `http://localhost:3001` and `http://localhost:3002`), and `E2E_API_URL` (default `http://localhost:3000`), which is used only for the health check.
- **`assertLoopback(urls)`.** It throws, before any network call, when any of the three hosts isn't `localhost`, `127.0.0.1` or `[::1]`. The message says only the local stack may be tested. The config also calls it when it loads, so a bad address stops the run before a browser starts.
- **`waitForStack(urls, timeoutMs = 15000)`.** It waits for `GET /api/health` = 200 and for `GET /sign-in` = 200 on both consoles. If any fails, it throws a message naming the address that didn't answer and the e2e start command (D3). *As built:* the three addresses share one deadline, and the message names the last outcome, e.g. `No 200 from <address> within N ms allowed for the stack (last: HTTP 503)` or `(last: connection refused)`. It keeps the underlying error as `{ cause }` when there is one.
- **Password.** `SEED_DEMO_PASSWORD` comes from the environment, or else from the repository's `.env.example`, the same way `packages/base/src/testing/test-database.ts` reads it. If it's missing, the error names the variable and never prints a value.

The `harness` project tests both functions directly (spec: "Non-loopback console address refused", "Console not running"). For the second, it points at a dead loopback port with a short timeout. These are the tests `pnpm test` runs.

*As built:* the functions alone don't prove that the **suite** stops. So `harness/preflight.harness.ts` also checks the wiring, with no stack and no browser (`PLAYWRIGHT_BROWSERS_PATH` points at an empty folder):
- It imports the config, and asserts the dependency chain and which file each setup project runs.
- It spawns Playwright under `E2E_RUN=probe`:
  - a `--list` run with a non-loopback address must exit non-zero at config load, listing nothing
  - a real run with a dead console port must fail in `setup-preflight`, with every later step and journey skipped

The address checks also refuse an address with credentials, or a protocol other than http(s), and never echo the credentials.

### D3. The e2e stack: the same Compose file, its own project and API image tag

`apps/e2e/compose.e2e.yaml` is an override that sets:
- the top-level `name: whitebank-lending-e2e`
- `image: whitebank-lending-e2e-api` for the `prepare-database` and `api` services

Nothing else changes. These are the commands, run from the repository root and documented in `apps/e2e/README.md`. The human runs them, and agents ask first:

```
# start, on an empty volume
docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml up --build -d --wait
# reset before a rerun
docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml down -v
# then start again
```

Before starting, the developer stops any other stack with `docker compose stop` in that lane's folder. `stop` keeps that lane's containers and volume.

*Why:*
- A separate project gets its own volume, so `down -v` here never touches another lane's data.
- A separate API image tag means building `main`'s API never replaces the image another lane's `docker compose up` would reuse.
- `compose.yaml` itself is left alone: slice 3 was editing it when this change started, and an override keeps the e2e stack out of every lane's way.

*Alternatives:*
- Reset the one shared stack. That destroys another lane's data.
- A test-only reset endpoint. That is new API surface and a way to wipe records.
- Truncate tables with the owner login. History is append-only by design, and bypassing that from tests sets a bad precedent.

### D4. Projects, ordering and the fresh-stack check

```
project "harness"   harness/*.harness.ts   preflight functions only; no stack, no browser  (pnpm test)

project "setup"     preflight.setup.ts     assertLoopback + waitForStack + password present
                    auth.setup.ts          sign in Paolo Tan, Rina Aquino, Marco Bautista once each
                                           -> apps/e2e/.auth/<user>.json (git-ignored); trace off
                    fresh-stack.setup.ts   assertFreshStack: as Paolo Tan, open /cases, expect the
                                           empty-state status; otherwise fail, naming the reset command
      |
      +--> project "desktop"  Chromium, 1280 x 800   (dependencies: ["setup"])
      +--> project "phone"    Chromium, 360 x 800    (dependencies: ["setup"])

project "selfcheck" selfcheck/*.selfcheck.ts   only when E2E_SELFCHECK=1; run after a full run
```

*As built:* Playwright orders the files within one project alphabetically, so the three setup steps are chained projects: `setup-preflight`, then `setup-auth`, then `setup` (the fresh-stack check). `desktop` and `phone` depend on `setup`, so a failure at any step skips every journey.

`assertFreshStack(page)` lives in `harness/fresh-stack.ts`, so `selfcheck/fresh-stack.selfcheck.ts` can prove it refuses a used stack (spec: "Stack holds applications from an earlier run"). That check needs a stack that already holds applications, so it runs in `selfcheck` after `e2e`, never in `pnpm test`.

- **`workers: 1`, `fullyParallel: false`.**
  - One shared database: the count-based assertions on Ramon Cruz's applications need serial runs.
  - The sign-in limit.
  - The suite is small.
- **`retries: 0`.** The web-e2e agent reruns a failure up to twice by hand to tell a flaky step from a defect, so a retry never hides one.
- **Width-specific journeys** are tagged `@desktop-only` or `@phone-only` in the title. The phone project has `grepInvert: /@desktop-only/`, and the desktop project has `grepInvert: /@phone-only/`.
- **Self-check project.** A `selfcheck` project (`*.selfcheck.ts`) exists only when `E2E_SELFCHECK=1`. It never runs in a normal run, and it holds:
  - the fresh-stack refusal above
  - deliberately failing journeys that prove the evidence rules (spec: "Failure evidence is kept, without the password")

  After it runs, `scripts/check-evidence.mjs` reads Playwright's JSON report and `test-results/`. It checks that:
  - each failing journey has a screenshot and a trace, and the report names them
  - the passing one has neither
  - the failing sign-in has a screenshot and no trace
  - no `trace.zip` contains the demo password, which it never prints

  The failing sign-in journey checks that the password field has `type="password"` just before it fails, so its screenshot shows the field masked. These files stay in the repository, so the evidence rules can be checked again at any time.
- **Timeouts.** `expect` waits up to 15 s, because submit decides synchronously and has up to 10 s of service deadlines. The test timeout is 60 s.

### D5. Sign-in helpers and per-role contexts

`helpers/sign-in.ts`:
- `signIn(page, user, console)` fills "Email" and "Password" by label and presses "Sign in". It is used by the setup and by the sign-in journeys.
- `fixtures.ts` has an `as(user)` fixture that opens a **new browser context per role** with that user's saved session. Each role has its own context, as the web-e2e agent requires.
- `users.ts` holds the six seeded users (name, email, role label, console) from the seed-data spec. It holds no password.

**Sign-in budget per email per run** (limit 5 per 60 s):

| User | Setup | Landing (desktop + phone) | Wrong console | Sign out | Total |
|---|---|---|---|---|---|
| Paolo Tan | 1 | 2 | 1 (admin) | — | 4 |
| Rina Aquino | 1 | 2 | — | — | 3 |
| Marco Bautista | 1 | 2 | — | — | 3 |
| Ben Castro | — | 2 | — | 1 | 3 |
| Ella Reyes | — | 2 | — | — | 2 |
| Leo Santiago | — | 2 | 1 (staff) | — | 3 |

This is why the wrong-console and sign-out journeys are desktop only, and why sign-out uses Ben Castro, whose saved session no other journey relies on.

- **"Landing page fits at phone width"** makes no sign-in. It opens the landing page with the saved sessions of Paolo Tan, Rina Aquino and Marco Bautista.
- **The self-check's failing sign-in** uses Ella Reyes, so her total is 3.
- **The `harness` project** makes no sign-in.

### D6. Applicant allocation and serial groups

`fixtures/applicants.ts` is the one place that maps journeys to applicants and inputs, by project:

| Journey | Desktop | Phone |
|---|---|---|
| Auto-approved, decision record, replay (serial group) | Maria Santos 150000.00/24, 85000.00/85000.00 | Rafael Gomez 250000.00/36, 120000.00/120000.00 |
| Referred | Joel Reyes 200000.00/24, 40000.00/40000.00 | Liza Navarro 180000.00/24, 60000.00/50000.00 |
| Second application for an applicant with an open one | Nico Villareal 150000.00/24, 50000.00/50000.00 | — (desktop only) |
| Capture and submit, auto-declined, double click, out-of-limit amount, approver opens a case outside her view | Ramon Cruz 100000.00/12, 70000.00/70000.00 | Ramon Cruz |

- **Ramon Cruz can be reused.** His applications are AUTO_DECLINED, which isn't open, so any journey may submit for him at any time.
- **The scored group is serial on purpose.** The decision record and replay scenarios need a scored case, and each scored applicant can be submitted only once per stack. So the auto-approved journey, the decision record and the replay run as one `test.describe.serial` group per width. If the submission fails, the later steps are skipped rather than run against nothing. This departs from the web-e2e agent's rule that each test seeds its own data, and it is limited to this group.
- **Later slices extend these groups rather than submit again.** F1 continues the desktop Maria Santos group to offer acceptance, and F2 continues from Joel Reyes's referral.

### D7. Selectors and layout checks

- **Order:** `getByRole` and `getByLabel` with the spec's wording, then text. No test ids are needed (Context). If a journey finds an element it can't target, the test isn't bent to fit. The element goes on the "missing test ids" list in the report, unless its file is open to this lane (it isn't for the case page, case list or `packages/ui`).
- **Assert the text the page renders.** The spec's tables are shorthand. For example, "742, A" appears on the page as "Score 742, grade A". Match the rendered wording; never weaken an assertion to a partial match that would also pass on a wrong value.
- **Where no role exists.** The case page shows term and value pairs (`dt` and `dd`), and blocks that sit under an h3 without their own role. For these, the helpers scope to the named section first and then use the structural pair or `afterHeading`, in one place each, never ad hoc in a journey. Wherever a role exists, use it: the score total is the row headed "Total score".
- **Fill once, never retry the form.** The mechanics require that a loan officer never loses their work. So `fillApplicationForm` waits for one user-visible sign that the form is ready, fills each field once, and asserts the values once. If the console drops what was typed, the journey fails and it is reported as a product defect. Decided by the product owner on 2026-11-28, from the mechanics and the PRD.

*As built:* the form shows no user-visible ready sign, because "Submit application" is enabled in the server HTML. So the helper waits for React's hydration marker on the form element (`__reactProps$…`), which React sets only once the form's handlers are attached. That depends on a React detail. **Missing hook** for the frontend-dev, in `packages/ui/src/components/application-form.tsx`: keep "Submit application" disabled until hydrated, or set a `data-ready` attribute. Then the helper switches to that hook.
- **`expectNoHorizontalScroll(page)`** asserts `document.documentElement.scrollWidth <= clientWidth`. **`expectWithinViewportWidth(locator)`** asserts that a control sits inside the current viewport's width. The viewport sizes live in one module that both the config and the journeys import.
- **`caseRows(page, applicant)`** counts case list entries for an applicant. It uses table rows at desktop width and the items of the "Cases, newest first" list at phone width.

### D8. Evidence and what traces may hold

- **Kept evidence.** `trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'`, `video: 'off'`. Both output folders are already git-ignored by name.
- **One output folder per run mode.** Playwright empties its output folder at the start of every run. So each script sets `E2E_RUN`, and the config writes to `apps/e2e/test-results/<mode>/` and `apps/e2e/playwright-report/<mode>/` (HTML, `open: 'never'`). Then `pnpm test` or `selfcheck` never wipes the evidence of a failing `e2e` run. The README says so. The modes are:
  - `harness`, `e2e` and `selfcheck`: set by the package scripts
  - `adhoc`: the default when unset, for single journeys
  - `probe`: for the harness tests that spawn Playwright, and for agents' checks

  An unknown value stops the run.
- **`check-evidence.mjs` fails closed.** It exits non-zero when:
  - the JSON report is missing
  - any test other than the planned ones failed or was skipped
  - the setup project failed

  It doesn't trust the exit status of the Playwright run before it. The scripts use POSIX shell syntax, which works on the macOS and Linux machines and the Ubuntu CI this repo uses.
- **No password in any kept file.** Turning traces off is not enough, so three things together keep the password out:
  - **No traces of password steps.** `auth.setup.ts`, the sign-in journeys and the self-check's sign-in set `trace: 'off'`.
  - **No titled fill step.** Playwright titles a `fill` step `Fill "<value>"`, and the HTML report keeps it even for passing tests. So `signIn` sets the password through `locator.evaluate`, using the native value setter and an `input` event, whose step title shows no arguments.
  - **No password left on a failing page.** On any test failure, Playwright writes an accessibility snapshot of the page, including input values, to `error-context.md`, whatever the trace setting. So `signIn` waits until the page leaves `/sign-in` or shows an alert. If it is still on `/sign-in`, it clears the Password field before any assertion can fail. The self-check's deliberate sign-in failure clears it too before it fails.

  Password inputs are `type="password"`, so any screenshot shows them masked. `check-evidence.mjs` searches every kept file of a run for the password: everything under the output folder, the JSON report and the decoded HTML report. It runs on the `selfcheck` mode and, after a full run, on the `e2e` mode, printing only counts.
- **Key-step screenshots, opt-in.** `helpers/evidence.ts` saves named key-step screenshots of passing journeys to `apps/e2e/test-results/evidence/` only when `E2E_KEY_STEPS=1`, for the AIM-22 evidence or the AIM-23 video. Without it, it does nothing. It is never called while a typed password is on the page. Decided by the product owner on 2026-11-28.
- **Session cookies.** Traces of other journeys can hold the session cookie in request headers. The security-reviewer confirmed this is acceptable:
  - It's a short-lived (30-minute) token for a local, synthetic stack, in ignored folders.
  - With `JWT_SECRET` unset in `.env.example`, each API process signs with a random key, so a captured cookie dies when that stack restarts.
- **Build context.** `.dockerignore` excludes `apps/e2e/.auth/`, `**/test-results` and `**/playwright-report`, so `up --build` never sends saved sessions or reports to the Docker daemon.
- **Synthetic data only.** All data comes from the seed and the fixtures.

### D9. Pipeline (the human adds this)

These are recommended, not done. Add a job `e2e` to `.github/workflows/ci.yml` that runs after the existing build job:
1. Check out, set up pnpm and Node 22, and run `pnpm install --frozen-lockfile`.
2. `docker compose -p whitebank-lending-e2e -f compose.yaml -f apps/e2e/compose.e2e.yaml up --build -d --wait`
3. `pnpm --filter @whitebank-lending-mvp/e2e exec playwright install --with-deps chromium`
4. `pnpm --filter @whitebank-lending-mvp/e2e e2e`
5. On failure only, upload `apps/e2e/playwright-report` and `apps/e2e/test-results` as an artifact kept for 7 days.
6. Always run `docker compose … down -v`.

### D10. Verifying the rest of the workspace

When a task runs `pnpm turbo run lint typecheck test build`, it sets `TEST_DB_NAME=whitebank_test_aim10`, so the Jest suites never share a database with another lane's runs.

*As run:* `packages/base` and `apps/api` both honour `TEST_DB_NAME`, so one name would make them share a database. They run in parallel by default, using different names. So the check runs in two steps:
- `lint typecheck build` in parallel
- `test` with `--concurrency=1`

The test databases are created on the Postgres the README names (port 5433), which during this work is the e2e stack's own.

*Correction, found in the run after the rebase (task 11.3):* Turbo 2 runs tasks in strict env mode and drops variables `turbo.json` doesn't declare. So `TEST_DB_NAME` set on `pnpm turbo run test` never reached the Jest suites. They used their default databases (`whitebank_test` for `apps/api`, `whitebank_test_base` for `packages/base`) on whichever Postgres answers on port 5433.

In that run, slice 4b's lane had migrated `whitebank_test` on the e2e Postgres with its own migrations, so 40 `apps/api` tests failed on a constraint this branch doesn't have. The isolated database names only take effect when each package runs outside turbo:
- `TEST_DB_NAME=whitebank_test_aim10_api pnpm --filter @whitebank-lending-mvp/api test`
- `TEST_DB_NAME=whitebank_test_aim10_base pnpm --filter @whitebank-lending-mvp/base test`

The lasting fix belongs to the workspace, not this change: declare `TEST_DB_NAME` in `turbo.json`, and/or give each lane's tests its own Postgres port.

## Risks / Trade-offs

- [A rerun without a reset fails at the fresh-stack check] → That's by design. The message gives the exact reset command (D3).
- [The sign-in limit trips on a quick rerun of a single journey] → The budget leaves room (D5). A rerun after a stack reset starts a new API process, which clears the in-memory limit. When rerunning one journey by hand, wait 60 s between runs.
- [Building the e2e stack takes minutes and needs the other lane's stack stopped] → `stop`, not `down`, keeps their data. The human chooses when.
- [Slice 3 changes case page wording when it merges] → The journeys assert spec wording. If a slice changes the spec, its delta changes the journey too. This lane runs against `main`.
- [Traces can hold a short-lived session cookie] → Traces are kept only on failure, in ignored folders, against a local synthetic stack, and CI artifacts are kept for 7 days. The security-reviewer confirms this.
- [Serial groups hide later steps when the first fails] → The report shows them as skipped, and the first failure has its trace.
- [`pnpm-lock.yaml` conflicts with slice 4b if it adds packages] → Resolve with `pnpm install` on rebase. Never edit the lockfile by hand.
- [The Chromium download needs network the first time] → It's a one-time cache in `~/Library/Caches/ms-playwright`. Only Chromium is installed.

## Migration Plan

There's no data or deployment change. To roll back, delete `apps/e2e`, the ESLint entry, the `.gitignore` line and the AGENTS.md row, then run `pnpm install`. The `local-stack` delta then goes back to eight workspaces.

## Open Questions

None that change the approach. The CI job (D9) is the human's call on timing.
