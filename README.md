# WhiteBank Lending MVP

A staff-facing lending system for a fictional bank, built for a take-home assessment.
It runs entirely on your machine with synthetic data. Nothing here is real, and no
real provider is ever called.

This first slice (AIM-1) is a walking skeleton: a database with seed data, an API
that signs staff in and enforces roles, a staff console and an admin console, all
started with one command. Loan features arrive in later backlog items (see BACKLOG.md).

## Prerequisites

- Docker with Docker Compose v2.24 or later (`docker compose version`).
- Node.js 22.9 or later and pnpm, only if you want to run `pnpm dev` or `pnpm test`
  on your host. Get pnpm through corepack: `corepack enable`. The version comes
  from `packageManager` in `package.json`.

## Start everything

From the repository root, with no `.env` file:

```bash
docker compose up --build
```

This starts Postgres, applies the migrations, loads the seed, then starts the API
and both consoles. Wait until the API, staff console and admin console report
healthy. To run it in the background and wait for that, use
`docker compose up --build -d --wait`.

| What | Address |
|---|---|
| Staff console (backoffice) | http://localhost:3001 |
| Admin console | http://localhost:3002 |
| API | http://localhost:3000/api |
| API documentation (Swagger) | http://localhost:3000/api/docs |
| API health | http://localhost:3000/api/health |
| Postgres (host port) | localhost:5433 |

The customer site (`apps/web`) is a placeholder and is not part of the Compose stack.

## Seeded accounts

Every account uses the demo password `WhiteBank-Demo-2026` (from `SEED_DEMO_PASSWORD`
in `.env.example`). All data is synthetic.

| Name | Email | Role | Console |
|---|---|---|---|
| Paolo Tan | paolo.tan@whitebank.test | Loan officer | Staff console |
| Rina Aquino | rina.aquino@whitebank.test | Approver | Staff console |
| Ben Castro | ben.castro@whitebank.test | Approver | Staff console |
| Marco Bautista | marco.bautista@whitebank.test | Loan operations | Staff console |
| Ella Reyes | ella.reyes@whitebank.test | Loan operations supervisor | Staff console |
| Leo Santiago | leo.santiago@whitebank.test | Tenant administrator | Admin console |

Each account can sign in only to its own console. Sign-in is limited to 5 attempts
per email per minute.

## Stop, restart and reset

- `docker compose down` stops the stack and keeps the data. Starting it again keeps
  one copy of the seed.
- `docker compose down -v` also deletes the database volume. The next `up` starts
  from a fresh seed. Do this after changing `SEED_DEMO_PASSWORD`: the seed never
  updates rows that already exist.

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

The credit bureau and the KYC/AML screening are simulations that run inside the
API. Each gives the same fixed result for each seeded applicant every time, and
neither ever contacts a real provider or a real watchlist. Their results are
labelled "Simulated" in the API, in the decision record and in the console.

The simulated core banking and disbursement services run inside the API too. They
are described in [docs/simulated-core.md](docs/simulated-core.md).

Each service has its own fault mode, set with an environment variable:

| Variable | Values | Default |
|---|---|---|
| `SIM_CREDIT_BUREAU_MODE` | `normal`, `outage`, `timeout` | `normal` |
| `SIM_KYC_AML_MODE` | `normal`, `outage`, `timeout` | `normal` |
| `SIM_CORE_BANKING_MODE` | `normal`, `outage`, `timeout`, `timeout_after_commit` | `normal` |
| `SIM_DISBURSEMENT_MODE` | `normal`, `outage`, `timeout` | `normal` |
| `SIM_SERVICE_TIMEOUT_MS` | whole milliseconds, 100 to 10000 | `3000` |

- `normal`: the service answers with its fixed result.
- `outage`: every call to the service fails at once as unavailable.
- `timeout`: the service gives no answer. For the credit bureau and KYC/AML, the call
  is treated as unavailable once `SIM_SERVICE_TIMEOUT_MS` has passed. Core banking and
  disbursement calls wait for the caller's own deadline instead; `SIM_SERVICE_TIMEOUT_MS`
  does not apply to them.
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

Or put the variable in `.env` (values there win over `.env.example`). The modes
are fixed when the API starts, so change them and restart the API. The admin
console control to switch a mode without a restart arrives with AIM-9.

## Applications and automated decisions

A loan officer captures a personal loan application for a seeded applicant, and the
API decides it in the same request: knockouts, then a scorecard on the simulated
bureau data, then the score bands and referral triggers. Each case keeps its history
and an immutable decision record that can be replayed to the same outcome. Staff
sign in on the staff console (3001) and reach the case list from the landing page.

| Endpoint | Who may call it |
|---|---|
| `GET /api/applications/form-options` | loan officer |
| `POST /api/applications` (needs an `Idempotency-Key` header; 201, or 200 with `Idempotent-Replayed: true` for a repeat) | loan officer |
| `GET /api/applications` (the cases in the caller's role view, newest first, at most 200) | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/applications/:id` (the case, its decision and its history, newest first) | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/applications/:id/decision-record/replay` (recomputes the decision from its stored inputs and versions) | loan officer, approver, loan operations, loan operations supervisor |

A case outside the caller's role view answers 403 `ROLE_NOT_ALLOWED`; an unknown id
answers 404. In this release the loan officer sees every case, the approver sees
RECOMMENDED, APPROVED and DECLINED, and loan operations and its supervisor see
OFFER_ACCEPTED, BOOKING_PENDING_CHECK, BOOKING_FAILED, BOOKED and DISBURSED.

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

## Develop on your host

Start only the database, then run the apps from your machine:

```bash
docker compose up -d --wait postgres
pnpm install
pnpm dev
```

`pnpm dev` runs the API (3000), staff console (3001), admin console (3002) and
customer placeholder (3003). The Compose `api`, `backoffice` and `admin` services
use the same ports, so stop them first (`docker compose down`, then start postgres
again). The API reads `.env.example`, then `.env`, through Node's `--env-file`.
On a fresh database, run the migrations and the seed once:

```bash
pnpm build
pnpm --filter @whitebank-lending-mvp/api run prepare-database
```

Run the checks from the root:

```bash
docker compose up -d --wait postgres
pnpm build
pnpm lint
pnpm test
```

The tests need only the Compose Postgres. They create and use their own databases,
`whitebank_test` (API) and `whitebank_test_base` (base package), and never touch
the `whitebank` database that holds the seed.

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
  and the replay check. Not built yet: referral review, approvals, offers and
  e-signature, booking and disbursement. Each console's landing page lists what is
  planned and which backlog item delivers it.
- The credit bureau, KYC/AML screening, core banking and disbursement are
  simulations behind interfaces in `packages/contracts`, labelled as simulated.
  E-signature does not exist yet; when it arrives it will be a simulation too.
  No real provider is called. Core banking and disbursement have no screens or
  booking flow yet; their records and fault modes are described in
  [docs/simulated-core.md](docs/simulated-core.md).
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
- `/session/end` is a GET request that deletes the session cookie, so another site
  can sign a user out. The worst case is a sign-in prompt.
- The local run serves the consoles over plain HTTP with `COOKIE_SECURE=false`.
  Anything beyond a local demo needs HTTPS and `COOKIE_SECURE=true`.
- The database trigger that makes product versions and rule sets immutable does not
  fire on `TRUNCATE`, so a database owner can still empty those tables. The
  application never issues `TRUNCATE`; only the tests do.
- The page behaviour of the consoles (layout at phone and desktop width, the
  sign-in and landing screens) is checked by hand only. There are no browser
  tests yet.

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
