# WhiteBank Lending MVP

A staff-facing lending system for a fictional bank, built for a take-home assessment.
It runs entirely on your machine with synthetic data. Nothing here is real, and no
real provider is ever called.

A personal loan goes from application to disbursement here: a loan officer captures and
offers it, loan operations books it, a loan operations supervisor checks the booking, and
the simulated payout follows. The database has seed data, the API signs staff in and
enforces roles, and a staff console and an admin console are started with one command.
The admin console's simulated-service controls are not built yet (AIM-9; see BACKLOG.md).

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
| API | http://localhost:3000/api/v1 |
| API documentation (Swagger) | http://localhost:3000/api/docs |
| API health | http://localhost:3000/api/health |
| Postgres (host port) | localhost:5433 |

Business endpoints are versioned in the path (ADR-005), so they are served under
`/api/v1/`. Health (`/api/health`) and the API documentation (`/api/docs`) have no
version. An unversioned business path, such as `/api/applications`, answers 404.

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

Or put the variable in `.env` (values there win over `.env.example`). The modes
are fixed when the API starts, so change them and restart the API. The admin
console control to switch a mode without a restart arrives with AIM-9.

To see a failed booking, prepare and accept an offer with the stack in `normal` mode, then
restart only the API with `SIM_CORE_BANKING_MODE=outage`. Submit and check the booking: the
case moves to BOOKING_FAILED with the cause `unavailable`. Set the mode back to `normal`,
restart the API, and loan operations can retry the booking. For a failed payout, use
`SIM_DISBURSEMENT_MODE=outage` instead: the case stays BOOKED, and loan operations retries the
payout. The case page and the booking exceptions list say which of the two it is.

## Applications and automated decisions

A loan officer captures a personal loan application for a seeded applicant, and the
API decides it in the same request: knockouts, then a scorecard on the simulated
bureau data, then the score bands and referral triggers. Each case keeps its history
and an immutable decision record that can be replayed to the same outcome. Staff
sign in on the staff console (3001) and reach the case list from the landing page.

| Endpoint | Who may call it |
|---|---|
| `GET /api/v1/applications/form-options` | loan officer |
| `POST /api/v1/applications` (needs an `Idempotency-Key` header; 201, or 200 with `Idempotent-Replayed: true` for a repeat) | loan officer |
| `GET /api/v1/applications` (the cases in the caller's role view, newest first, at most 200) | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/applications?view=booking-exceptions` (within the caller's role view, the BOOKING_FAILED cases and the BOOKED cases with no successful payout, newest first, at most 200; each row carries `bookingException` with its `kind`, `label` and `cause`; any other `view` value answers 422 `VALIDATION_FAILED`) | loan operations and its supervisor; the loan officer also gets these rows, because its view holds every status; an approver gets an empty list; the tenant administrator gets 403 `ROLE_NOT_ALLOWED` |
| `GET /api/v1/applications/:id` (the case, its decision and its history, newest first) | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/applications/:id/decision-record/replay` (recomputes the decision from its stored inputs and versions) | loan officer, approver, loan operations, loan operations supervisor |
| `POST /api/v1/applications/:id/recommendation` (needs an `Idempotency-Key` header; 200 with `{ "case": ... }`, also for a repeat, which adds `Idempotent-Replayed: true`) | loan officer |
| `POST /api/v1/applications/:id/approval-decision` (approve, decline or return a RECOMMENDED case; needs an `Idempotency-Key` header; 200 with `{ "case": ... }`, also for a repeat, which adds `Idempotent-Replayed: true`) | approver |
| `POST /api/v1/applications/:id/offer` (prepares the offer of an AUTO_APPROVED or APPROVED case from the simulated core's quote; no body and no `Idempotency-Key`; 201 with the offer, or 200 with the stored offer when the case already has one) | loan officer |
| `POST /api/v1/applications/:id/offer-acceptance` (records that the borrower accepted the offer, signed with the simulated e-signature, and moves the case to OFFER_ACCEPTED; body `{ "version", "borrowerAccepted": true }`; needs an `Idempotency-Key` header; 200 with `{ "case": ... }`, also for a repeat, which adds `Idempotent-Replayed: true`) | loan officer |
| `POST /api/v1/applications/:id/booking` (submits the booking of an OFFER_ACCEPTED case and moves it to BOOKING_PENDING_CHECK; body `{ "version", "destinationAccount" }`, where `destinationAccount` is a synthetic settlement account of 10 to 16 digits; needs an `Idempotency-Key` header (a UUID); 200 with `{ "applicationId", "status", "version", "outcome" }`, also for a repeat with the same key, action, body and user, which adds `Idempotent-Replayed: true`) | loan operations |
| `POST /api/v1/applications/:id/booking/check` (checks the booking of a BOOKING_PENDING_CHECK case: books the loan in the simulated core banking service under the booking's key, compares the account with the accepted offer, then pays out the net proceeds, the principal minus the processing fee, to the synthetic destination in the same request; body `{ "version" }`; needs an `Idempotency-Key` header (a UUID); 200 with `{ "applicationId", "status", "version", "outcome", "payout"? }`, the status being DISBURSED, BOOKED (payout not made) or BOOKING_FAILED with a stored cause; a repeat with the same key, action, body and user returns what the request recorded, with `Idempotent-Replayed: true`) | loan operations supervisor; never the user who submitted the booking (403 `SELF_CHECK_NOT_ALLOWED`) |
| `POST /api/v1/applications/:id/booking/retry` (retries the booking of a BOOKING_FAILED case whose cause is `unavailable`, with the same booking key and request, so the earlier check stands; body `{ "version" }`; needs an `Idempotency-Key` header (a UUID); on success the case moves to BOOKED and the payout follows in the same request; same 200 shape and replay as the check) | loan operations (the maker may retry) |
| `POST /api/v1/applications/:id/disbursement/retry` (retries the payout of a BOOKED case whose latest payout failed as `unavailable`, or was never started, with the same disbursement key, destination and net amount; body `{ "version" }`; needs an `Idempotency-Key` header (a UUID); the same key cannot pay twice; 200 with `{ "applicationId", "status", "version", "outcome" }`, status DISBURSED or BOOKED if the payout fails again) | loan operations (the maker may retry) |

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
  and the replay check, referral review, approvals, the offer and acceptance, the
  booking and its check, the booking and payout retries, the booking exceptions list,
  and the loan account, schedule, disbursement and records-agree views on the case page.
  Not built yet: the admin console's simulated-service controls (AIM-9). Each console's
  landing page lists what is planned and which backlog item delivers it.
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
- Browser journeys (Playwright, Chromium, desktop and phone widths) cover sign-in and
  landing, application capture, outcomes and the decision record, duplicates and
  unauthorized access, in `apps/e2e`; see `apps/e2e/README.md`. The booking, payout and
  exceptions screens (slice 4b) have no browser journey yet, so check them by hand.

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
