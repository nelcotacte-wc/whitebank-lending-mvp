# Proposal: AIM-7 + AIM-8 Book an accepted loan with maker-checker, then disburse it

## Why

AIM-7 and AIM-8 (BACKLOG.md, Must, slice 4b) take an OFFER_ACCEPTED case to DISBURSED. Slice
4a put the simulated core and the simulated disbursement service on `main`, but nothing on the
lending side calls them yet. After slice 3, an accepted case therefore has no next step.

This slice delivers mechanics capability 5 (booking integrity) and the booking half of
capability 6 (a core timeout recovered by a safe retry). It also closes F1 and F2 end to end.
Every rule follows ADR-003, Accepted by the product owner on 2026-11-28.

## What Changes

- **Submit a booking (AIM-7, maker):**
  - Loan operations submits the booking for an OFFER_ACCEPTED case, after a confirmation that
    shows the pre-booking checklist and the offer figures. The checklist is: approved or
    auto-approved, offer accepted, signed.
  - Loan operations also enters the borrower's synthetic settlement account, the payout
    destination (ADR-003 R6). Following BKG-001, the destination is entered before the case
    goes to the checker.
  - The API creates and stores two keys: booking key B and disbursement key D (R3).
  - The case moves OFFER_ACCEPTED → BOOKING_PENDING_CHECK.
- **Check and book (AIM-7, checker):**
  - A loan operations supervisor who is not the maker checks the booking, after a
    confirmation showing the figures, the net proceeds and the destination. The server
    compares user ids in the move's transaction, and the database also refuses a check by the
    maker. The refusal is 403 `SELF_CHECK_NOT_ALLOWED`.
  - The API calls `CoreBankingPort.createLoanAccount` with B and a deadline, outside any
    transaction (R5).
  - It compares the returned account with the accepted offer on money figures only, line by
    line (R7).
  - The case moves to BOOKED, and the loan account number is stored.
- **Booking failure and retry (AIM-7, with the booking half of AIM-9):**
  - If the core is unavailable, refuses the request, or returns figures that differ from the
    offer, the case moves to BOOKING_FAILED with a stored cause: `unavailable`, `rejected` or
    `mismatch` (R4).
  - A timeout is recorded as "outcome unknown". Only `unavailable` can be retried. Loan
    operations does it, the maker included, with the same B and request, and the
    supervisor's check stands.
  - `rejected` and `mismatch` have no action in this release. The page shows the cause and
    says to escalate.
- **Disburse (AIM-8):**
  - In the same request, after BOOKED commits, the API calls `DisbursementPort.disburse`
    with D, the stored destination and the net proceeds: principal minus the processing fee,
    both read from the booked account (R1, R2).
  - The payout is checked against the account and the stored figure, and the case moves to
    DISBURSED.
  - Every move records the staff user whose request caused it as its history actor: the
    supervisor for the check and its payout, and loan operations for a retry. No reason text
    names a person (ADR-003 amendment, 2026-11-28).
  - A failed payout leaves the case BOOKED. The attempt is stored with its cause, and loan
    operations retries with D (R8). A booked case whose payout never started ("Booked, payout
    not started") can be retried the same way.
- **Concurrency and idempotency:**
  - Submit, check, retry booking and retry payout each take an `Idempotency-Key` header. A
    repeat with the same key, action, body and user gets the original result with 200 and
    changes nothing, as submit does (ADR-003 R3, amended 2026-11-28). The same key with
    another action, body or user gets 409 `IDEMPOTENCY_KEY_REUSED`.
  - Every move starts from a stated version, and the loser gets 409 `CONCURRENT_UPDATE`. No
    lock or transaction is held across a call to the core or the payout service.
  - B and D are unique in the database, and the core's ledger replays them.
- **Records agree (G-21, capability 5):**
  - The case page shows the loan account and schedule, read from the core through the port and
    labelled "Simulated".
  - It shows the disbursement: reference, net amount, the fee deducted and the destination.
  - It shows a field-by-field "records agree" result covering the decision record, the offer,
    the account and the payout.
- **Booking exceptions:** the case list gains a "Booking exceptions" filter for loan operations
  and the supervisor. It lists cases in BOOKING_FAILED with their cause, booked cases whose
  payout failed ("Booked, not yet disbursed") and booked cases whose payout never started
  ("Booked, payout not started") (R4, R8).
- **Simulated disbursement:** `DisburseRequest` gains a required `destinationAccount`, a
  synthetic account number of 10 to 16 digits. The service validates it, stores it and
  returns it, and the key fingerprint includes it.
- **Boundary rule (G-16 carry-over from 4a):** a lint rule stops `packages/base` and the lending
  modules in `apps/api` from importing the simulated core's entities. Lending reaches the core
  only through the ports.
- **Docs:**
  - ADR-003 (Accepted) is part of this change.
  - ADR-002 is marked Accepted (G-15).
  - The README lists the new endpoints.
  - The lifecycle README's planned table and AIM-8's and AIM-9's stories in BACKLOG.md are
    aligned with ADR-003. AIM-9 keeps the admin-console fault control and the demo.

## Architecture

**Implements** (docs/architecture/):

| Section | What this slice builds |
|---|---|
| §5 Data | `BookingRequest` with maker, checker, keys B and D, and the failure cause. `LoanReference` and `DisbursementReference` as stored outcomes, and `booking_request_outcomes`, each request's own result record. All are append-only |
| §6 Lifecycle | The rows OFFER_ACCEPTED → BOOKING_PENDING_CHECK, BOOKING_PENDING_CHECK → BOOKED / BOOKING_FAILED, BOOKING_FAILED → BOOKED, and BOOKED → DISBURSED, with their guards |
| §8a, §8b | F1 and F2 from OFFER_ACCEPTED to DISBURSED |
| §8c | Booking with a core timeout after commit, then a safe retry with the same key |
| §9 Security | Maker-checker on booking in the service and the database; idempotent book and disburse; one account per application; version-checked moves; confirmation before book and disburse |

**Closes:**
- **G-4:** net disbursement (ADR-003 R1).
- **G-5:** one check books and pays out (R2).
- **G-11:** one BOOKING_FAILED with a cause, retried by loan operations (R4). Slice 2's planned
  table and AIM-9's story are aligned.
- **G-14:** a version check with no lock held across the call, and a deadline on every booking
  and payout call, with a test (R5).
- **G-21:** the money-figure comparison at booking and at payout (R7).
- **G-24:** a synthetic destination entered with the booking and passed to the port (R6).
- **G-15:** ADR-002 is Accepted.
- **G-16 (code-boundary part):** the lint rule. The decisions.md entry stays with AIM-21.

**Records:**
- **G-3:** the AML re-screen before disbursement stays deferred (AIM-18).
- **G-18:** booking is always maker-checked.

**Departures from the architecture:**
- **Retry actor in §6 and slice 2's table.** §6 already says loan operations. Slice 2's planned
  table says the supervisor; this change corrects the table to match §6 and ADR-003 R4.
- **BOOKING_FAILED gains a third cause, `mismatch` (§6 names `unavailable` and `rejected`).**
  R7 can find a difference after the core has already created the account. Retrying would
  replay the same account, so the case stops in BOOKING_FAILED with the account number
  stored.
- **A failed payout has no status of its own (§6 draws BOOKED → DISBURSED only).** The case
  stays BOOKED, with an append-only attempt record and a loan operations retry (R8). §6 has
  no failure path for the payout at all, so this adds one without a new status.
- **Payout destination (§4, §5).** `DisbursementPort` gains a destination field, and lending
  stores a synthetic settlement account. §5 lists settlement accounts as core data, Deferred
  (G-26). With no customer accounts in the simulated core, lending holds the synthetic
  destination for this release.
- **No system actor on booking and payout moves (§6, §8).** §6 has the system make
  BOOKING_PENDING_CHECK → BOOKING_FAILED and BOOKED → DISBURSED. Here every one of those
  moves records the staff user whose request caused it, with their role:
  - the supervisor, for the check and its payout;
  - loan operations, for a booking retry, the payout that follows it, and a payout retry.

  History then has a structured actor and role (WF-011, PLT-004), not a name inside the
  reason text. This is the product owner's decision of 2026-11-28, recorded as an amendment
  to ADR-003.
- **A replay returns the original result (ADR-003 R3, amended; differs from slice 3).** Slice
  3's actions answer a replay with the case as it is at the time of the repeat. Here a replay
  returns exactly the first response, rebuilt from the records that request wrote, as
  loan-applications submit does. The product owner decided this on 2026-11-28 and amended R3.
  §9's "replay or `IDEMPOTENCY_KEY_REUSED`" is unchanged.
- **Lending stores two payout figures (§5, P2).** §5 and P2 say lending keeps only references
  to the core's records. The booking attempt also stores the processing fee and the net
  amount taken from the booked account, and the payout attempt stores the amount paid.
  - ADR-003 R1 makes the net amount lending's payout instruction, and every retry must send
    the identical figure (R3, R5).
  - These are copies of the core's figures for comparison and retry. They are not a schedule
    or a balance, and the case page still reads the account and schedule from the core.

## Capabilities

### New Capabilities
- `loan-booking`: submitting a booking with the checklist and destination, the supervisor's
  check (maker ≠ checker), creating the core account with key B and a deadline, the
  comparison with the offer, BOOKING_FAILED and its causes, the loan operations retry, the
  idempotency and concurrency of these actions, the booking panels and confirmations, and the
  booking exceptions list.
- `loan-disbursement`: the payout under the supervisor's check, the net amount, the
  destination, the payout comparison, a failed payout left BOOKED with its retry, and the loan
  account, schedule, disbursement and "records agree" view on the case page.

### Modified Capabilities
- `application-lifecycle`: the transition table gains five booking and payout moves, each
  made by a staff role. BOOKED → DISBURSED names two roles. The "planned for a later release"
  scenario now uses withdrawal (AIM-15), the only planned move left. The history requirement
  gains the F1 booking and payout entries, each with its staff actor and role.
- `role-access`: the "every role against every endpoint" table gains the four new endpoints.
- `simulated-disbursement`: the request carries a destination account, which is validated,
  stored, returned and part of the key comparison.

The deltas for `application-lifecycle` and `role-access` restate the requirements as slice 3
leaves them. Task 1.1 checks them against `main` after the merge.

## Impact

**Modules:**

| Module | Change and why |
|---|---|
| `packages/contracts` | `DisburseRequest.destinationAccount` and `Disbursement.destinationAccount` (R6) |
| `packages/core` | Problem codes `SELF_CHECK_NOT_ALLOWED` (403) and `RETRY_NOT_AVAILABLE` (409). API types for the booking, the check, attempts, the loan account view and the disbursement view. `CaseActions` gains the booking actions |
| `packages/base` | New feature module `booking`: submit, check, retry booking, retry payout and the records-agree comparison. Five transition rows with guards. One migration for four append-only tables, the maker-checker trigger, uniques on B, D and the outcomes, and the grants |
| `apps/api` | Four endpoints on the applications controller. The simulated disbursement adapter, its validation and its `core_sim` migration for the destination column. The lint boundary rule and its permanent regression test |
| `apps/backoffice` | Case page panels and Server Actions for submit, check, retry booking and retry payout, with confirmations. The loan account and disbursement panels. The booking exceptions filter on the case list |
| `packages/ui` | Reuses slice 3's `ConfirmDialog`, `OfferFigures` and `SimulatedBadge`. Adds a schedule table component |

**API:**
- `POST /api/v1/applications/:id/booking`: loan operations, with `Idempotency-Key`. The body has
  the destination account and the version the page showed.
- `POST /api/v1/applications/:id/booking/check`: loan operations supervisor, with
  `Idempotency-Key`.
- `POST /api/v1/applications/:id/booking/retry`: loan operations, with `Idempotency-Key`.
- `POST /api/v1/applications/:id/disbursement/retry`: loan operations, with `Idempotency-Key`.
- `GET /api/v1/applications/:id` adds `booking` (maker, checker, destination, attempts),
  `loanAccount` (read from the core with a deadline), `disbursement` and `recordsAgree`.
- `GET /api/v1/applications` takes `?view=booking-exceptions`.

**Database:**
- One lending migration adds `bookings`, `booking_checks`, `booking_request_outcomes` and
  `booking_attempts`. They are
  append-only with INSERT and SELECT grants only, plus:
  - one booking per application, tied to the case's accepted offer;
  - a trigger refusing a check by the maker;
  - unique keys B and D, and unique client keys;
  - at most one successful booking attempt and one successful payout attempt per booking.
- One `core_sim` migration adds `destination_account` to the simulated disbursements, with its
  check. No row is backfilled, since no disbursement exists outside tests.
- No applied migration is edited, and no status migration is needed, because all 13 statuses
  exist.

**Dependencies:**
- No external package is added.
- **Slice 3 must be on `main` first** (`aim-4-5-6-recommend-approve-accept`): OFFER_ACCEPTED,
  `offers`, `offer_acceptances`, the idempotency helpers and `ConfirmDialog`. No code is
  written until slice 3 is merged to `main` and `main` is merged into this branch (merge, not
  rebase). Task 1.1 is the gate.

**Non-negotiables exercised:**
- Maker-checker by user id, in the move's transaction and in the database.
- Idempotent book and disburse: keys plus database uniqueness plus the core's ledger.
- Version-checked concurrent moves.
- History with every move, in the same transaction.
- Exact money, with every figure the borrower repays from the core (P2, ADR-001 R7).
- Simulated services behind ports with fault modes, labelled.
- Confirmation before book and disburse. Synthetic data only.

**Out of scope:**
- The AML re-screen (AIM-18, G-3).
- The disclosure statement (AIM-11).
- Third-party and split payouts (BKG-003).
- A resolution path for `rejected` or `mismatch`.
- The admin-console fault control (AIM-9).
- Straight-through booking (G-18).
- Reconciliation reports.
