# WhiteBank Lending MVP

A staff-facing lending system for a fictional bank, built for a take-home assessment.
It runs entirely on your machine with synthetic data. Nothing here is real, and no
real provider is ever called.

A personal loan goes from application to disbursement here: a loan officer captures and
offers it, loan operations books it, a loan operations supervisor checks the booking, and
the simulated payout follows. The database has seed data, the API signs staff in and
enforces roles, and a staff console and an admin console are started with one command.
The tenant administrator can also switch each simulated service's fault mode from the
admin console while the API runs (AIM-9; see BACKLOG.md). The controls are off in
production, and `SIM_CONTROLS_ENABLED=false` switches them off elsewhere too.

## Run it on your machine

There is no hosted copy of this MVP. No hosted environment was provided for this
project, so the whole stack (database, API, both consoles and the seed data) runs on
your machine with one Docker Compose command (assumption A-21 in
`docs/product/brief.md`). You need about 10 minutes the first time, most of it for
the image build.

### Step 1. Check that Docker is ready

You need Docker with Docker Compose v2.24 or later. Start Docker, then check the version:

```bash
docker compose version
```

Older versions can't read `compose.yaml`, which marks `.env` as an optional settings
file. You don't need Node.js or pnpm to run the app; they are only for
[developing on your host](#develop-on-your-host).

### Step 2. Make sure the ports are free

The stack publishes four ports, on `127.0.0.1` only:

| Port | Used by |
|---|---|
| 3000 | API |
| 3001 | Staff console |
| 3002 | Admin console |
| 5433 | Postgres |

Check that nothing is listening on them (macOS and Linux). No output means they are free:

```bash
lsof -nP -iTCP:3000-3002 -iTCP:5433 -sTCP:LISTEN
```

If another Compose stack holds them, for example the browser-test stack
`whitebank-lending-e2e`, list the running stacks and stop that one. `stop` keeps its data:

```bash
docker compose ls
```

```bash
docker compose -p whitebank-lending-e2e stop
```

### Step 3. Get the code

```bash
git clone https://github.com/nelcotacte-wc/whitebank-lending-mvp.git
```

```bash
cd whitebank-lending-mvp
```

You don't need a `.env` file. Compose reads the development-only values in `.env.example`.

### Step 4. Start the stack

From the repository root:

```bash
docker compose up --build -d --wait
```

This builds the images, then in order:

1. starts Postgres;
2. runs `prepare-database` once, which creates the API's limited database login, applies
   the migrations and loads the seed, then exits;
3. starts the API, the staff console and the admin console.

The command returns when the API and both consoles report healthy. The first build takes
a few minutes; later starts take seconds. To watch the logs instead, leave out `-d --wait`;
the stack then runs in the foreground until you press Ctrl+C.

### Step 5. Check that it is running

```bash
docker compose ps
```

`postgres`, `api`, `backoffice` and `admin` should each read `healthy`. `prepare-database`
has finished, so it is not listed.

Optionally, run the smoke check. It signs in as every seeded user, checks both consoles and
the role boundaries between them, and prints PASS or FAIL for each check:

```bash
scripts/smoke-local.sh
```

It signs each user in once, so wait a minute before running it again (see
[Smoke check](#smoke-check)).

### Step 6. Open a console and sign in

| What | Address |
|---|---|
| Staff console (backoffice) | http://localhost:3001 |
| Admin console | http://localhost:3002 |
| API | http://localhost:3000/api/v1 |
| API documentation (Swagger) | http://localhost:3000/api/docs |
| API health | http://localhost:3000/api/health |
| Postgres (host port) | localhost:5433 |

Every account uses the demo password `WhiteBank-Demo-2026` (from `SEED_DEMO_PASSWORD` in
`.env.example`). All people and data are synthetic. Each account can sign in only to its
own console.

| Name | Email | Role | Console |
|---|---|---|---|
| Paolo Tan | paolo.tan@whitebank.test | Loan officer | Staff console |
| Rina Aquino | rina.aquino@whitebank.test | Approver (up to ₱1,000,000) | Staff console |
| Ben Castro | ben.castro@whitebank.test | Approver (up to ₱250,000) | Staff console |
| Marco Bautista | marco.bautista@whitebank.test | Loan operations | Staff console |
| Ella Reyes | ella.reyes@whitebank.test | Loan operations supervisor | Staff console |
| Leo Santiago | leo.santiago@whitebank.test | Tenant administrator | Admin console |

After sign-in, staff land on the case list and Leo Santiago lands on Simulated
services. Every signed-in page sits in a shell: a sidebar from 768 px wide, or a top
bar with a Menu button below that. The shell shows the signed-in name and role, the
navigation for the account's role, "Sign out" and the features not in this release.
"Sign out" asks for confirmation first. The admin console's navigation lists Simulated
services, Users and roles and Credit policy. Both sign-in pages say that the five
simulated services are simulated. An address with no page shows "Page not found"
inside the shell; a signed-out browser goes to sign-in instead.

### Step 7. Try a first application (optional)

1. On the staff console, sign in as Paolo Tan.
2. Choose "New application".
3. Pick Maria Santos as the applicant. Enter a loan amount of `150000.00`, a tenor of `24`
   months, and `85000.00` for both the declared and the verified monthly income.
4. Tick the three consents and press "Submit application".
5. The case reads "Auto-approved", with score 742 and grade A.

For a referred case, do the same for Joel Reyes with `200000.00` over `24` months and
`40000.00` for both incomes. The case reads "Referred for review", with score 612 and grade C.
The score depends on the incomes you enter, so use these figures to get these outcomes.

Each applicant can have only one open application. To capture the same applicant again,
reset the data (step 8). The full journeys, from review and approval to booking, are in
[Applications and automated decisions](#applications-and-automated-decisions), and the
failure and safe-retry walkthrough is in [Failure demo](#failure-demo).

### Step 8. Stop, restart or reset

Stop the stack and keep the data:

```bash
docker compose down
```

Start it again with step 4. The seed is loaded only once, so your cases are still there.

Stop the stack and delete the database, so that the next start begins from a fresh seed:

```bash
docker compose down -v
```

Reset before a demo, when an applicant already has an open application, or after changing
`SEED_DEMO_PASSWORD` (the seed never updates rows that already exist).

### If something goes wrong

| What you see | What to do |
|---|---|
| A port is "already allocated" or "already in use" | Go back to step 2 and stop whatever holds it. Postgres can move instead: put `POSTGRES_HOST_PORT=5434` in a `.env` file. The API and console ports are fixed in `compose.yaml`. |
| Compose rejects the `env_file` entries in `compose.yaml` | Your Compose is older than v2.24. Update Docker Desktop or the Compose plugin. |
| `docker compose up --wait` stops with a service that is not healthy | Read its logs, for example `docker compose logs prepare-database api`, then run step 4 again. |
| You are signed out after the API restarts | Expected. `JWT_SECRET` is empty in `.env.example`, so each API start makes a new signing key. Sign in again, or set `JWT_SECRET` (at least 32 characters) in `.env`. |
| Sign-in is refused with "Too many sign-in attempts" | Sign-in allows 5 attempts per email per minute. Wait a minute and try again. |
| The demo password stops working after you change `SEED_DEMO_PASSWORD` | Reset the data (`docker compose down -v`), then run step 4 again. |
| A new application is refused because the applicant has an open one | Pick another applicant, or reset the data (step 8). |

### Notes on the addresses

Business endpoints are versioned in the path (ADR-005), so they are served under
`/api/v1/`. Health (`/api/health`) and the API documentation (`/api/docs`) have no
version. An unversioned business path, such as `/api/applications`, answers 404.

The customer site (`apps/web`) is a placeholder and is not part of the Compose stack.

## Configuration and ports

`.env.example` holds development-only values. Compose reads it, then reads `.env`
if you create one, and values in `.env` win. Never put real secrets in
`.env.example`.

- **Sessions:** `JWT_SECRET` is empty in `.env.example`, so the API makes a random
  signing key each time it starts. Sessions end when the API restarts: sign in
  again. Set `JWT_SECRET` (at least 32 characters) in `.env` to keep sessions
  across restarts. Production must set one.
- **Ports:** every published port is bound to `127.0.0.1`, so the stack is
  reachable from this machine only.
- **Database login:** the API connects as its own limited login, `whitebank_app`
  (`DB_APP_USER`, `DB_APP_PASSWORD`), which cannot change the schema.
  `prepare-database` creates it using the owner login (`DB_USER`).

To move Postgres off port 5433, create a `.env` file with
`POSTGRES_HOST_PORT=5434` (and `DB_PORT=5434` if you run the API or tests on the
host). The API and consoles use fixed host ports 3000, 3001 and 3002; to change
one, edit the `ports:` entry in `compose.yaml`.

## Simulated services and fault modes

The credit bureau, the KYC/AML screening and the e-signature service are
simulations that run inside the API. The bureau and KYC/AML give the same fixed
result for each seeded applicant every time; the e-signature service gives the
same signature reference (`SIM-ES-` and 12 hex characters) for the same
acceptance key. None ever contacts a real provider or a real watchlist. Their results are
labelled "Simulated" in the API, in the decision record and in the console.

The simulated core banking and disbursement services run inside the API too. They
are described in [docs/simulated-core.md](docs/simulated-core.md). Lending code
reaches them only through the ports in `packages/contracts`: an ESLint rule fails
the lint if anything in `apps/api/src` outside `adapters/` imports the core-sim,
core-banking or disbursement internals (only the core-sim module file and barrel are
allowed), and `apps/api/src/lint-boundary.spec.ts` keeps that rule from being dropped.

Each service has its own fault mode, set with an environment variable:

| Variable | Values | Default |
|---|---|---|
| `SIM_CREDIT_BUREAU_MODE` | `normal`, `outage`, `timeout` | `normal` |
| `SIM_KYC_AML_MODE` | `normal`, `outage`, `timeout` | `normal` |
| `SIM_CORE_BANKING_MODE` | `normal`, `outage`, `timeout`, `timeout_after_commit` | `normal` |
| `SIM_DISBURSEMENT_MODE` | `normal`, `outage`, `timeout` | `normal` |
| `SIM_E_SIGNATURE_MODE` | `normal`, `outage`, `timeout` | `normal` |
| `SIM_SERVICE_TIMEOUT_MS` | whole milliseconds, 100 to 10000 | `3000` |
| `SIM_CONTROLS_ENABLED` | `true` or `false` (`true` is refused in production; a production host must set `NODE_ENV=production`, since an unset `NODE_ENV` counts as development and leaves the controls on) | on outside production, off in production |

- `normal`: the service answers with its fixed result.
- `outage`: every call to the service fails at once as unavailable.
- `timeout`: the service gives no answer. For the credit bureau and KYC/AML, the call
  is treated as unavailable once `SIM_SERVICE_TIMEOUT_MS` has passed. Core banking and
  disbursement calls wait for the caller's deadline, which is `SIM_SERVICE_TIMEOUT_MS` as
  well (the offer, the booking, the payout and the loan account read). The simulator itself
  never gives up.
- `timeout_after_commit` (core banking only): the account is stored, then the call gives
  no answer. A retry with the same idempotency key returns the stored account. See
  [the safe retry](docs/simulated-core.md#timeout_after_commit-and-the-safe-retry).

An unavailable service never approves an application and never invents a score.
The case is referred to a person, unless the data that is available is already
enough to decline it. The decision record shows which service was unavailable and
why (outage or timeout).

The API refuses to start if a mode is not one of the values in the table, or if the
timeout is outside 100 to 10000. The error names the variable and never prints its value.

To start the stack with the credit bureau down:

```bash
SIM_CREDIT_BUREAU_MODE=outage docker compose up
```

Or put the variable in `.env` (values there win over `.env.example`). The variables
set each service's start-up mode. A restart returns every service to it. To change a
mode while the API runs, use the admin console (see
[Switching a mode while the API runs](#switching-a-mode-while-the-api-runs)).

To see a failed booking, prepare and accept an offer with the stack in `normal` mode, then
restart only the API with `SIM_CORE_BANKING_MODE=outage`. Submit and check the booking: the
case moves to BOOKING_FAILED with the cause `unavailable`. Set the mode back to `normal`,
restart the API, and loan operations can retry the booking. For a failed payout, use
`SIM_DISBURSEMENT_MODE=outage` instead: the case stays BOOKED, and loan operations retries the
payout. The case page and the booking exceptions list say which of the two it is.

### What each simulated failure does

Each row is a failure the tenant administrator can switch on, the step it shows at, and how
the case recovers. In every row the service must be set back to `normal` before the retry
or re-check can succeed. A timeout behaves like an outage, except that the answer arrives
only after `SIM_SERVICE_TIMEOUT_MS`.

| Service and mode | Step it shows at | What happens | How it recovers |
|---|---|---|---|
| Credit bureau: `outage` or `timeout` | Submitting an application | The case is REFERRED with `REF_BUREAU_UNAVAILABLE`, with no score and no grade. It is never approved without bureau data. A knockout that needs no bureau data still declines it. | A loan officer re-checks the credit bureau. The result is a new decision record, and the first record is kept. Until then the case can only be recommended for a decline. |
| KYC/AML: `outage` or `timeout` | Submitting an application | The case is REFERRED with `REF_KYC_AML_UNAVAILABLE`. The score and grade from the bureau are kept. | A loan officer re-checks KYC/AML. Only that service is called again. |
| Core banking: `outage` or `timeout` | Preparing the offer | 503 `DEPENDENCY_UNAVAILABLE`. No offer is stored, and the case and its history do not change. | The loan officer prepares the offer again. |
| E-signature: `outage` or `timeout` | Recording acceptance | 503 `DEPENDENCY_UNAVAILABLE`. Nothing is recorded, and the case stays approved. | The loan officer records the acceptance again. |
| Core banking: `outage` | The supervisor's check | The case moves to BOOKING_FAILED with the cause `unavailable` (outage). The core created no account, and nothing is paid out. | Loan operations presses "Retry booking". The same key and request go out, the core creates the account, and the payout follows in the same request. |
| Core banking: `timeout` | The supervisor's check | BOOKING_FAILED with the cause `unavailable` (timeout). The core stored nothing, but lending cannot know that, so the history says the outcome is unknown. | The same retry. The core creates the account for the first time. |
| Core banking: `timeout_after_commit` | The supervisor's check | BOOKING_FAILED with the cause `unavailable` (timeout), exactly as a timeout looks. The core has already stored the account. | The same retry. The core returns the account it already holds, so there is still one account and one payout. |
| Disbursement: `outage` or `timeout` | The supervisor's check, or a booking retry | The loan is booked and the account is kept, but the payout fails. The case stays BOOKED and reads "Booked, not yet disbursed". | Loan operations presses "Retry disbursement". The same disbursement key goes out, so the payout cannot be made twice. |
| Core banking: any failure mode | Opening a booked or disbursed case | The case page loads without the account figures and says the loan account details are unavailable right now. Nothing is changed. | Reload the page once the core is back. |

A failed booking or payout appears in the "Booking exceptions" tab until it is retried.

Two failure causes are not behind a switch, because they are not outages:

- `rejected`: the service answered no, for example `ALREADY_BOOKED` or `ALREADY_DISBURSED`.
- `mismatch`: the booked account or the payout differs from the offer.

Neither can be retried in this release, because sending the same request again would get
the same answer. The page says to escalate. The API tests cover both.

### Switching a mode while the API runs

The tenant administrator, Leo Santiago, signs in to the admin console (3002), which
opens on the Simulated services page. It has one card per simulated service:
the credit bureau, KYC/AML, e-signature, core banking and disbursement. Each card is
labelled "Simulated", shows its mode in words (Normal, Outage, Timeout or Timeout after
commit) and the mode it starts with, and offers only the modes that service has. Choose
a mode and press Apply.

- A mode other than Normal asks for confirmation first. The dialog says what calls to
  that service will do. Switching to Normal needs no confirmation.
- While any service is not in Normal, the top of the page warns "Simulated services are
  not working normally." and names each such service, with a next step ("Switch it back
  to Normal below.").
- The change applies to calls that start after it is answered. It lasts until the next
  change or a restart. No second person approves it: a fault mode is a simulator
  control, not tenant configuration (ADR-006, R1).
- Every change is recorded with the service, the mode before and after, when it was made,
  who made it and their role, and the tenant. The records are never edited or deleted.
  "Recent mode changes" on the page lists the newest first.
- Each administrator can make at most 10 mode changes within 60 seconds. Every change
  request from the tenant administrator counts, including one refused as invalid (404 or 422)
  and one that sets the mode already set. A request without a session or from another role
  is refused first (401 or 403) and does not count.
  A request over the limit gets 429 `TOO_MANY_MODE_CHANGES` with a `Retry-After` header,
  changes nothing and records nothing. The admin card shows the API's sentence, which
  says what happened and to wait. Reading the modes and the recent changes is not limited.
- A restart returns every service to its `SIM_*_MODE` value. The API records that reset
  for each tenant, with "API start-up" as the actor, so the list matches what is running.

The controls are on outside production and off in production. To switch them off, set
`SIM_CONTROLS_ENABLED=false` and restart the API. Production refuses `true`, and any other
value stops the API from starting. The error names the setting and never prints its value.
A production host must set `NODE_ENV=production`, because an unset `NODE_ENV` counts as
development and leaves the controls on. Setting `SIM_CONTROLS_ENABLED=false` as well is a
second guard that does not depend on `NODE_ENV`.
While the controls are off:

- the three admin endpoints answer 404 `NOT_FOUND` for every caller, staff included;
- the admin console says "Simulation controls are off in this environment." in place of the
  service cards, and says that each simulated service still runs in the mode it was started
  with, with no top warning and no recent changes;
- the simulated services keep running with their `SIM_*_MODE` start-up modes and their
  "Simulated" labels. A service started in `outage` shows no top warning on the admin page,
  but its results are still labelled simulated and unavailable on the case page and in the
  decision record;
- the mode-change record and its reset at start-up are unchanged.

The steps to remove the controls from the code are in
[docs/simulated-core.md](docs/simulated-core.md#removing-the-simulation-controls).

Only the tenant administrator can read or change modes. A staff role gets 403.

### Users, roles and credit policy (read only)

Leo Santiago's console also has two pages, both labelled "Read only" and neither of
which changes anything. Users and roles lists the accounts grouped by console (Staff
console first, then Admin console), with each one's name and email, role, status and,
for an approver, the approval limit and grades. Credit policy shows the product, rule
set and scorecard in force: the amount and tenor limits, the auto-approval limit, the
processing fee and the monthly rate by grade, the knockouts, referral triggers and score
bands, and the scorecard points. It says that each decision records these versions and
can be replayed. No password, password hash, session or tenant id is shown. Both pages
are available whatever `SIM_CONTROLS_ENABLED` says. Editing users and editing the credit
policy are "Not in this release".

### Failure demo

The demo has two parts. The first uses the credit bureau, and the second uses core banking.
Both switch a mode from the admin console while the API runs, with no restart. Each
account signs in only to its own console. The demo needs the simulation controls on, which
they are outside production (see [Switching a mode](#switching-a-mode-while-the-api-runs)).

1. Leo Santiago, on the admin console, chooses Outage for the Simulated Credit Bureau
   card, presses Apply and then Confirm switch.
2. Paolo Tan, on the staff console (3001), captures a new personal loan application for a
   seeded applicant who has no open application, picked from the Applicant list. The API
   refuses a second open application for the same applicant.
3. The case reads "Referred for review". On the case page's Decision tab, under "Service
   results", the credit bureau reads "Unavailable (simulated outage)". The result is
   labelled simulated.
4. While the bureau is down, the case can only be declined. A recommendation to approve
   or counter-offer is refused with 409 `NOT_APPROVABLE`, because the case has no risk
   grade.
5. Leo Santiago chooses Normal for the Simulated Credit Bureau and presses Apply. No
   confirmation is needed. The top-of-page warning goes away. Paolo Tan can now re-check
   the credit bureau on the case, which adds a new decision record with a score and a
   grade (see [Re-checking a referred case](#re-checking-a-referred-case)).

#### Booking part: a timeout after commit, then a safe retry

Before step 6, with core banking still in normal mode, get a case in Offer accepted.
Paolo Tan captures a personal loan application for Maria Santos (150000.00 over 24
months), which is AUTO_APPROVED when the services are normal. On her case page, Paolo
presses "Prepare offer" (the figures come from the simulated core), then ticks "The
borrower accepted this offer.", presses "Record acceptance and e-signature" and
"Confirm acceptance". The case reads "Offer accepted". If Maria already has an open
application from the first part, the API refuses a second one: run
`docker compose down -v` and then `docker compose up --build` to start from a fresh seed.

6. Leo Santiago, on the admin console, chooses Timeout after commit for the Simulated
   core banking card, presses Apply and then Confirm switch. The dialog says the core
   will store each booking but give no answer, and that a retry with the same key is safe.
7. Marco Bautista, on the staff console, opens Maria's case, enters a synthetic
   destination account (10 to 16 digits, for example 100200300401), presses "Submit
   booking for check" and then "Confirm submit". The case reads "Booking pending check".
8. Ella Reyes, on the staff console, opens the same case and presses "Check, book and
   disburse", then "Confirm and book". Marco cannot check his own booking; Ella can, as a
   loan operations supervisor. The core stores the loan account under the booking's key
   and then gives no answer. The check waits for `SIM_SERVICE_TIMEOUT_MS` (3000 ms by
   default) and the case moves to "Booking failed". The "Booking failed" panel says the
   core "did not answer in time. The outcome is unknown. Retrying with the same key is
   safe and cannot create a second account." The attempt's cause is `timeout`, and the
   case page shows no account number yet. Marco's "Booking exceptions" tab lists the case
   as "Booking failed" with the cause "timeout".
9. Leo Santiago chooses Normal for the Simulated core banking card and presses Apply.
   No confirmation is needed. "Recent mode changes" lists both switches.
10. Marco opens the case from "Booking exceptions", presses "Retry booking" and then
    "Confirm retry". The retry sends the same key and request, so the core returns the
    account it stored in step 8 and does not open a second one. The case moves to Booked,
    and the payout follows in the same request. With the simulated disbursement in
    normal mode the case reads "Disbursed", net of the processing fee (₱147,000.00 after
    a ₱3,000.00 fee, to the destination account), and the "Loan account" panel shows the
    one account number.

This follows ADR-003: the payout follows the booking in the same request (R2); loan
operations retries an `unavailable` booking with the same key, and the case moves from
BOOKING_FAILED to BOOKED (R4); and a failed payout would leave the case BOOKED, reading
"Booked, not yet disbursed", with a retry of the disbursement (R8). Step 10 does not
exercise R8, because the disbursement is normal here.

The restart-based variant under [Simulated services and fault modes](#simulated-services-and-fault-modes)
still works: with `SIM_CORE_BANKING_MODE=outage` the check fails at once with the cause
`unavailable` (outage), no account is created, and the retry succeeds after a restart with
the mode back to normal. `SIM_SERVICE_TIMEOUT_MS` is read at start-up, so change it in `.env`
and restart the API to make the check wait longer or shorter.

## Applications and automated decisions

A loan officer captures a personal loan application for a seeded applicant, and the
API decides it in the same request: knockouts, then a scorecard on the simulated
bureau data, then the score bands and referral triggers. Each case keeps its history
and an immutable decision record that can be replayed to the same outcome. Staff
sign in on the staff console (3001) and land on the case list. The list shows 20 cases
at a time, newest first, and the Booking exceptions tab pages the same way: "Show older
cases" goes to the next page and "← Back to newest" returns to the first. The list has no
total count. The Applicant field of the New application form is a styled list.

The case page has four tabs: Overview, Decision, Decision record and History, at
`/cases/<id>?tab=overview`, `decision`, `record` and `history`. `/cases/<id>` opens
Overview. Overview holds the progress row, the outcome, the "Next step" panel for the
signed-in role and the information panels. The decision summary, its rules, versions and
service results are on Decision, the stored record and the replay check on Decision record,
and the timeline on History.

| Endpoint | Who may call it |
|---|---|
| `GET /api/v1/applications/form-options` | loan officer |
| `POST /api/v1/applications` (needs an `Idempotency-Key` header; 201, or 200 with `Idempotent-Replayed: true` for a repeat) | loan officer |
| `GET /api/v1/applications` (the cases in the caller's role view, newest first, at most 200 with no `limit`; optional `limit` 1 to 100 and `cursor`, the id of the last case of the previous page, read it a page at a time: when older cases remain the response has `Link: </api/v1/applications?limit=N&cursor=ID>; rel="next"`, and the last page has none; a `limit` outside 1 to 100, or a `cursor` that is malformed, repeated, unknown or from another tenant, answers 422 `VALIDATION_FAILED` naming the field) | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/applications?view=booking-exceptions` (within the caller's role view, the BOOKING_FAILED cases and the BOOKED cases with no successful payout, newest first, at most 200 with no `limit`; pages the same way with `limit` and `cursor`, but a page can hold fewer than `limit` exceptions and still have a `Link`, so follow `Link` rather than counting; each row carries `bookingException` with its `kind`, `label` and `cause`; any other `view` value answers 422 `VALIDATION_FAILED`) | loan operations and its supervisor; the loan officer also gets these rows, because its view holds every status; an approver gets an empty list; the tenant administrator gets 403 `ROLE_NOT_ALLOWED` |
| `GET /api/v1/applications/:id` (the case, its decision and its history, newest first; `decision` is always the automated decision, `currentDecision` is the newest decision record, which differs only after a re-check, and `decisionRecords` lists them all) | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/applications/:id/decision-record/replay` (recomputes the decision from its stored inputs and versions) | loan officer, approver, loan operations, loan operations supervisor |
| `POST /api/v1/applications/:id/recommendation` (needs an `Idempotency-Key` header; 200 with `{ "case": ... }`, also for a repeat, which adds `Idempotent-Replayed: true`) | loan officer |
| `POST /api/v1/applications/:id/recheck` (re-runs one unavailable simulated service on a referred case; needs an `Idempotency-Key` header; 200 with `{ "case": ... }`, also for a repeat, which adds `Idempotent-Replayed: true`) | loan officer |
| `POST /api/v1/applications/:id/approval-decision` (approve, decline or return a RECOMMENDED case; needs an `Idempotency-Key` header; 200 with `{ "case": ... }`, also for a repeat, which adds `Idempotent-Replayed: true`) | approver |
| `POST /api/v1/applications/:id/offer` (prepares the offer of an AUTO_APPROVED or APPROVED case from the simulated core's quote; no body and no `Idempotency-Key`; 201 with the offer, or 200 with the stored offer when the case already has one) | loan officer |
| `POST /api/v1/applications/:id/offer-acceptance` (records that the borrower accepted the offer, signed with the simulated e-signature, and moves the case to OFFER_ACCEPTED; body `{ "version", "borrowerAccepted": true }`; needs an `Idempotency-Key` header; 200 with `{ "case": ... }`, also for a repeat, which adds `Idempotent-Replayed: true`) | loan officer |
| `POST /api/v1/applications/:id/booking` (submits the booking of an OFFER_ACCEPTED case and moves it to BOOKING_PENDING_CHECK; body `{ "version", "destinationAccount" }`, where `destinationAccount` is a synthetic settlement account of 10 to 16 digits; needs an `Idempotency-Key` header (a UUID); 200 with `{ "applicationId", "status", "version", "outcome" }`, also for a repeat with the same key, action, body and user, which adds `Idempotent-Replayed: true`) | loan operations |
| `POST /api/v1/applications/:id/booking/check` (checks the booking of a BOOKING_PENDING_CHECK case: books the loan in the simulated core banking service under the booking's key, compares the account with the accepted offer, then pays out the net proceeds, the principal minus the processing fee, to the synthetic destination in the same request; body `{ "version" }`; needs an `Idempotency-Key` header (a UUID); 200 with `{ "applicationId", "status", "version", "outcome", "payout"? }`, the status being DISBURSED, BOOKED (payout not made) or BOOKING_FAILED with a stored cause; a repeat with the same key, action, body and user returns what the request recorded, with `Idempotent-Replayed: true`) | loan operations supervisor; never the user who submitted the booking (403 `SELF_CHECK_NOT_ALLOWED`) |
| `POST /api/v1/applications/:id/booking/retry` (retries the booking of a BOOKING_FAILED case whose cause is `unavailable`, with the same booking key and request, so the earlier check stands; body `{ "version" }`; needs an `Idempotency-Key` header (a UUID); on success the case moves to BOOKED and the payout follows in the same request; same 200 shape and replay as the check) | loan operations (the maker may retry) |
| `POST /api/v1/applications/:id/disbursement/retry` (retries the payout of a BOOKED case whose latest payout failed as `unavailable`, or was never started, with the same disbursement key, destination and net amount; body `{ "version" }`; needs an `Idempotency-Key` header (a UUID); the same key cannot pay twice; 200 with `{ "applicationId", "status", "version", "outcome" }`, status DISBURSED or BOOKED if the payout fails again) | loan operations (the maker may retry) |
| `GET /api/v1/admin/simulated-services` (the five simulated services, each with its current mode, its start-up mode, the modes it allows and its latest change; 200 with `{ "services" }`) | tenant administrator; a staff role gets 403 `ROLE_NOT_ALLOWED` |
| `PUT /api/v1/admin/simulated-services/:service/mode` (sets one service to a mode it allows; body `{ "mode" }`; no `Idempotency-Key`, because setting the same mode again changes nothing; 200 with the service, and no change is recorded when the mode is already set; 404 `NOT_FOUND` for an unknown service; 422 `VALIDATION_FAILED` for a missing, unknown or disallowed mode, or any other field; 429 `TOO_MANY_MODE_CHANGES` after 10 change requests from the same administrator within 60 seconds, with a `Retry-After` header) | tenant administrator; a staff role gets 403 `ROLE_NOT_ALLOWED` |
| `GET /api/v1/admin/simulated-services/mode-changes` (the tenant's recorded mode changes, newest first, at most 50; 200 with `{ "changes" }`) | tenant administrator; a staff role gets 403 `ROLE_NOT_ALLOWED` |
| `GET /api/v1/admin/users` (the tenant's staff, read only, ordered by display name; each with `id`, `displayName`, `email`, `role`, `console`, `isActive` and `authority`, which is `{ maxAmount, grades }` for an approver and `null` for anyone else; never a password hash or tenant id; 200 with `{ "users" }`; any method that changes data answers 404 `NOT_FOUND`) | tenant administrator; a staff role gets 403 `ROLE_NOT_ALLOWED`; no session gets 401 `AUTHENTICATION_REQUIRED`; always available, whatever `SIM_CONTROLS_ENABLED` says |
| `GET /api/v1/admin/credit-policy` (the newest product, rule set and scorecard, read only: limits, auto-approval limit, processing fee and monthly rate by grade as decimal strings; knockouts, referral triggers, approve and refer score bands and grade minimum scores; scorecard base points and points per factor; 200 with `{ "product", "ruleSet", "scorecard" }`; any method that changes data answers 404 `NOT_FOUND`) | tenant administrator; a staff role gets 403 `ROLE_NOT_ALLOWED`; no session gets 401 `AUTHENTICATION_REQUIRED`; always available, whatever `SIM_CONTROLS_ENABLED` says |

The three simulated-services rows answer 404 `NOT_FOUND` for every caller while
`SIM_CONTROLS_ENABLED=false` (see [Switching a mode while the API runs](#switching-a-mode-while-the-api-runs)).

A case outside the caller's role view answers 403 `ROLE_NOT_ALLOWED`; an unknown id
answers 404. In this release the loan officer sees every case, the approver sees
RECOMMENDED, APPROVED and DECLINED, and loan operations and its supervisor see
OFFER_ACCEPTED, BOOKING_PENDING_CHECK, BOOKING_FAILED, BOOKED and DISBURSED.

### Recommending on a referred case

A loan officer reviews a REFERRED case and recommends one of three things; the case
moves to RECOMMENDED, with one history entry, in the same transaction. The body is
`{ version, decision, amount?, tenorMonths?, reasonCode?, note? }` and unknown fields
are refused with 422. `version` is the case version the page was rendered from.

| `decision` | Terms | Reason code and note |
|---|---|---|
| `approve` | none sent: the recommended terms of the automated decision are copied | optional |
| `counter_offer` | `amount` (a decimal string, at most two decimals) and `tenorMonths`; within the product limits, no more than the requested amount, and not equal to the recommended terms | required: `reasonCode` is one of `RVW_AFFORDABILITY`, `RVW_CREDIT_HISTORY`, `RVW_INCOME_EVIDENCE`, `RVW_POLICY`, `RVW_OTHER`, and `note` is 1 to 1000 characters |
| `decline` | none | required, as above |

Errors, as RFC 9457 problem details:

| Status and code | When |
|---|---|
| 403 `ROLE_NOT_ALLOWED` | the caller is not a loan officer |
| 404 `NOT_FOUND` | no case with this id in the caller's tenant |
| 409 `INVALID_STATUS_TRANSITION` | the case is not REFERRED |
| 409 `CONCURRENT_UPDATE` | the case changed since `version`; reload it |
| 409 `NOT_APPROVABLE` | an approval or counter-offer on a case with no risk grade (bureau unavailable), no sanctions screening (KYC/AML unavailable) or an unverified identity; the detail says why and that a decline is the way forward |
| 409 `IDEMPOTENCY_KEY_REUSED` | the key was used for another body, case or user |
| 422 `VALIDATION_FAILED` | a missing or malformed field, a missing reason code or note, a counter-offer outside the product limits or above the request, no recommended terms to approve, or a missing or invalid `Idempotency-Key` |

`GET /api/v1/applications/:id` lists the case's `recommendations` (newest first) and
`actions.recommend`, which is true only for a loan officer on a REFERRED case.
Recommendations are append-only: a case returned by an approver keeps its earlier ones.

### Re-checking a referred case

A loan officer re-runs only the simulated service that was unavailable on a REFERRED
case; the result is appended as a new decision record, and the case stays REFERRED with
its version raised by one. The body is `{ "service", "version" }`, where `service` is
`credit_bureau` or `kyc_aml`, and `version` is the case version the page was rendered
from. No case history entry is written. If the re-check finds a decline, the case stays
REFERRED but can only be recommended for a decline; a person then closes it through the
normal approver path.

| Status and code | When |
|---|---|
| 403 `ROLE_NOT_ALLOWED` | the caller is not a loan officer |
| 404 `NOT_FOUND` | no case with this id in the caller's tenant |
| 409 `RECHECK_NOT_AVAILABLE` | the case is not REFERRED, its current decision did not record this service as unavailable, it was already re-checked, or it is recommended for a decline |
| 409 `CONCURRENT_UPDATE` | the case changed since `version`; reload it |
| 409 `IDEMPOTENCY_KEY_REUSED` | the key was used for another service, case or user |
| 422 `VALIDATION_FAILED` | an unknown service, a missing or malformed `version`, an extra field, or a missing or invalid `Idempotency-Key` |
| 503 `DEPENDENCY_UNAVAILABLE` | the service is still down (outage, or no answer within its timeout); nothing is stored and the key stays free for a retry |

### Approving, declining or returning a recommended case

An approver decides a RECOMMENDED case; the case moves to APPROVED, DECLINED or back to
REFERRED, with one history entry, in the same transaction. The body is
`{ version, decision, reasonCode?, note? }`; unknown fields, such as `amount` or
`tenorMonths`, are refused with 422, because the approver can't change the terms.
`version` is the case version the page was rendered from.

| `decision` | Moves the case to | `reasonCode` and `note` | Authority |
|---|---|---|---|
| `approve` | APPROVED, with the recommended or counter-offered terms | `note` optional, no `reasonCode` | the amount being approved is at most the approver's limit and the case's grade is one of the approver's grades |
| `decline` | DECLINED (closed) | both required: `reasonCode` is one of the five review codes, `note` is 1 to 1000 characters | not checked |
| `return` | REFERRED, keeping the earlier recommendation | `note` required | not checked |

The checks run in this order and the first failure answers: the role, the case view,
the version, the status, the recommender, then for an approval the recommendation, the
case's approvability and the authority. A request from a stale page therefore gets
409 `CONCURRENT_UPDATE` (reload the case), even when the case has since moved on.

A successful `return` answers 200 with the case, now REFERRED, even though REFERRED is
outside the approver's usual view: the approver held the case a moment ago. Repeating
the same return gets that answer only while it is still the case's latest move. After
that, and for any other read, a case outside the approver's view answers 403. Each approval stores the approver's limit and
grades as they were when it was checked, so a later change to the authority does not
alter it. The database refuses an approval whose authority, grade or terms differ from
the records, and a decision by the recommender.

Errors, as RFC 9457 problem details:

| Status and code | When |
|---|---|
| 403 `ROLE_NOT_ALLOWED` | the caller is not an approver, or the case is outside the approver's view |
| 403 `SELF_APPROVAL_NOT_ALLOWED` | the caller made the case's current recommendation; applies to approve, decline and return |
| 403 `AUTHORITY_EXCEEDED` | approval only: the amount is above the caller's limit, the grade is outside the caller's grades, or no authority is recorded; the detail names which |
| 404 `NOT_FOUND` | no case with this id in the caller's tenant |
| 409 `INVALID_STATUS_TRANSITION` | the case is not RECOMMENDED |
| 409 `CONCURRENT_UPDATE` | the case changed since `version`, or another decision won; reload it |
| 409 `NOT_APPROVABLE` | approval only: the recommendation is a decline (return the case or decline it), or the case has no risk grade, no sanctions screening or an unverified identity |
| 409 `IDEMPOTENCY_KEY_REUSED` | the key was used for another body, case or user |
| 422 `VALIDATION_FAILED` | an unknown or malformed field, a decline without a reason code or note, a return without a note, a reason code on an approval or return, or a missing or invalid `Idempotency-Key` |

`GET /api/v1/applications/:id` lists the case's `approverDecisions` (newest first),
`actions.decide` (true only for an approver on a RECOMMENDED case) and, for an approver
only, `viewerAuthority`: `{ maxAmount, grades, covers, reason }` for the case's current
recommendation. The page reflects it; the API still decides on POST. The new problem
codes of this release are `AUTHORITY_EXCEEDED`, `SELF_APPROVAL_NOT_ALLOWED`,
`NOT_APPROVABLE` and `OFFER_NOT_AVAILABLE`.

### Offer and acceptance

Offer figures come from the simulated core banking service's quote, not from lending.
`POST /api/v1/applications/:id/offer` sends the offer's terms (the recommended terms of an
auto-approved case, or the terms an approver approved) with the grade's monthly add-on
rate and the product's processing fee rate, and stores what the core returns: interest,
total of payments, processing fee, the regular and final instalment, the value and
maturity dates and the whole schedule. Lending computes none of it. A case has one offer
and it never changes; preparing it again returns the stored offer without asking the
core. The offer carries the quote's reference (starting `SIM-QT-`), is labelled
simulated, and shows the date it was quoted for (due dates are fixed at booking).
`GET /api/v1/applications/:id` returns `offer` (with `differenceFromRequest` when it is not
what was requested), `acceptance`, `actions.prepareOffer` and `actions.acceptOffer`.

| Status | Meaning |
|---|---|
| 403 `ROLE_NOT_ALLOWED` | not a loan officer, or the case is outside the caller's view |
| 409 `OFFER_NOT_AVAILABLE` | prepare: the case is not AUTO_APPROVED or APPROVED, or has no amount to offer. Accept: no offer was prepared yet |
| 409 `INVALID_STATUS_TRANSITION`, `CONCURRENT_UPDATE` | accept: the case is not AUTO_APPROVED or APPROVED, or changed since the `version` sent (the version is checked first) |
| 409 `IDEMPOTENCY_KEY_REUSED` | accept: the key was used for another body, case or user |
| 422 `VALIDATION_FAILED` | accept: `borrowerAccepted` is not `true`, or a missing or invalid `Idempotency-Key` |
| 503 `DEPENDENCY_UNAVAILABLE` | the simulated core banking service (prepare) or e-signature service (accept) is in outage or timed out; nothing was stored and the detail says to try again |

Accepting asks the simulated e-signature service to sign first, with the acceptance's
`Idempotency-Key`, so a retried request gets the same `SIM-ES-` reference. The
acceptance and the move to OFFER_ACCEPTED are then stored in one transaction with a
history entry that names the simulated signature.

The seeded applicants decide as follows when the simulated services work normally
(personal loan v1, rule set v1, scorecard v1):

| Applicant | Amount / tenor | Declared / verified income | Outcome | Score | Grade | Reason codes |
|---|---|---|---|---|---|---|
| Maria Santos | 150000.00 / 24 | 85000.00 / 85000.00 | AUTO_APPROVED | 742 | A | none |
| Joel Reyes | 200000.00 / 24 | 40000.00 / 40000.00 | REFERRED | 612 | C | REF_THIN_FILE, REF_SCORE_BAND |
| Ramon Cruz | 100000.00 / 12 | 70000.00 / 70000.00 | AUTO_DECLINED | not scored | none | KO_SANCTIONS |
| Liza Navarro | 180000.00 / 24 | 60000.00 / 50000.00 | REFERRED | 732 | B | REF_INCOME_MISMATCH |
| Nico Villareal | 150000.00 / 24 | 50000.00 / 50000.00 | REFERRED | 707 | B | REF_DTI |
| Rafael Gomez | 500000.00 / 36 | 120000.00 / 120000.00 | REFERRED | 722 | B | REF_ABOVE_AUTO_LIMIT |

What is simulated: the credit bureau and KYC/AML results (each labelled "Simulated"
in the API, the decision record and the case page), and every applicant. The
scorecard points are this project's own (assumption A-25), not a real lender's.

### Booking an accepted offer

`POST /api/v1/applications/:id/booking` lets loan operations submit the booking of an
OFFER_ACCEPTED case with a synthetic payout destination. The submit stores the booking
with its maker, creates its booking and disbursement keys on the server, and moves the
case to BOOKING_PENDING_CHECK with one history entry. It calls no simulated service.

Errors, as RFC 9457 problem details, for the two codes this release adds to booking:

| Status and code | When |
|---|---|
| 403 `SELF_CHECK_NOT_ALLOWED` | the user who submitted a booking tries to check it; the title is "You can't check your own booking" |
| 409 `RETRY_NOT_AVAILABLE` | a booking or payout retry after a `rejected` or `mismatch` cause; the title is "This can't be retried" and the detail says to escalate the case |

The check and the payout run in the same request. The check is made by a loan operations
supervisor other than the maker. It stores the check, then asks the simulated core banking
service to open the loan account under the booking's key, and compares the account it
returns with the accepted offer: principal, tenor, rates, interest, total of payments,
processing fee, instalment count, and every schedule line's instalment, principal part and
interest part. Dates are not compared, so a booking on a later day than the quote still
agrees. The simulated disbursement service then pays the net proceeds, the principal minus
the processing fee (₱150,000.00 pays ₱147,000.00 after a ₱3,000.00 fee), to the synthetic
destination. Both services are simulations, labelled Simulated in the API.

A check ends in one of three states:

- `DISBURSED`: the account matches the offer and the payout went through.
- `BOOKED`: the account matches the offer, but the payout did not go through. The loan
  account is kept and the payout attempts are listed with their cause. The case reads
  "Booked, not yet disbursed", or "Booked, payout not started" when no payout was tried.
  A payout that is refused or differs from the account also stays BOOKED, with no retry.
- `BOOKING_FAILED`: the core did not book the loan, or the account does not match the
  offer. The cause is stored with the attempt and named in the history entry.

The causes are:

- `unavailable`: the core is in outage (no account was created), or it did not answer in
  time (the outcome is unknown). Only this cause can be retried.
- `rejected`: the core refused the booking, with its code. `ALREADY_BOOKED` names the
  existing account.
- `mismatch`: the account differs from the offer, and the differing field is named.

Loan operations retries an `unavailable` booking with `booking/retry`, using the same key
and request, so the supervisor's check stands and a second account cannot be opened.
Loan operations retries an `unavailable` or missing payout with `disbursement/retry`, using
the same disbursement key, so a payout cannot be made twice. A `rejected` or `mismatch`
cause, for the booking or the payout, has no action in this release: the page and the
error say to escalate.

Submit, check and both retries share one replay rule. A repeat with the same
`Idempotency-Key`, action, body and user returns what that request recorded, with
`Idempotent-Replayed: true`, and calls no service. Once the request has finished, that is
its original response. A repeat that arrives while the request is still paying out returns
what it has recorded so far. The same key used for another action, case, body or user gets
409 `IDEMPOTENCY_KEY_REUSED`.

`GET /api/v1/applications/:id` returns `booking` (the maker, the checker, the destination
and the attempts; `viewerIsMaker` is true only for the user who submitted it), `loanAccount`
(read from the simulated core only when the case stores an account number), `disbursement`
and `recordsAgree`, and the `actions` for submit, check, booking retry and disbursement retry.
The booking's `netProceeds` and `processingFee` are the figures the case page shows before
the check. `recordsAgree` says "Agrees" or "Differs" with the fields for three comparisons: the
decision or approved terms against the offer, the offer against the loan account, and the
payout against the account. Dates are never compared.

The staff console's "Booking exceptions" tab (loan operations and the supervisor) lists the
same rows, worded as the case page words them: "Booking failed" with the cause,
"Booked, not yet disbursed" when the latest payout failed, and "Booked, payout not started"
when no payout was tried.

Retries are manual. Each booking or payout retry is a person's action from the case page or
the exceptions list. There is no automatic retry, no backoff and no circuit breaker, so a
retry costs speed, not integrity. A booking that ends `rejected` or `mismatch` cannot be
submitted again in this release; the case is a dead end and has to be escalated. The
destination is checked for its format only: there is no customer account lookup.

## Develop on your host

Run the apps from your machine, with only the database in Docker.

1. Install Node.js 22.9 or later, then turn on pnpm through corepack. The pnpm version
   comes from `packageManager` in `package.json`.

   ```bash
   corepack enable
   ```

2. Install the dependencies from the repository root:

   ```bash
   pnpm install
   ```

3. Stop the Compose app services if they are running, because `pnpm dev` uses the same
   ports. The database keeps running:

   ```bash
   docker compose stop api backoffice admin
   ```

4. Start the database on its own (it is already running if you did step 3):

   ```bash
   docker compose up -d --wait postgres
   ```

5. On a fresh database only (one that has never had the stack's step 4), build once and
   apply the migrations and the seed:

   ```bash
   pnpm build
   ```

   ```bash
   pnpm --filter @whitebank-lending-mvp/api run prepare-database
   ```

6. Start everything in watch mode:

   ```bash
   pnpm dev
   ```

   This runs the API (3000), staff console (3001), admin console (3002) and customer
   placeholder (3003). The API reads `.env.example`, then `.env`, through Node's
   `--env-file`.

### Run the checks

With the database running (step 4 above), run these from the repository root:

```bash
pnpm build
```

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

The tests need only the Compose Postgres. They create and use their own databases,
`whitebank_test` (API) and `whitebank_test_base` (base package), and never touch
the `whitebank` database that holds the seed. `pnpm test:cov` runs the same tests with
coverage reports.

The browser journeys are not part of `pnpm test`. They need the e2e stack and Chromium:
see `apps/e2e/README.md`. The workflow `.github/workflows/e2e.yml` runs them on a fresh
e2e stack when someone starts it by hand; it does not run on push or on pull request.

## Smoke check

With the stack running, `scripts/smoke-local.sh` (bash and curl) waits for the API,
signs in as each seeded user, checks each console's landing endpoint, checks that
a staff token is refused by the admin endpoint and the admin token by the staff
endpoint, checks that both `/sign-in` pages load, and checks that every published port is
bound to `127.0.0.1`. It prints PASS or FAIL per
check and exits non-zero if any check fails.

```bash
scripts/smoke-local.sh
```

It signs each user in once per run. Because of the sign-in limit, wait a minute
before running it again.

## What is simulated or not built yet

- All data is synthetic: staff, applicants, the personal loan product and rule set v1.
- Built: application capture, the automated decision, the case list and case page,
  and the replay check, referral review, approvals, the offer and acceptance, the
  booking and its check, the booking and payout retries, the booking exceptions list,
  and the loan account, schedule, disbursement and records-agree views on the case page,
  and the admin console's switch for each simulated service's mode, with its record.
  Also built: the case page's four tabs, the case list paged 20 at a time, and the admin
  console's read-only Users and roles and Credit policy pages.
  The shell's sidebar (or top-bar menu) always lists the features not built yet under
  "Not in this release", as plain text with no links: the customer site, the real
  credit bureau and KYC/AML, and real core banking and payouts. The admin console also
  lists editing users and editing the credit policy.
- The credit bureau, KYC/AML screening, core banking, e-signature and disbursement are
  simulations behind interfaces in `packages/contracts`, labelled as simulated.
  No real provider is called. The case page labels the core banking and the payout as
  Simulated, and the synthetic destination as Synthetic. Their records and fault modes are
  described in [docs/simulated-core.md](docs/simulated-core.md).
- The customer site is a placeholder page. It has no sign-in and no application form.
- Sign-in is for local testing only: no SSO and no MFA.

## Known limitations

- A session token cannot be revoked before it expires (30 minutes by default).
  Signing out deletes the cookie only. The token never reaches page scripts, and the
  API re-reads the user on every request, so a deactivated user or a changed role
  takes effect on their next request.
- Sign-in is limited to 5 attempts per email per minute. Someone who knows an
  account's email can lock it out of sign-in for up to 60 seconds.
- There is also a ceiling of 60 sign-in attempts per minute per network address.
  Every sign-in reaches the API from a console's server, so this is one shared
  ceiling per console: a flood of attempts can block sign-in for everyone on that
  console for up to 60 seconds.
- The sign-in limits are kept in memory, so they are correct for one API instance only.
- A simulated service's live mode is kept in memory by each API instance, and modes are
  global, not per tenant (ADR-006, R2 and R5). With more than one API instance, a mode
  switched on one instance would not reach the others.
- The mode-change limit (10 per administrator per 60 seconds) is kept in memory and counted
  in fixed 60-second windows, so it is correct for one API instance only. Up to 20 changes
  can fall within 60 seconds when they straddle a window boundary.
- `/session/end` is a GET request that deletes the session cookie, so another site
  can sign a user out. The worst case is a sign-in prompt.
- The local run serves the consoles over plain HTTP with `COOKIE_SECURE=false`.
  Anything beyond a local demo needs HTTPS and `COOKIE_SECURE=true`.
- The database trigger that makes product versions and rule sets immutable does not
  fire on `TRUNCATE`, so a database owner can still empty those tables. The
  application never issues `TRUNCATE`; only the tests do.
- Reading a case with a stored loan account asks the simulated core for it, so the read can
  wait up to `SIM_SERVICE_TIMEOUT_MS` while the core is in `timeout` mode. The page shows the
  cause; nothing is hidden.
- Browser journeys (Playwright, Chromium, desktop and phone widths) in `apps/e2e` cover
  sign-in, going back and signing out, each console's first page and an unknown address,
  application capture, outcomes and the decision record, duplicates, unauthorized access,
  the case page's tabs, the bureau outage, the booking timeout with its safe retry and the
  Booking exceptions tab, older cases on the list, and the admin console's read-only pages.
  See `apps/e2e/README.md`. A failed payout (Booked, not yet disbursed) and its retry have
  no browser journey yet, so check them by hand.
- Only the Applicant field of the New application form is the styled list. The other form
  selects are still native browser selects.

## Third-party assets

Three font families are bundled in `packages/ui/src/fonts/` so the consoles load no font
from a service at runtime: Bricolage Grotesque, Manrope and JetBrains Mono. All three are
under the SIL Open Font License 1.1, and the licence text sits beside each font. The source
commit, file sizes, checksums and copyright lines are in `packages/ui/src/fonts/README.md`.

## Where things live

| Change | Location |
|---|---|
| API bootstrap, config, module wiring | `apps/api/src/` |
| Feature modules, entities, migrations, seed | `packages/base/src/` |
| Shared decorators, DTOs, guards, API types | `packages/core/src/` |
| Port interfaces for external systems | `packages/contracts/src/` |
| Staff console | `apps/backoffice/` |
| Admin console | `apps/admin/` |
| Customer placeholder | `apps/web/` |
| Shared React components | `packages/ui/src/` |

Specs are in `openspec/specs/`, binding decisions in `docs/adr/`, and work items in
`BACKLOG.md`. Sign-in and sessions are described in `docs/adr/002-staff-sign-in-and-sessions.md`.
