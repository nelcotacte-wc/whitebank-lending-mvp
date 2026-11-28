# Design: AIM-7 + AIM-8 Book an accepted loan with maker-checker, then disburse it

## Context

See proposal.md for the why, and ADR-003 for the binding rules (R1 to R8, and its 2026-11-28
amendments). Everything this design builds on is listed below. Slice 3's items are marked:
they reach this branch only at the gate (task 1.1).

- **Status machine** (`packages/base/src/application-lifecycle/`):
  - `APPLICATION_TRANSITIONS` (`transitions.ts`) has rows `{ from, to, actor, guard? }`.
    `actor` is a list of staff roles (`readonly Role[]`) or `'system'`.
  - A staff `case_events` row requires the user and the role. A system row may carry neither.
  - `ApplicationLifecycle.move(manager, { applicationId, tenantId, from, to, actor,
    expectedVersion, reason, changes })` does the lookup, the actor check and the guard. It
    then makes a conditional update and appends the event, all on the caller's manager.
  - The status CHECK already holds all 13 statuses.
- **Visibility:** `CASE_VIEWS` (`packages/base/src/applications/case-views.ts`) already gives
  loan operations and the supervisor OFFER_ACCEPTED, BOOKING_PENDING_CHECK, BOOKING_FAILED,
  BOOKED and DISBURSED. The loan officer sees every status. No change is needed.
- **Ports (slice 4a, on `main`):**
  - `CoreBankingPort.createLoanAccount` and `findLoanAccount`. Their key ledger replays the
    same key and request, and refuses a reused key with `IDEMPOTENCY_KEY_REUSED`, or a new key
    for a booked reference with `ALREADY_BOOKED` plus `existingReference`.
  - `timeout_after_commit` commits and then never answers.
  - `DisbursementPort.disburse` with one payout per account and a key ledger, and the modes
    `normal`, `outage` and `timeout`.
  - Adapters in `apps/api/src/adapters/{core-banking,disbursement,core-sim}/`. The payout
    request fingerprint is `fingerprintDisburse` (`core-sim/request-fingerprint.ts`).
  - `PortCallOptions.signal` is optional.
- **Deadline:**
  - Slice 2's `ServiceCaller` is private to the bureau and KYC/AML calls.
  - Slice 3 adds `callWithDeadline(timeoutMs, invoke)` in `decisioning/port-deadline.ts`. It
    gives `available` with the result, or `unavailable` with a cause, and throws anything else.
    **(slice 3)**
  - The deadline is `SERVICE_TIMEOUT_MS`, from `SIM_SERVICE_TIMEOUT_MS`, default 3000.
- **Idempotency:**
  - Submit (`submit-application.service.ts`) is the reference. It looks the key up, replays
    only when both the stored user and the stored fingerprint match, and otherwise raises
    `IdempotencyKeyReusedError`. A replay answers 200 with the original case and creates
    nothing (loan-applications spec).
  - Slice 3 moves the fingerprint helpers into `packages/base/src/idempotency/`. **(slice 3)**
- **Offer and acceptance:** `offers` (with `UNIQUE (id, application_id, tenant_id)`, the figures, and the
  `schedule` jsonb as the core returned it) and `offer_acceptances` (`offer_id` unique).
  **(slice 3, design D8)**
- **Console:** `ConfirmDialog`, `OfferFigures` and `SimulatedBadge`, and the case page's
  `actions.ts`. **(slice 3)**
- **Test harness:**
  - `apps/api/test/support/test-app.ts` (`STAFF.marco`, `STAFF.ella`, `signIn`,
    `resetAndSeed`).
  - `core-sim.ts` (`truncateCoreSim`, `deadline`, `passedDeadline`, `refusalOf`,
    `waitUntilBlockedOnLock`).
  - `database-login.e2e-spec.ts`, whose list of tables asserts that TRUNCATE is refused.
  - `packages/base/src/testing/test-database.ts`, which truncates the tables.

## Goals / Non-Goals

**Goals:**
- Two transactions per check, with the core call between them. No transaction or lock is
  ever held across a port call.
- Every retry sends a request byte-identical to the checked one. Keys, destination and
  amount are stored before the call that uses them.
- The database enforces maker ≠ checker, one booking per case, one successful booking and
  one successful payout per booking, and append-only records. It does so even if the service
  is wrong.
- Every move's history actor is the staff user whose request caused it, with their role. No
  reason text names a person.

**Non-Goals:**
- No automatic retry, background job or reconciliation sweep. Every retry is a person's action
  (IH-003 Partial).
- No reading of `core_sim` tables from lending code. Lending reads the account only through
  `findLoanAccount`.
- No change to the core's schedule maths, the quote, or the core's fault modes.
- No change to how the lifecycle works. Only rows are added.

## Decisions

### D1. Transition rows, all made by staff (ADR-003 amendment)

| From | To | Actor roles | Guard |
|---|---|---|---|
| OFFER_ACCEPTED | BOOKING_PENDING_CHECK | loan operations | an accepted offer; the booking row is inserted in the same transaction |
| BOOKING_PENDING_CHECK | BOOKED | loan operations supervisor | the check row (maker ≠ checker) and a successful book attempt in the same transaction |
| BOOKING_PENDING_CHECK | BOOKING_FAILED | loan operations supervisor | the check row (maker ≠ checker) and a failed book attempt in the same transaction |
| BOOKING_FAILED | BOOKED | loan operations | the latest book attempt is `unavailable`; a check row exists whose checker is not the booking's maker, re-read in this transaction; a successful book attempt |
| BOOKED | DISBURSED | loan operations supervisor, loan operations | a successful payout attempt in the same transaction |

- **Five rows, one with two roles.** `actor` already takes a list of roles, so nothing about
  the lifecycle changes.
- **The actor is the staff user whose request caused the move.**
  - Ella, on a check: → BOOKED, or → BOOKING_FAILED, and then → DISBURSED in the same request.
  - Marco, on a booking retry and the payout that follows it, and on a payout retry.

  The history entry stores that user and role, and the reason text never names a person.
  - Why not system moves, as §6 has them: a system entry carries no user, so the supervisor
    could only be named inside free text. History needs a structured actor and role
    (WF-011, PLT-004).
- **The supervisor recorded on a failed check is the actor of a move to BOOKING_FAILED.** That
  is not a decision the supervisor took. It records whose action ended in that state; the
  reason states the cause.
- **A staff user can't make these moves directly.** No endpoint moves a case to BOOKING_FAILED
  or DISBURSED on its own. Those moves happen only inside the check and retry flows, after the
  core or payout outcome is stored.

### D2. Data model (one lending migration)
All four tables carry `tenant_id`, use `forbid_update_delete()`, and grant `whitebank_app`
INSERT and SELECT only. Amounts are `numeric(15,2)` (ADR-001 R1).

| Table | Key columns | Constraints |
|---|---|---|
| `bookings` | `application_id` (unique), `offer_id`, `maker_id`, `destination_account`, `booking_key` (B), `disbursement_key` (D), `idempotency_key` (client), `request_fingerprint`, `resulting_version`, `created_at` | `UNIQUE (id, application_id)`. Composite FK `(offer_id, application_id, tenant_id)` → `offers (id, application_id, tenant_id)` (the unique key slice 3 merged), and FK `offer_id` → `offer_acceptances (offer_id)`, so only this case's accepted offer can be booked. `destination_account ~ '^[0-9]{10,16}$'`. B, D and the client key are each unique, and `booking_key <> disbursement_key` |
| `booking_checks` | `booking_id` (unique), `application_id`, `checker_id`, `idempotency_key`, `request_fingerprint`, `created_at` | Composite FK `(booking_id, application_id)` → `bookings`. A BEFORE INSERT trigger raises when `checker_id` equals the booking's `maker_id`. Unique client key |
| `booking_request_outcomes` | `request_key` (unique per tenant: `(tenant_id, request_key)`), `request_kind` (`check`, `booking_retry`), `booking_id`, `application_id`, `payout_outcome` (`completed_by_another_request`), `resulting_status`, `resulting_version`, `created_at` | Written only when the payout inside a check or booking retry found the case already disbursed by another request (D7), whether its own call won nothing or failed. It is that request's own result record, keyed by the request's client key, so a replay can rebuild its original response without a payout attempt the request never recorded |
| `booking_attempts` | `booking_id`, `application_id`, `sequence`, `kind` (`book`, `disburse`), `triggered_by`, `request_kind` (`check`, `booking_retry`, `payout_retry`), `request_key`, `request_fingerprint`, `outcome` (`succeeded`, `unavailable`, `rejected`, `mismatch`), `unavailable_cause`, `rejection_code`, `mismatch_fields text[]`, `loan_account_number`, `processing_fee`, `net_amount`, `disbursement_reference`, `disbursed_amount`, `resulting_status`, `resulting_version`, `created_at` | `UNIQUE (booking_id, sequence)` and `UNIQUE (tenant_id, request_key, kind)`. Partial uniques: one `succeeded` book attempt per booking, and one `succeeded` payout attempt per booking. A CHECK on the shape of each outcome. A BEFORE INSERT trigger requires a payout attempt to follow a succeeded book attempt of the same booking |

- `request_key` is the client key of the request that made the attempt: the check's key for
  its book and payout attempts, and the retry's own key for a retry. One request makes at most
  one attempt of each kind. Retry keys are stored here. Every action looks its key up across
  all three key columns (D8).
- `resulting_status` and `resulting_version` record what the attempt's transaction left the
  case in. A failed retry that makes no move records the unchanged status and version. These
  two columns are what make a replay exact (D8).
- **Why one attempts table:** both kinds share the outcome model, the retry rule and the
  exceptions list. The partial uniques give §5's LoanReference and DisbursementReference:
  one account reference and one payout per booking.
  - Alternatives considered: separate `loan_references` and `disbursement_references`
    tables. That means two more tables for the same guarantees.
- **Payout figures in lending (a declared departure from §5).** The fee, net amount and paid
  amount are copies of the core's figures, kept so that every retry sends the identical
  request (ADR-003 R1, R3). Lending stores no schedule or balance.
- **The case's outcome is read, not stored twice.** The latest book attempt gives the
  BOOKING_FAILED cause. The payout attempts give "Booked, not yet disbursed" (the latest
  attempt failed) or "Booked, payout not started" (no attempt yet).

### D3. Submit (maker)
0. **Boundary validation (DTO).** `destinationAccount` must be a string matching
   `^[0-9]{10,16}$` and `version` an integer of at least 1, else 422 `VALIDATION_FAILED` with the
   field error, before any business check (code-standards rule 6). The business checks below
   then run in this order: key lookup, role and view, version, status.
1. **Idempotency lookup by client key.**
   - If the key exists with the same user and fingerprint, answer the original result (D8).
   - If it exists with another user or fingerprint, answer 409 `IDEMPOTENCY_KEY_REUSED`.
2. Role and case view are checked. Then `version` must match (else 409 `CONCURRENT_UPDATE`),
   and then the status must be OFFER_ACCEPTED (else 409 `INVALID_STATUS_TRANSITION`). This is
   the lifecycle's own order, so the pre-check and the conditional update give the same
   answer.
3. Generate B and D (`randomUUID`).
4. In one transaction:
   - insert `bookings`, naming the case's accepted offer, with `resulting_version`;
   - `move()` OFFER_ACCEPTED → BOOKING_PENDING_CHECK as Marco. The reason masks the
     destination to its last four digits.
5. A unique violation is resolved exactly as submit's `resolveConflict` does: re-read by client
   key.
   - The same key, with the same user and fingerprint: replay.
   - The same key, otherwise: `IDEMPOTENCY_KEY_REUSED`.
   - A different key that lost on `application_id`: 409 `CONCURRENT_UPDATE`, because two
     moves from one version apply exactly one (application-lifecycle).

### D4. Check (checker), then payout
1. **Pre-checks, with no transaction:**
   - the cross-table idempotency lookup (D8), then role and view;
   - the version matches, then the status is BOOKING_PENDING_CHECK (the lifecycle's order);
   - `checker.id ≠ booking.maker_id`, else 403 `SELF_CHECK_NOT_ALLOWED`. Nothing is sent.
2. **Core call**, outside any transaction:
   - `callWithDeadline(SERVICE_TIMEOUT_MS, opts => core.createLoanAccount(req, opts))`.
   - The request is `{ tenantId, idempotencyKey: B, externalReference: applicationId,
     borrowerReference: applicantId, principal, tenorMonths, monthlyAddOnRatePercent,
     processingFeeRatePercent }`, all taken from the stored offer.
   - The references are opaque ids with no personal data.
3. **Classify the answer:**
   - `available`: compare the account with the offer (D6). The outcome is `succeeded`, with
     the fee and the net amount (D5), or `mismatch`, with the fields and the account number.
   - `unavailable`: the outcome is `unavailable` with its cause.
   - `ServiceRejectedError`: the outcome is `rejected` with the code. For `ALREADY_BOOKED`,
     the existing account number is stored too.
4. **Transaction 1:**
   - insert `booking_checks` (the trigger re-checks maker ≠ checker);
   - insert the book attempt (sequence 1, `request_key` = the check's key);
   - `move()` from the stated version, as Ella: to BOOKED on success, otherwise to
     BOOKING_FAILED with a reason stating the cause.
   - The service also compares the ids again inside the transaction, as AGENTS.md requires.
5. **Concurrent checks:**
   - Both calls send the same B, so the core replays one account to both.
   - The loser fails on `booking_checks.booking_id` or on the version. It re-reads by client
     key: the same key, user and fingerprint is a replay; otherwise 409 `CONCURRENT_UPDATE`.
     Its transaction rolls back, so nothing of its own is stored.
6. **If BOOKED, the payout runs in the same request** (D7), with Ella as the actor.
7. **The response** is `{ applicationId, status, version, outcome }`:
   - `status` and `version` are taken from the last record this request wrote: an attempt,
     or its request-outcome row;
   - `outcome` holds this request's attempts.

   It answers 200 whether the request ended DISBURSED, BOOKED with a failed payout, or
   BOOKING_FAILED. A recorded failure is still the result of a performed check, and a replay
   must return the same answer. The console re-reads the case for the page.

### D5. Net proceeds (ADR-003 R1)
- `net = account.principal − account.processingFee`, computed with the money helper from the
  account the core returned.
- The result is stored on the succeeded book attempt (`net_amount`, `processing_fee`). Every
  payout and payout retry sends the stored figure, so the request to D is identical each
  time.
- A retry after `timeout_after_commit` gets the same account replayed, and so the same net
  amount.

### D6. Comparison (ADR-003 R7)
- A pure function `compareBookedAccount(offer, account)` returns a list of differing field
  names:
  - principal, tenor, both rates, interest, total of payments and fee;
  - the line count;
  - for each line i, `instalment`, `principalPart` and `interestPart`.
- Comparison is by value (`toDecimal(a).equals(toDecimal(b))`), because the adapter
  normalises strings.
- Value date, maturity and due dates are never compared.
- `comparePayout(bookAttempt, booking, disbursement)` checks the amount against `net_amount`,
  the account number and the destination.
- The same functions build `recordsAgree` for `GET`, from the stored offer, the stored
  attempts and the live account read (D9).

### D7. Payout and retries
- **Payout step**, shared by the check, the booking retry and the payout retry:
  - `callWithDeadline(… disbursement.disburse({ tenantId, idempotencyKey: D, accountNumber,
    amount: net_amount, destinationAccount }))`.
  - Classify the answer as in D4.
  - Transaction 2:
    - insert the payout attempt;
    - if it succeeded, `move()` BOOKED → DISBURSED. The actor is the user whose request this
      is: Ella in a check, Marco in a retry.
    - The version is the one this request's previous transaction produced, or the one the
      retry stated.
  - A failed payout inserts the attempt only, with no move. That insert follows the rule
    below for every failed attempt.
- **Booking retry** (loan operations, the maker included):
  - Pre-checks, in this order:
    1. the cross-table idempotency lookup (D8);
    2. role and view;
    3. the version must match, else 409 `CONCURRENT_UPDATE`;
    4. the status must be BOOKING_FAILED, else 409 `INVALID_STATUS_TRANSITION`. A case already
       DISBURSED is refused here, before any call, and no attempt is recorded;
    5. the latest book attempt must be `unavailable`, else 409 `RETRY_NOT_AVAILABLE`.
  - The same core call with B and the identical request.
  - On success, in one transaction:
    - re-read the check row and confirm that its checker is not the booking's maker (a cheap
      guard; the trigger already made it so);
    - insert the attempt;
    - move BOOKING_FAILED → BOOKED as Marco. The reason says the earlier check stands and
      names no person.

    The payout step then runs as Marco.
  - On failure (`unavailable`, `rejected` or `mismatch`), an attempt only. The status,
    version and history stay the same, and a later retry of a `rejected` or `mismatch` attempt
    gets `RETRY_NOT_AVAILABLE`.
  - **Every failed attempt needs the version it started from.** This covers a book or payout
    attempt, in a check or in a retry. The attempt's transaction locks the application row
    (`SELECT … FOR UPDATE`) and compares the version. The lock is held only inside that short
    transaction, never across a call. If another request moved the case meanwhile, no attempt
    is recorded:
    - a booking retry or payout retry answers 409 `CONCURRENT_UPDATE`;
    - the payout inside a check or booking retry finds the case DISBURSED by another request.
      It writes its request-outcome row (`completed_by_another_request`) and answers 200
      with status BOOKED, the version its booking left, its book attempt and `payout:
      "completed by another request"`.
- **Payout retry** (loan operations), with pre-checks in this order:
  1. the idempotency lookup;
  2. role and view;
  3. the version must match, else 409 `CONCURRENT_UPDATE`;
  4. the status must be BOOKED, else 409 `INVALID_STATUS_TRANSITION`. A case already DISBURSED
     is refused here, before any call, and no attempt is recorded;
  5. a `rejected` or `mismatch` payout attempt gets 409 `RETRY_NOT_AVAILABLE`.

  A failed payout retry follows the same rule: no attempt is recorded if the case moved
  meanwhile, and the answer is 409 `CONCURRENT_UPDATE`.

  The payout retry stores nothing under its key before its payout attempt, so its key's
  advisory lock and the second cross-table lookup (D8) run at the start of the payout step's
  own transaction, through a `beforeRecord` hook on the shared payout step.

  The retry is allowed when the latest payout attempt is `unavailable`, or when there is no
  payout attempt at all ("Booked, payout not started": the request stopped after transaction
  1).
- **A payout retry racing the payout inside a check or booking retry:**
  - In the "payout not started" window, a payout retry can run while the payout of a check or
    a booking retry is still in flight.
  - Both send the same D, so the disbursement service's key ledger replays one payout. The
    service holds exactly one disbursement. Both calls may reach it, but the second is a
    replay, not a second payout.
  - Both then try BOOKED → DISBURSED from the same version, and one wins.
    - A payout retry that loses rolls back and answers 409 `CONCURRENT_UPDATE`, recording
      nothing.
    - A check or booking retry whose payout loses rolls back its transaction 2 and records no
      payout attempt, since it never made one that counted. In a short transaction 3 it writes
      its request-outcome row (`booking_request_outcomes`, keyed by its client key:
      `completed_by_another_request`, status BOOKED and the version its booking left). It
      answers 200 with status BOOKED, that version, the book attempt and `payout: "completed
      by another request"`. Its booking was committed and is its real result. Attempt counts
      and the exceptions list stay true.
  - Either way the case ends DISBURSED, with one history entry for that move, made by the
    winner.
- **Attempt sequence:** the next sequence is computed in the attempt's transaction, after the
  `FOR UPDATE` lock on the application row. Two attempts for one case therefore never collide,
  including the payout inside a check. A unique violation on `(booking_id, sequence)` can
  only come from a bug; it is treated as a concurrent attempt: re-read by key, then replay or
  answer
  409 `CONCURRENT_UPDATE`.

### D8. Idempotency and deadlines
- **Client keys:**
  - Where they are stored: submit in `bookings`, check in `booking_checks`, retries in
    `booking_attempts.request_key`.
  - **The lookup checks all three key columns,** whatever the action, because database
    uniqueness is per table. A key found under another action is 409
    `IDEMPOTENCY_KEY_REUSED` (for example "Submit key reused for a check"). The request
    insert takes a transaction-scoped advisory lock on the key
    (`pg_advisory_xact_lock(hashtext(key))`) and runs the cross-table lookup again. Two
    concurrent requests with one key for different actions therefore can't both be stored.
  - The fingerprint is `{ action, applicationId, body }` through slice 3's helpers, where
    `action` is `submit`, `check`, `booking_retry` or `payout_retry`. A key reused on another
    action is 409 `IDEMPOTENCY_KEY_REUSED`, even where two actions share a lookup table or a
    body shape.
- **The lookup compares the user as well as the fingerprint**, against `maker_id`,
  `checker_id` or `triggered_by`, as submit does. A key from another user is 409
  `IDEMPOTENCY_KEY_REUSED` even with the same body. The pre-check gives the clear answer. The
  same comparison runs again inside the transaction, when a unique violation sends the request
  back to the lookup (D3 step 5, D4 step 5).
- **A replay returns the original result and changes nothing**, with 200 and
  `Idempotent-Replayed: true`:
  - it is rebuilt from the append-only records that request wrote, as
    `{ applicationId, status, version, outcome }`. For a check or booking retry, that means
    its check row or attempts, plus its `booking_request_outcomes` row when there is one;
  - `status` and `version` come from the request's last record;
  - a repeat that arrives while the first request is still running returns what that request
    has recorded so far: for a check still paying out, its book attempt at BOOKED. Once the
    request has finished, the replay equals the first response. A 409 "in progress" was
    rejected: a running request and one that stopped after transaction 1 leave the same
    records, so it would need a completion marker and a time cutoff;
  - no service is called, and no row or history entry is written;
  - the console re-reads the case separately.

  This matches submit, which returns the original case and creates nothing (ADR-003 R3,
  amended). Slice 3's actions answer a replay with the current case instead; the proposal
  declares the difference.
- **B and D are server keys,** separate from the client keys. The client key guards the HTTP
  request; B and D guard the core and the payout (ADR-003 R3).
- **Deadlines:**
  - Every port call in `booking/` goes through `callWithDeadline` with `SERVICE_TIMEOUT_MS`.
  - A unit test with a recording fake port asserts that `options.signal` is present on every
    `createLoanAccount`, `disburse` and `findLoanAccount` call (G-14).
  - The port's `signal` stays optional (ADR-003 R5).

### D9. Reading the account for the case page
- `GET /api/v1/applications/:id` calls `findLoanAccount` through `callWithDeadline` only when an
  account number is stored: BOOKED, DISBURSED, or BOOKING_FAILED with `rejected` or
  `mismatch`.
- `loanAccount` is one of:
  - `{ status: 'available', account }`;
  - `{ status: 'unavailable', cause, accountNumber }`, shown with the message in the
    loan-disbursement spec.
- Lending stores no schedule (P2). The page always shows the core's lines.
  - Cost: a case read can wait up to the deadline when the core is in timeout mode. This is
    accepted for the MVP and noted in the risks.

### D10. Disbursement port and simulator (ADR-003 R6)
- **Contracts:**
  - `DisburseRequest.destinationAccount: string` (required).
  - `Disbursement.destinationAccount`.
- **Adapter:**
  - `invalid-disburse-fields.ts` refuses anything that doesn't match `^[0-9]{10,16}$` with
    `INVALID_REQUEST`, naming `destinationAccount`.
  - `fingerprintDisburse` includes the destination, so a reused key with another destination
    is `IDEMPOTENCY_KEY_REUSED`.
  - `to-disbursement.ts` returns the destination.
- **Migration** `AddDisbursementDestination` on `core_sim.disbursements`:
  - `ADD COLUMN destination_account text`;
  - `ADD CONSTRAINT … CHECK (destination_account IS NOT NULL AND destination_account ~
    '^[0-9]{10,16}$') NOT VALID`. `NOT VALID` enforces the check on every new row without
    touching or rewriting existing append-only test rows.
  - Not `NOT NULL DEFAULT …`, because that would invent a destination for old rows.

### D11. Boundary rule and its permanent test (G-16)
- In `eslint.config.mjs`, a `no-restricted-imports` block for `apps/api/src/**` outside
  `apps/api/src/adapters/**` forbids `**/adapters/core-sim/**`, `**/adapters/core-banking/**`
  and `**/adapters/disbursement/**` except their module files. `packages/base` cannot reach
  `apps/api` at all.
- **A permanent regression test,** `apps/api/src/lint-boundary.spec.ts`:
  - It runs ESLint's Node API, already a dev dependency, against the repo config.
  - It lints an in-memory source string with `lintText(…, { filePath:
    'apps/api/src/applications/boundary-probe.ts' })` that imports a core-sim entity, and
    expects the `no-restricted-imports` error.
  - A second case lints the same import under `apps/api/src/adapters/` and expects none.
- The test runs in the normal API test suite, so no CI file changes.
  - Why not a temporary fixture: a removed fixture proves the rule only once, and a later edit
    to the config could silently drop it.

### D12. API surface and types
- **Controller:** four handlers on `ApplicationsController`, each with `@Access`,
  `@IdempotencyKey()` and `ParseUUIDPipe`. Each answers 200 with
  `BookingActionResult { applicationId, status, version, outcome, payout? }`; the replay adds
  `Idempotent-Replayed: true`.
- **Core types** (`packages/core/src/api/booking.ts`):
  - requests: `SubmitBookingRequest { version, destinationAccount }` and
    `BookingActionRequest { version }`;
  - views: `BookingActionResult`, `BookingView` (maker and checker as staff references,
    destination, attempts), `BookingAttemptView`, `LoanAccountView`, `DisbursementView` and
    `RecordsAgreeView`.
- **`CaseActions`** gains `submitBooking`, `checkBooking`, `retryBooking` and
  `retryDisbursement`. Each is computed for the viewer. `checkBooking` is false for the maker.
- **Problem codes:**
  - `SELF_CHECK_NOT_ALLOWED`: 403, "You can't check your own booking".
  - `RETRY_NOT_AVAILABLE`: 409, "This can't be retried".

  Each gets a `DomainError` subclass.
- **`GET /api/v1/applications?view=booking-exceptions`:** within the caller's case view,
  BOOKING_FAILED cases (with the cause), and BOOKED cases with no successful payout, labelled
  "Booked, not yet disbursed" (a failed payout) or "Booked, payout not started" (no payout
  attempt).

### D13. Staff console
- **Case page** (`apps/backoffice/app/(console)/cases/[id]/`):
  - `booking-panel.tsx`: the checklist, the destination field and submit.
  - `booking-check-panel.tsx`: the maker, offer figures, net proceeds and fee, destination,
    and check. For the maker, it shows no check action and the line "You prepared this booking;
    a different user must check it." (loan-booking spec, "The maker sees no check action").
  - `booking-failure-panel.tsx`: the message for each cause, and "Retry booking" for loan
    operations when the cause is `unavailable`.
  - `loan-account-panel.tsx`.
  - `disbursement-panel.tsx`: "Booked, not yet disbursed" or "Booked, payout not started",
    with "Retry disbursement" for loan operations, and the disbursement once made.
  - `records-agree-panel.tsx`.

  Every action goes through slice 3's `ConfirmDialog`, with the wording in the specs. Its
  button is disabled while the request is pending, so a double-click sends one request
  (§9). After a 200, the page re-reads the case. Server Actions are added to `actions.ts`.
- **`packages/ui`** gains `ScheduleTable`: a responsive list at 360 px and a table at 1280 px.
- **Case list:** a "Booking exceptions" tab for loan operations and the supervisor, using the
  same wording as the case page.

### Assumptions (carried to the design notes; final numbers per G-20)
- **4b-1 Destination format.** A synthetic settlement account is 10 to 16 digits, entered by
  loan operations and shown labelled "Synthetic". There is no verification against a
  customer record (none exists). *If wrong:* add a core customer-account lookup (INT-002).
- **4b-2 One booking per application.** A booking that ends `rejected` or `mismatch` can't be
  submitted again in this release. *If wrong:* add a void-and-resubmit move with its own
  check.
- **4b-3 References sent to the core.** `externalReference` is the application id, and
  `borrowerReference` is the applicant id. Both are opaque, with no personal data.
- **4b-4 Deadline.** Booking and payout use the same `SIM_SERVICE_TIMEOUT_MS` as the bureau.
  *If wrong:* add `SIM_CORE_TIMEOUT_MS`.
- **4b-5 Test-only users.** The tests for "same key from another user" and for maker ≠ checker
  create a second loan operations user and a second supervisor, or change a role, through
  the owner login, like slice 3's test fixtures. None of these is seeded.
- **4b-6 Failure wording where the brief is silent.** The PRD gives no wording for a booking or
  payout failure (BKG-005 asks only for a visible exception queue), and the mechanics ask for
  "useful error messages" and for assumptions to be recorded. The payout timeout, payout
  rejected and payout mismatch messages and the two retry notices were written in the style of
  the spec's own messages: what happened, the service labelled simulated, and what to do. The
  product owner accepted them on 2026-11-28. They live in core's `BOOKING_MESSAGES`, so the
  API and the console share one wording. *If wrong:* change them in that one place.
- **4b-7 Manual retries only (a deferral against LND-IH-003).** IH-003 asks for "retries with
  backoff". Every booking and payout retry here is a person's action from the case page or
  the booking exceptions list; there is no automatic retry or circuit breaker. A retry is
  always safe (same key), so the deferral costs speed, not integrity. *If wrong:* add a
  backoff job that calls the same retry services.
- **4b-9 The staff landing list.** With referral review, approvals and booking built, the staff
  console's "Not built yet" list is empty, so the landing page shows its existing fallback,
  "Nothing is planned for this console yet." The Should items (AIM-11 to AIM-17) are not
  committed for this release, so they are not listed. The product owner chose this on
  2026-11-28 (mechanics: "Be transparent… identify incomplete functionality"). *If wrong:*
  list the Should items that are staff-console features.
- **4b-8 The API states who is viewing.** The booking view carries `viewerIsMaker`, computed on
  the server by user id, and the net proceeds and fee the confirmations show, computed from the
  stored offer with the payout's own function. The console does no identity comparison and no
  money arithmetic (mechanics: "Enforce rules on the backend", "Maintain data consistency").

## Risks / Trade-offs

- **[Risk] Slice 3's merged shape differs from what this design quotes.** That covers the
  `offers` uniques, `offer_acceptances.offer_id`, `callWithDeadline`, the idempotency helpers
  and `ConfirmDialog`. → Task 1.1 checks each one. If anything changes a spec figure or a
  table relation, stop and ask.
- **[Risk] The MODIFIED deltas for `application-lifecycle` and `role-access` are written
  against slice 3's text before it is archived.** → Task 1.1 compares them with
  `openspec/specs/` after the merge and updates them before any code.
- **[Risk] A crash between transaction 1 (BOOKED) and the payout leaves a booked case with no
  payout attempt.** → "Booked, payout not started" is shown on the page, listed in the
  exceptions view, and can be retried by loan operations.
- **[Risk] A payout retry races the check's own payout.** → Key D makes the service pay once,
  and the version decides the move (D7). The losing retry gets 409, and a losing check
  reports the payout as completed by another request.
- **[Trade-off] The supervisor is the actor of a move to BOOKING_FAILED** that the core's
  answer caused. → The history records who acted and the reason gives the cause. This is the
  product owner's structured-actor decision (ADR-003 amendment).
- **[Trade-off] A case read can wait up to the deadline while the core is in timeout mode
  (D9).** → Accepted. The page states the cause, and nothing about the case is hidden.
- **[Trade-off] `rejected` and `mismatch` are dead ends (ADR-003).** → The page says so, and the
  exceptions list shows them.
- **[Trade-off] The maker may retry a failed booking (ADR-003 R4, product owner
  2026-11-28).** → The core enforces the identical request under B, the check row still names
  the supervisor, and the retry's transaction re-confirms checker ≠ maker.
- **[Limitation] Maker-checker by user id can only be shown with a role-change fixture.** Each
  seeded user has one role. → A test-only fixture through the owner login (4b-5). The database
  trigger has its own direct-insert test.
- **[Risk] The `NOT VALID` constraint on `core_sim.disbursements` leaves old test rows
  unchecked.** → Only test data exists. New rows are always checked.

## Migration Plan

- Two forward migrations, timestamped after slice 3's
  `1796169600000-AddReviewOffersAndAcceptances`:
  - `AddBookings`: the four tables, the triggers, the uniques and the grants. Add them to the
    harness truncate list and to `database-login.e2e-spec.ts`.
  - `AddDisbursementDestination`: the `core_sim` column and the `NOT VALID` check (D10).
- A third, `ScopeBookingRequestKeysByTenant` (1796428800000), came from code review: it
  replaces the global `request_key` uniques on `booking_attempts` and
  `booking_request_outcomes` with tenant-scoped ones and adds an index on
  `booking_attempts (tenant_id, application_id)` for the exceptions list. `AddBookings` was
  already applied, so it was not edited; replay reads filter by tenant.
- Register them in `migrations/index.ts`. If the guard hook blocks agents from that file, the
  human adds the lines.
- No backfill: no case is past OFFER_ACCEPTED.
- Rollback is each migration's `down`. No applied migration is edited.
