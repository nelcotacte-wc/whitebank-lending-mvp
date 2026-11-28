# Tasks: AIM-7 + AIM-8 Book an accepted loan with maker-checker, then disburse it

**Dependencies:** no external package is added. If a task finds it needs one, stop and ask the
product owner.

**Slice 3 gate:** no code is written until slice 3 (`aim-4-5-6-recommend-approve-accept`) is
merged to `main` and `main` is merged into this branch. Use a merge, not a rebase. Task 1.1 is
the gate. Until it passes, only the planning documents on this branch may change.

**Scenario references** give the spec folder and the scenario name, for example
loan-booking › "Two checks at the same time".

**Agents:** the tag in brackets names the agent that owns each group. The last task of each
group belongs to the qa-tester: tests written from the listed Scenarios only, before the next
group starts. API tests are Jest e2e in `apps/api/test/` or DB specs in `packages/base`.
Console tests are Vitest `*.scenarios.test.tsx`.

**Concurrency tests** ("… at the same time" and the race Scenarios) hold both requests past
the pre-check before either commits, with a gated test double or a barrier, so they exercise
the transaction's guard rather than the pre-check. Every Scenario that expects
`INVALID_STATUS_TRANSITION` or `RETRY_NOT_AVAILABLE` sends the case's current version, as the
Scenario states.

**Commits:** one commit per layer, each with one ticket key. Booking, the check, the booking
retry, the lint boundary and ADR-003 are `[AIM-7]`. The payout, the payout retry, the
destination in the port and the simulator, and the loan account and disbursement views are
`[AIM-8]`. ADR-002's status is `[AIM-1]`. The human makes every commit.

## 1. Gate, decision records and shared contracts [documenter, backend-dev]

- [x] 1.1 Gate check. Confirm that slice 3 is on `main` and that `main` is merged (not rebased)
  into this branch, then check each item below against what was merged:
  - `offers` has `UNIQUE (id, application_id)` and the `schedule` jsonb;
  - `offer_acceptances.offer_id` is unique;
  - `callWithDeadline` is in `packages/base/src/decisioning/port-deadline.ts`;
  - the helpers are in `packages/base/src/idempotency/`;
  - `ConfirmDialog`, `OfferFigures` and `SimulatedBadge` are in `packages/ui`;
  - ADR-004 is Accepted;
  - slice 3's migration timestamp.

  Diff this change's MODIFIED deltas for `application-lifecycle` and `role-access` against
  `openspec/specs/`, and update them until every restated scenario matches `main`, plus this
  change's additions. Verify:
  - `pnpm exec openspec validate aim-7-8-booking-and-disbursement --strict` passes;
  - `pnpm turbo run lint typecheck test build` is green on the merged branch.

  If a merged shape changes a figure, a table relation or a spec scenario here, stop and ask
  the product owner.
- [x] 1.2 [documenter] `docs/adr/003-booking-and-disbursement.md` was drafted during planning
  and Accepted by the product owner on 2026-11-28. It holds R1 to R8, each with its PRD basis
  and trade-off. `docs/adr/002-staff-sign-in-and-sessions.md` is marked Accepted (G-15).
  Verify: both files show Status Accepted.
- [x] 1.3 In `packages/contracts/src/disbursement.port.ts`, add the required
  `DisburseRequest.destinationAccount` and `Disbursement.destinationAccount` (design D10). Fix
  the callers that typecheck finds, which should be 4a's adapter and its tests only. Verify:
  contracts build and typecheck pass, and a type test shows a `DisburseRequest` without
  `destinationAccount` doesn't compile.
- [x] 1.4 In `packages/core`:
  - Add the problem codes `SELF_CHECK_NOT_ALLOWED` (403, "You can't check your own booking")
    and `RETRY_NOT_AVAILABLE` (409, "This can't be retried"), with their `DomainError`
    subclasses.
  - Add `packages/core/src/api/booking.ts` with `SubmitBookingRequest`,
    `BookingActionRequest`, `BookingView`, `BookingAttemptView`, `LoanAccountView`
    (available or unavailable), `DisbursementView` and `RecordsAgreeView`.
  - Extend `ApplicationDetail` and `CaseActions` (`submitBooking`, `checkBooking`,
    `retryBooking`, `retryDisbursement`).
  - Add the staff wording for mismatch field names, for example "interest" and "instalment
    36, principal part".

  Verify: the problem-codes test passes, core typecheck passes, and the subpath test finds no
  Nest, TypeORM or Next imports.
- [x] 1.5 Add test-only fixtures in `apps/api/test/support/` (design assumption 4b-5). Through
  the owner login, they create a second loan operations user (Nina Cruz) and a second
  supervisor (Lito Ramos), and change a user's role. None is seeded. Verify: a support test
  signs in as each fixture user and gets their role from the staff console landing data.
- [x] 1.6 [qa-tester] Unit tests for the two new problem codes' titles and statuses. Verify
  they pass, and that application-lifecycle › "Created and decided application has three
  entries in order" still passes.

## 2. Simulated disbursement destination (AIM-8) [backend-dev]

- [x] 2.1 Make these changes in `apps/api/src/adapters/disbursement/` and `core-sim/` (design
  D10):
  - validate `destinationAccount` against `^[0-9]{10,16}$` in `invalid-disburse-fields.ts`;
  - include it in `fingerprintDisburse`;
  - store and return it (entity, `to-disbursement.ts`);
  - add the migration `AddDisbursementDestination`: the column plus a `NOT VALID` check.

  Update 4a's existing disbursement tests to send a destination. Verify: those tests pass with
  only the added field.
- [x] 2.2 [qa-tester] Write tests for these Scenarios. Verify they pass:
  - simulated-disbursement › "Disbursing net proceeds", "Disbursing gross proceeds", "The
    destination account is stored", "A replay returns the destination account"
  - simulated-disbursement › "Account number with a control character", "Destination account
    missing", "Destination account of the wrong length or with other characters",
    "Destination accounts at the length limits"
  - simulated-disbursement › "Same key, different amount", "Same key, different destination
    account"

## 3. Database: booking tables [backend-dev]

- [x] 3.1 Write the migration `AddBookings` per design D2:
  - `bookings`, `booking_checks`, `booking_request_outcomes` and `booking_attempts`, with their
    CHECKs, uniques, partial
    uniques and composite FKs;
  - the FK to `offer_acceptances (offer_id)`;
  - the maker ≠ checker trigger, and the trigger requiring a payout attempt to follow a
    succeeded book attempt;
  - `forbid_update_delete` on all four;
  - INSERT and SELECT grants for `whitebank_app`.

  Register it after slice 3's migration; if the guard hook blocks `migrations/index.ts`, the
  human adds the line. Add the tables to the harness truncate list and to
  `database-login.e2e-spec.ts`. Verify: migrations run up and down on a clean database.
- [x] 3.2 Add the TypeORM entities and repositories in `packages/base/src/booking/`, with the
  `numeric` money transformer (ADR-001 R2). Verify: base typecheck passes, and a DB spec
  round-trips one row of each table.
- [x] 3.3 [qa-tester] Write DB specs that insert directly through the owner and app logins.
  Verify these pass:
  - loan-booking › "Editing a booking's destination is refused", "Deleting a check or an
    attempt is refused", "The API's database login cannot change booking records"
  - loan-booking › "Editing a request outcome is refused"
  - loan-booking › "Database refuses a check by the maker", "Database refuses a second booking
    for one application", "Database refuses a booking of another case's offer", "Database
    refuses a reused booking or disbursement key", "Database refuses a second successful
    booking outcome"
  - loan-disbursement › "Editing a payout attempt is refused", "Editing a payout outcome is
    refused", "The API's database login cannot change payouts", "Database refuses a payout
    attempt before the booking succeeded", "Database refuses a second successful payout for a
    booking"

## 4. Booking API: transitions and submit (AIM-7) [backend-dev]

- [x] 4.1 Add the five transition rows from design D1 to `APPLICATION_TRANSITIONS`, with
  their guards. Every row is made by staff roles, and BOOKED → DISBURSED names two. The
  lifecycle mechanics don't change. Update the lifecycle README's table to match. Verify: the
  lifecycle unit tests pass, and the route audit still passes at start-up.
- [x] 4.2 Implement `SubmitBookingService` and `POST /api/v1/applications/:id/booking` per design
  D3:
  - the idempotency lookup across all three key columns, comparing the user and the
    fingerprint `{ action, applicationId, body }`, and the key's advisory lock at insert
    (D8);
  - pre-checks in the lifecycle's order: version (`CONCURRENT_UPDATE`), then status
    (`INVALID_STATUS_TRANSITION`) (D3), then the destination validation;
  - B and D created;
  - one transaction: insert the booking and `move()`, with the destination masked in the
    reason;
  - unique-violation handling as submit's `resolveConflict` does, with a losing different
    key answered 409 `CONCURRENT_UPDATE` (D3);
  - the response and its replay as the original result (D8, D12).

  `GET /api/v1/applications/:id` returns `booking` and `actions.submitBooking`. Verify: the route
  audit passes at start-up, and the README lists the endpoint (documenter).
- [x] 4.3 [qa-tester] Write API e2e tests. Verify these pass:
  - loan-booking › "F1, Marco submits Maria Santos's booking", "F2, Marco submits Joel Reyes's
    booking", "The server creates the booking's keys"
  - loan-booking › "Destination of 9 digits", "Destination of 17 digits, with letters or with
    separators", "Destination missing or sent as a number", "Destinations on the limits are
    accepted"
  - loan-booking › "Supervisor tries to submit", "Loan officer tries to submit", "Booking a
    case that is not OFFER_ACCEPTED", "Submitting twice with different keys", "Submit from a
    stale page", "Two submits at the same time"
  - loan-booking › "Submit sent twice", "Same key with another destination", "Missing
    idempotency key on submit", "Same submit key used on another case", "Same submit key from
    another loan operations user"
  - application-lifecycle › "The transition table for this release", "A move that skips the
    lifecycle is refused", "A move planned for a later release is refused for now", "A
    disbursed application cannot move", "A failed booking cannot be disbursed directly", "A
    finished application cannot be decided again", "A declined application cannot be
    approved", "A referred application cannot skip the approver"
  - application-lifecycle › "Staff user cannot make an automated-decision move", "Wrong staff
    role cannot create an application", "Loan operations cannot check a booking", "Loan
    operations cannot fail a booking"
  - application-lifecycle › "History write failure rolls back the move", "Refused move leaves
    no history"
  - role-access › "Other staff roles cannot submit a booking"; "Every role against every
    endpoint", for the booking row
  - role-access › "Each staff role reaches the staff console's landing data", "Staff role is
    refused the admin console's data", "Tenant administrator is refused the staff console's
    data" (restated unchanged; the existing tests stay green)

## 5. Check, comparison, booking failure and payout (AIM-7, AIM-8) [backend-dev]

- [x] 5.1 Implement the pure functions `compareBookedAccount` and `comparePayout` (design D6),
  and the net-proceeds figure (D5), through the money helper. Verify: unit tests cover every
  compared field, by-value comparison, and dates that are ignored.
- [x] 5.2 Implement `BookingCheckService` and `POST /api/v1/applications/:id/booking/check` per
  design D4:
  - the cross-table idempotency lookup with the action in the fingerprint, and at insert the
    key's advisory lock and the lookup again (D8), then version, status and 403
    `SELF_CHECK_NOT_ALLOWED`, in that order, all before any call;
  - `createLoanAccount` with B through `callWithDeadline`;
  - classification into succeeded, unavailable, rejected or mismatch;
  - transaction 1: the check row, the attempt, and `move()` as Ella to BOOKED or
    BOOKING_FAILED, with maker ≠ checker re-compared in the transaction and a reason that
    names no person;
  - the concurrent-loser handling;
  - the original-result response and its replay (D8).

  Verify: the route audit passes. A unit test with a recording fake port asserts that every
  `createLoanAccount` call carries `options.signal` (G-14). Add the route's row to `ROLE_ACCESS_TABLE` in `apps/api/test/api-versioning.e2e-spec.ts` (AIM-25's guard that the OpenAPI document lists exactly the role-access table).
- [x] 5.3 Implement the payout step per design D7:
  - `disburse` with D, the stored net amount and the destination, through `callWithDeadline`;
  - `comparePayout`;
  - transaction 2: the attempt, and `move()` BOOKED → DISBURSED as the user whose request
    this is;
  - a failure records the attempt only if the case is still at the version the booking left
    (a row lock inside the short transaction, D7);
  - the payout inside a check or a booking retry that finds the case already DISBURSED by
    another request records no payout attempt, whether it lost the version race or its call
    failed. It writes its `booking_request_outcomes` row, keyed by its client key, in a short
    transaction and answers 200 with its booking result and `payout: "completed by another
    request"` (D7);
  - replay rebuilds the original response from the request's check row or attempts, plus its
    outcome row (D8).

  Wire it after a BOOKED check. Verify:
  - the recording fake asserts that `disburse` carries `options.signal`;
  - the check's response is its own result: the status and version of the last record the
    request wrote, its attempts, and the payout note when its payout lost the race (D4 step 7,
    D7).
- [x] 5.4 [qa-tester] Write API e2e tests against the simulated core and the disbursement
  service, using test doubles where a Scenario names one. Verify these pass:
  - loan-booking › "F1, Ella checks and books Maria Santos's loan", "F2, Ella checks and books
    Joel Reyes's loan", "The case stays BOOKED when the payout cannot follow"
  - loan-booking › "Marco, promoted to supervisor, tries to check his own booking" (role
    change through the owner-login fixture)
  - loan-booking › "Loan operations tries to check", "Loan officer or approver tries to
    check", "Checking a case that was not submitted for booking", "Checking a case again after
    it was booked", "Check from a stale page"
  - loan-booking › "Core returns a different interest", "F2, a different last instalment is a
    mismatch", "A different principal part on one line is a mismatch", "Booking on a later day
    than the quote still agrees", "Amounts compared by value"
  - loan-booking › "Core banking in outage", "Core banking in timeout", "Core banking commits
    and then times out", "Core refuses because the application is already booked"
  - loan-booking › "Check sent twice", "Missing idempotency key on check or retry" (check
    part), "Same check key used on another case", "Same check key with another version",
    "Same check key from another supervisor" (the key lookup runs before the status check),
    "Submit key reused for a check" (the lookup crosses tables)
  - loan-booking › "Submit button disabled while pending", "Check button disabled while
    pending" (API part: covered by "Submit sent twice" and "Check sent twice", where the same
    key sent twice records one action)
  - loan-booking › "Two checks at the same time", "The case can be read while the core is
    answering"
  - loan-disbursement › "F1, Maria Santos is booked and disbursed by Ella Reyes's check", "F2,
    Joel Reyes is booked and disbursed", "One payout in the simulated service", "No payout when
    the booking fails"
  - loan-disbursement › "F1 net proceeds", "F2 net proceeds", "Amounts are decimal strings"
  - loan-disbursement › "Payout agrees", "Payout amount differs" (API part), "Payout
    destination differs", "Payout account differs"
  - loan-disbursement › "Disbursement in outage during the check", "Disbursement times out
    during the check", "The service already holds a payout for the account" (API part)
  - application-lifecycle › "F1 booked and disbursed"
  - role-access › "Loan operations cannot check a booking"; "Every role against every
    endpoint", for the check row

- [x] 5.5 Bring forward the read side of 7.1 that group 5's Scenarios need. `GET
  /api/v1/applications/:id` returns `loanAccount` through `findLoanAccount` with
  `callWithDeadline` (available, or unavailable with the cause and the account number, design
  D9), and `disbursement` (reference, net amount, processing fee deducted, synthetic
  destination, time, labelled Simulated). Verify: the recording fake asserts that
  `findLoanAccount` carries `options.signal`; the 5 read-side tests in
  `booking-check.e2e-spec.ts` pass; and the new Scenario loan-booking › "A repeat while the
  check is still paying out" has a test (qa-tester).

## 6. Retries (AIM-7 booking retry, AIM-8 payout retry) [backend-dev]

- [x] 6.1 Implement `POST /api/v1/applications/:id/booking/retry` per design D7:
  - the cross-table idempotency lookup with the action in the fingerprint (D8), then role
    and view, then pre-checks in D7's order: `CONCURRENT_UPDATE`, then
    `INVALID_STATUS_TRANSITION` (a DISBURSED case is refused here, before any call, recording
    nothing), then `RETRY_NOT_AVAILABLE` for `rejected` or `mismatch`;
  - at insert, the key's advisory lock and the cross-table lookup again (D8);
  - the same `createLoanAccount` call with B and the identical request;
  - on success, in one transaction: re-confirm the check row's checker ≠ the booking's
    maker, insert the attempt and `move()` BOOKING_FAILED → BOOKED as the retrier, with a
    reason saying the earlier check stands. The payout step then runs as the retrier;
  - on failure (`unavailable`, `rejected` or `mismatch`), an attempt only. It is recorded only
    if the case is still at the starting version, checked under a row lock inside the short
    attempt transaction, else 409 `CONCURRENT_UPDATE` with nothing recorded;
  - the attempt-sequence conflict handling and client-key replay.

  Verify: the route audit passes. Add the route's row to `ROLE_ACCESS_TABLE` in `apps/api/test/api-versioning.e2e-spec.ts` (AIM-25's guard that the OpenAPI document lists exactly the role-access table).
- [x] 6.2 Implement `POST /api/v1/applications/:id/disbursement/retry` per design D7:
  - allowed when the latest payout attempt is `unavailable`, or there is none ("Booked,
    payout not started");
  - the cross-table idempotency lookup with the action in the fingerprint (D8), then role and
    view, then pre-checks in D7's order: `CONCURRENT_UPDATE`, then `INVALID_STATUS_TRANSITION`
    (DISBURSED is refused before any call), then `RETRY_NOT_AVAILABLE` for `rejected` or
    `mismatch`;
  - at insert, the key's advisory lock and the cross-table lookup again (D8);
  - a failed payout retry records its attempt only at the starting version, else 409
    `CONCURRENT_UPDATE` with nothing recorded;
  - on success, `move()` BOOKED → DISBURSED as the retrier;
  - a retry that loses the version race to the check's payout answers 409
    `CONCURRENT_UPDATE` and records nothing (D7).

  Verify: the route audit passes, and the README lists both retry endpoints (documenter). Add the route's row to `ROLE_ACCESS_TABLE` in `apps/api/test/api-versioning.e2e-spec.ts` (AIM-25's guard that the OpenAPI document lists exactly the role-access table).
- [x] 6.3 [qa-tester] Write API e2e tests. Verify these pass:
  - loan-booking › "Marco retries after an outage", "Timeout after commit, then a safe
    retry", "Retry during a continuing outage", "Retry that times out"
  - loan-booking › "Supervisor tries to retry", "Loan officer tries to retry", "Retrying a
    rejected booking", "Retrying a mismatched booking", "Retry from a stale page", "Booking
    retry on a disbursed case"
  - loan-booking › "Booking retry ends rejected", "Booking retry ends mismatch" (test doubles),
    "Failed retry after another request moved the case" (a test double holds the first
    retry's core call)
  - loan-booking › "Retry sent twice", "A replayed failed retry does not call the core",
    "Missing idempotency key on check or retry" (retry part), "Same retry key from another
    loan operations user", "Two retries at the same time"
  - loan-disbursement › "Payout after a successful booking retry", "A payout mismatch cannot
    be retried", "Payout fails after a booking retry"
  - loan-disbursement › "Marco retries the payout", "Payout that was made but not confirmed",
    "Retry while the service is still unavailable", "Retry that times out", "Booked case whose
    payout never started" (the fixture stops the request after transaction 1)
  - loan-disbursement › "Supervisor tries to retry the payout", "Loan officer tries to retry
    the payout", "Retry on a case that is not booked", "Retry from a stale page"
  - loan-disbursement › "Retry sent twice", "Missing idempotency key on a retry", "Same key
    used on another case", "Same retry key from another loan operations user", "Two retries
    at the same time"
  - loan-disbursement › "Double-click on the payout retry sends one request" (API part: the
    same retry sent twice at once with one key gives one DISBURSED move and one disbursement)
  - loan-disbursement › "The payout retry wins the race with the check", "The check's payout
    wins the race with a payout retry", "Replaying a check whose payout lost the race", "A
    booking retry's payout loses the race", "The check's own payout fails after the case was
    disbursed meanwhile" (a test double holds the losing payout call)
  - loan-booking › "Retry booking button disabled while pending" (API part: covered by "Retry
    sent twice")
  - loan-disbursement › "Booking-retry key reused for a payout retry", "Payout retry ends
    rejected", "Payout retry ends mismatch" (test doubles), "Failed payout retry after the
    case was disbursed meanwhile" (a test double holds the retry's payout call)
  - loan-disbursement › "Payout retry on a disbursed case", "Other moves out of DISBURSED",
    "Retrying a refused payout"
  - role-access › "Every role against every endpoint", for the two retry rows

## 7. Read side: loan account, records agree, exceptions (AIM-7, AIM-8) [backend-dev]

- [x] 7.1 Extend `GET /api/v1/applications/:id` per design D9 (`loanAccount` and
  `disbursement` came with task 5.5):
  - `recordsAgree` built from D6's functions;
  - the remaining `actions` flags (`retryBooking`, `retryDisbursement`). `checkBooking` came
    with 5.2 and is false for the maker.

  Verify: no lending module imports a `core_sim` entity, and the recordsAgree API fields match
  the loan-disbursement Scenarios.
- [x] 7.2 Add `?view=booking-exceptions` to `GET /api/v1/applications` (design D12): BOOKING_FAILED,
  plus BOOKED with no successful payout (a failed payout, or a payout not started), within the
  caller's case view. Verify: the list e2e
  for the existing views still passes.
- [x] 7.3 [qa-tester] Write API e2e tests. Verify these pass:
  - loan-disbursement › "Net amount and fee are shown" (API part), "Core unavailable when the
    page loads" (API part), "Core times out when the page loads" (API part), "Core holds no
    record of the booked account" (API part)
  - loan-disbursement › "F1 disbursement panel" and "F2 disbursement panel" (API fields), "F1
    records agree", "F2 records agree, every schedule line included", "Payout that differs is
    shown", "Dates are not compared" (API fields)
  - loan-disbursement › "Failed payout in the booking exceptions view", "Disbursed case leaves
    the exceptions view"
  - loan-booking › "Marco's booking exceptions", "The supervisor sees the same list", "An
    approver sees none", "A loan officer sees the same rows through the API", "Booked cases in
    the exceptions tab" (API part: the list's rows and labels)
  - the lines group 6 left for this group: the booking-exceptions list assertions in the retry
    Scenarios of `booking-retry.e2e-spec.ts` (for example "still lists her case, shown as
    'Booked, not yet disbursed'", "does not list it", "Booked, payout not started"), and the
    `actions.retryBooking` and `actions.retryDisbursement` flags: retryBooking is true for loan
    operations on BOOKING_FAILED whose latest book attempt is `unavailable`; retryDisbursement
    is true for loan operations on BOOKED whose latest payout attempt is `unavailable` or
    absent, and false otherwise

## 8. Staff console: booking, check, failure, account and payout panels [frontend-dev]

- [x] 8.1 Add `ScheduleTable` to `packages/ui`: a list at 360 px and a table at 1280 px, with
  the "Simulated" badge. Add `booking-panel.tsx` (checklist, destination field, submit behind
  `ConfirmDialog`) and `booking-check-panel.tsx` (maker, figures, net proceeds, destination,
  check behind `ConfirmDialog`, and for the maker the spec's line "You prepared this booking;
  a different user must check it."). Add their Server Actions in `actions.ts`. Replace the
  four `z.custom` pass-throughs in `apps/backoffice/lib/api-client.ts` (`booking`,
  `loanAccount`, `disbursement`, `recordsAgree`) with full Zod schemas matching the core types,
  and add `api-client.test.ts` cases that reject a malformed value for each. Verify:
  backoffice typecheck and lint pass, and the new api-client tests pass.
- [x] 8.2 Add `booking-failure-panel.tsx` (the message for each cause, attempts, and "Retry
  booking" for loan operations only when the cause is `unavailable`), `loan-account-panel.tsx`,
  `disbursement-panel.tsx` ("Booked, not yet disbursed" or "Booked, payout not started",
  attempts, and "Retry disbursement"),
  and `records-agree-panel.tsx`, with their Server Actions. Add the "Booking exceptions" tab
  to the case list. Its rows use the case page's wording: the BOOKING_FAILED cause, "Booked,
  not yet disbursed" and "Booked, payout not started". Verify: backoffice typecheck and lint
  pass.
- [x] 8.3 [qa-tester] Write Vitest scenario tests. Verify these pass:
  - loan-booking › "Booking panel for Marco", "Submit confirmation", "Invalid destination in
    the form", "Stale page on submit", "Other roles see no submit action", "Submit button
    disabled while pending", "Booking panel at phone width"
  - loan-booking › "Check panel for Ella", "Check confirmation", "The maker sees no check
    action", "Self-check refusal shown on the page", "Booked account shown as simulated",
    "Check button disabled while pending", "Check panel at phone width"
  - loan-booking › "Timeout shown to loan operations", "Outage shown, and the supervisor gets
    no retry", "Retry confirmation", "Rejected shown with no action", "Mismatch shown with no
    action", "Attempts listed on the page", "Retry booking button disabled while pending",
    "Failed booking panel at phone width"
  - loan-booking › "Booking exceptions filter in the console", "Booked cases in the
    exceptions tab" (page part)
  - loan-disbursement › "Failed payout on the case page", "Net amount and fee are shown" (page
    part), "Failed payout in the booking exceptions view" (page part)
  - loan-disbursement › "F1 loan account and schedule", "F2 schedule with its last line",
    "Loan account on a booked case whose payout failed", "Core unavailable when the page
    loads" (page part)
  - loan-disbursement › "F1 disbursement panel", "F2 disbursement panel", "Status reads
    clearly"
  - loan-disbursement › "F1 records agree", "F2 records agree, every schedule line included",
    "Payout that differs is shown", "Dates are not compared" (page part), "Records not
    compared while the core cannot be read", "Payout not compared before a payout", "Core
    holds no record of the booked account" (page part)
  - loan-booking › "A viewer who may not check sees who must"
  - loan-disbursement › "Retry confirmation", "No retry action for other roles or causes",
    "Stale page on retry", "Double-click on the payout retry sends one request", "Panels at
    phone width", "Panels at desktop width"
  - loan-disbursement › "Payout amount differs" (page part), "Core times out when the page
    loads" (page part), "Booked case whose payout never started" (page part)
  - loan-disbursement › "The service already holds a payout for the account" (page part)

## 9. Boundary lint (G-16) [implementer]

- [x] 9.1 Add the `no-restricted-imports` block to `eslint.config.mjs` (design D11). Lending
  code in `apps/api/src/**` outside `adapters/**` may not import the core-sim, core-banking or
  disbursement adapter internals; module files are allowed. Add the permanent regression
  test `apps/api/src/lint-boundary.spec.ts`. It uses ESLint's Node API and `lintText` on an
  in-memory probe: the import is an error under `apps/api/src/applications/` and allowed under
  `apps/api/src/adapters/`. No CI file changes. Verify:
  - `pnpm turbo run lint` passes;
  - the regression test passes in the API test suite, and fails if the rule block is removed;
  - the rule is described in the README's architecture notes (documenter).

## 10. Docs and backlog [documenter, product-analyst]

- [x] 10.1 [documenter] In the README:
  - list the four endpoints and the booking-exceptions view;
  - add `SELF_CHECK_NOT_ALLOWED` (403) and `RETRY_NOT_AVAILABLE` (409) to the list of problem
    codes and the per-code table;
  - say that payout figures are net of the processing fee and that the destination is
    synthetic;
  - say that the core and the payout are labelled Simulated.

  In `packages/base/src/application-lifecycle/README.md`, move the five rows from "Planned" to
  "In the table now", with loan operations as the retry actor (G-11). Verify: both READMEs
  list the rows and endpoints as built.
- [x] 10.2 [product-analyst] In BACKLOG.md:
  - update AIM-8's story: net proceeds, the one check pays out, and the Open line removed.
    Add the records-agree check to AIM-8's Proves line (G-21);
  - update AIM-9's story: loan operations retries, BOOKING_FAILED with a cause; AIM-9 keeps
    the admin-console fault control and the demo;
  - set AIM-7's and AIM-8's "Change:" lines to this change.

  Verify: the stories match ADR-003 R1, R2, R4 and R8.

## 11. End-to-end check [backend-dev]

- [x] 11.1 Run these through the API on a clean database with the Compose stack:
  - **F1:** Maria Santos, from OFFER_ACCEPTED to DISBURSED.
  - **F2:** Joel Reyes, from OFFER_ACCEPTED to DISBURSED.
  - **§8c:** core in `timeout_after_commit`, check, BOOKING_FAILED, core back to normal, Marco
    retries, BOOKED then DISBURSED, with one account in the core. The fault mode is read at
    API start-up, so set `SIM_CORE_BANKING_MODE=timeout_after_commit` for the `api` service
    and restart only that service. Then set it back to `normal` and restart again. The
    database keeps the case across restarts.

  Then run `pnpm turbo run lint typecheck test build`. Verify:
  - both journeys end DISBURSED with net proceeds "147000.00" and "117600.00";
  - "records agree" is true field by field;
  - every history entry appears in order;
  - the whole workspace is green.

## Workflow follow-up

- `/spec-review`, a manual test, then `/code-review` by the reviewer agent.
  - The security-reviewer covers maker-checker, roles, money, idempotency, the append-only
    records and the boundary rule.
  - The design-reviewer covers the case page panels and the case list tab.
  - The web-e2e agent runs F1 and F2 to DISBURSED and the failure-and-retry journey in the
    browser.
- Write the AIM-7 and AIM-8 entries in `docs/ai-evidence/log.md`.
- Archive on the branch (`/opsx:archive`) and check `openspec/specs/`.
- The solutions-architect agent then updates `docs/architecture/`:
  - closes G-4, G-5, G-11, G-14, G-15, G-21 and G-24 and the code-boundary part of G-16 in
    `10-gaps-and-decisions.md`;
  - in §6, adds the `mismatch` cause and the staff actors: the supervisor for the check and
    its payout, loan operations for retries (ADR-003 amendment);
  - in §5, adds the booking attempts and the payout figures lending keeps (the declared
    departure);
  - updates `09-delivery-view.md`.

  The README's source ranking already lists ADR-002 and ADR-003 as Accepted.
- Carry assumptions 4b-1 to 4b-4 to the design notes (AIM-21).
