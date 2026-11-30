# loan-booking Specification

## Purpose
Takes an OFFER_ACCEPTED case through booking with maker-checker: loan operations submits the booking with a synthetic payout destination, a different user in the loan operations supervisor role checks it, and the simulated core banking service opens the loan account. The account is compared with the accepted offer, a failed booking is held in BOOKING_FAILED with its cause, and loan operations can retry an unavailable booking with the same key. The payout that follows BOOKED is specified in `loan-disbursement`.

## Requirements

### Requirement: Loan operations submits the booking of an accepted offer
A loan operations user SHALL be able to submit the booking of an OFFER_ACCEPTED case whose pre-booking checklist is complete (approved or auto-approved, offer accepted, signed with the simulated e-signature), with a synthetic payout destination. In one transaction it SHALL store the booking with its maker and destination, create its booking and disbursement keys on the server, move the case to BOOKING_PENDING_CHECK and append one history entry. Submitting SHALL call no simulated service.

#### Scenario: F1, Marco submits Maria Santos's booking
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED with the offer "150000.00" over 24 months, grade A, 24 instalments of "8050.00", processing fee "3000.00"
- **WHEN** Marco Bautista sends `POST /api/v1/applications/:id/booking` with the case's current version and `destinationAccount` "100200300401"
- **THEN** the response is 200 with Maria Santos's `applicationId`, the status BOOKING_PENDING_CHECK, the case's new version, and an outcome holding the booking with the maker "Marco Bautista", the destination "100200300401", no checker and no attempts
- **AND** a following read of the case shows the same booking and the newest history entry "Offer accepted → Booking pending check" by Marco Bautista, Loan operations, with the reason "Booking submitted for check. Payout to synthetic account ending 0401."
- **AND** the simulated core banking service and the simulated disbursement service received no request

#### Scenario: F2, Marco submits Joel Reyes's booking
- **GIVEN** Joel Reyes's case is OFFER_ACCEPTED with the offer "120000.00" over 36 months, grade C, 35 instalments of "5253.33" and a last instalment of "5253.45", processing fee "2400.00"
- **WHEN** Marco Bautista submits its booking with `destinationAccount` "100200300402"
- **THEN** the response's status is BOOKING_PENDING_CHECK, and the case's newest history entry is by Marco Bautista, Loan operations, with the reason "Booking submitted for check. Payout to synthetic account ending 0402."

#### Scenario: The server creates the booking's keys
- **GIVEN** Marco Bautista submitted the bookings of Maria Santos and Joel Reyes
- **WHEN** the two bookings are inspected
- **THEN** each holds a booking key and a disbursement key that the server created, neither taken from the request
- **AND** the four keys are all different

### Requirement: The payout destination is a synthetic account number of 10 to 16 digits
The booking's `destinationAccount` SHALL be a string of 10 to 16 digits and nothing else. Anything else, or a missing value, SHALL be refused with 422 `VALIDATION_FAILED` with a field error for "destinationAccount" reading "Enter a synthetic account number of 10 to 16 digits.", and SHALL store nothing and write no history.

#### Scenario: Destination of 9 digits
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Marco Bautista submits its booking with `destinationAccount` "100200300"
- **THEN** the response is 422 with code `VALIDATION_FAILED` and a field error for "destinationAccount" reading "Enter a synthetic account number of 10 to 16 digits."
- **AND** the case is still OFFER_ACCEPTED with the same version, no booking and no new history entry

#### Scenario: Destination of 17 digits, with letters or with separators
- **WHEN** Marco Bautista submits a booking with `destinationAccount` "10020030040100000", "10020030040A" or "1002-0030-0401"
- **THEN** each is refused with 422 `VALIDATION_FAILED` and the field error for "destinationAccount", and nothing is stored

#### Scenario: Destination missing or sent as a number
- **WHEN** Marco Bautista submits a booking without `destinationAccount`, or with it as the JSON number 100200300401
- **THEN** the response is 422 with code `VALIDATION_FAILED` and the field error for "destinationAccount"

#### Scenario: Destinations on the limits are accepted
- **WHEN** Marco Bautista submits bookings with `destinationAccount` "1002003004" (10 digits) and "1002003004010000" (16 digits) on two OFFER_ACCEPTED cases
- **THEN** both are accepted and stored exactly as sent

### Requirement: Only loan operations submits a booking, from OFFER_ACCEPTED, on the current version
The system SHALL refuse a booking submitted by any role but loan operations with 403 `ROLE_NOT_ALLOWED`; then from a version that is no longer current with 409 `CONCURRENT_UPDATE`; then, on the current version, on a case not in OFFER_ACCEPTED with 409 `INVALID_STATUS_TRANSITION`. A refused submit SHALL store nothing and write no history.

#### Scenario: Supervisor tries to submit
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Ella Reyes submits its booking
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED` and the case is still OFFER_ACCEPTED with no booking

#### Scenario: Loan officer tries to submit
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Paolo Tan submits its booking
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

#### Scenario: Booking a case that is not OFFER_ACCEPTED
- **GIVEN** Maria Santos's case is BOOKING_FAILED at version 6
- **WHEN** Marco Bautista submits a booking for it with a new `Idempotency-Key`, sending the current version 6
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION` and the case still has its one booking, unchanged, at version 6

#### Scenario: Submitting twice with different keys
- **GIVEN** Marco Bautista submitted Maria Santos's booking and the case is BOOKING_PENDING_CHECK at version 5
- **WHEN** he submits it again with a new `Idempotency-Key`, sending the current version 5
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION`
- **AND** the case is still at version 5 with one booking, with the first destination, and one "Offer accepted → Booking pending check" history entry

#### Scenario: Submit from a stale page
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED at version 4
- **WHEN** Marco Bautista submits its booking sending the old version 3, while the current version is 4
- **THEN** the response is 409 with code `CONCURRENT_UPDATE` and nothing is stored

#### Scenario: Two submits at the same time
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED at version 4
- **WHEN** two submits, both sending version 4 and with different keys, arrive at the same time, and both requests pass their checks before either commits
- **THEN** exactly one is applied and the other is refused with 409 `CONCURRENT_UPDATE`
- **AND** the case has one booking and one "Offer accepted → Booking pending check" history entry

### Requirement: Submitting a booking is idempotent
Every submit SHALL carry a UUID `Idempotency-Key` header, or get 422. An accepted submit SHALL answer 200 with `{ applicationId, status, version, outcome }`, the outcome being the booking. The key is bound to its action, case, body and user: a repeat matching all four SHALL answer 200 with the original result and `Idempotent-Replayed: true`, change nothing and call no service; the key reused with another action, case, body or user SHALL get 409 `IDEMPOTENCY_KEY_REUSED`.

#### Scenario: Submit sent twice
- **GIVEN** Marco Bautista submitted Maria Santos's booking with key K, and the case is BOOKING_PENDING_CHECK
- **WHEN** Marco Bautista sends the same request with key K again
- **THEN** the response is 200 with the original result, the same `{ applicationId, status, version, outcome }` as the first response, and the header `Idempotent-Replayed: true`
- **AND** nothing changes: the case has the same version, exactly one booking with the same booking key and disbursement key, and one "Offer accepted → Booking pending check" history entry
- **AND** no service is called: the simulated core banking and disbursement services received no request

#### Scenario: Same submit key from another loan operations user
- **GIVEN** Marco Bautista submitted Maria Santos's booking with key K
- **AND** a second loan operations user, Nina Cruz, was created by a test-only fixture through the owner login
- **WHEN** Nina Cruz sends the same submit request with key K
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`
- **AND** nothing changes: the case has the same version and one booking with the maker "Marco Bautista", and no new history entry

#### Scenario: Same key with another destination
- **GIVEN** Marco Bautista submitted Maria Santos's booking with key K and destination "100200300401"
- **WHEN** he sends a submit with key K and destination "100200300499"
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED` and the booking's destination is still "100200300401"

#### Scenario: Missing idempotency key on submit
- **WHEN** a submit is sent without an `Idempotency-Key` header, or with a value that is not a UUID
- **THEN** the response is 422 with a field error for "Idempotency-Key" and nothing is stored

#### Scenario: Same submit key used on another case
- **GIVEN** Marco Bautista submitted Maria Santos's booking with key K
- **WHEN** he submits Joel Reyes's OFFER_ACCEPTED booking with key K
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED` and Joel Reyes's case is still OFFER_ACCEPTED with no booking

#### Scenario: Submit key reused for a check
- **GIVEN** Marco Bautista submitted Maria Santos's booking with key K, and the case is BOOKING_PENDING_CHECK at version 5
- **WHEN** Ella Reyes sends a check of Maria Santos's booking with key K, sending the current version 5
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`
- **AND** nothing changes: the case is still BOOKING_PENDING_CHECK at version 5 with no checker, no attempt and no new history entry
- **AND** the simulated core banking service received no request

### Requirement: The supervisor's check books the loan in the simulated core
A loan operations supervisor other than the booking's maker SHALL be able to check a BOOKING_PENDING_CHECK case. The system SHALL first ask the simulated core, with a deadline and outside any transaction, to create the loan account under the booking's key. When the account matches the offer, it SHALL then, in one transaction, store the check and the account number, move the case to BOOKED and append one history entry by the checker. The payout that follows is specified in `loan-disbursement`.

#### Scenario: F1, Ella checks and books Maria Santos's loan
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK with the booking Marco Bautista submitted
- **AND** the simulated core banking service is set to normal
- **WHEN** Ella Reyes sends `POST /api/v1/applications/:id/booking/check` with the case's current version
- **THEN** the response is 200 and its outcome holds the successful booking attempt with a loan account number matching "SIM-LA-" followed by 6 digits
- **AND** a following read of the case shows the booking's maker "Marco Bautista", checker "Ella Reyes" and that loan account number, labelled "Simulated core banking"
- **AND** the case's history has the entry "Booking pending check → Booked" by Ella Reyes, Loan operations supervisor, with the reason "Checked and booked. Loan account SIM-LA-xxxxxx (Simulated core banking)." naming that account number
- **AND** the simulated core holds exactly one loan account for Maria Santos's application: "150000.00" over 24 months, interest "43200.00", total of payments "193200.00", processing fee "3000.00", 24 instalments of "8050.00", created under the booking's key

#### Scenario: F2, Ella checks and books Joel Reyes's loan
- **GIVEN** Joel Reyes's case is BOOKING_PENDING_CHECK with the booking Marco Bautista submitted
- **WHEN** Ella Reyes checks it
- **THEN** the case's history has the entry "Booking pending check → Booked" by Ella Reyes, Loan operations supervisor, naming an account "SIM-LA-" followed by 6 digits
- **AND** the simulated core's account for Joel Reyes's application is "120000.00" over 36 months, interest "69120.00", total of payments "189120.00", processing fee "2400.00", 35 instalments of "5253.33" and a last instalment of "5253.45"

#### Scenario: The case stays BOOKED when the payout cannot follow
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **AND** the simulated disbursement service is set to outage, so the payout fails as specified in `loan-disbursement`
- **WHEN** Ella Reyes checks the booking
- **THEN** the response is 200 with the status BOOKED
- **AND** a following read of the case shows its loan account number with the "Simulated" label

### Requirement: The maker can never check their own booking
The system SHALL refuse a check by the user who submitted the booking with 403 `SELF_CHECK_NOT_ALLOWED`, the title "You can't check your own booking" and the detail "You prepared this booking; a different user must check it.", whatever role that user holds when checking. It SHALL compare user ids on the server before calling the core and again in the transaction that moves the case. A refused check SHALL send nothing to the core, store nothing and change nothing.

#### Scenario: Marco, promoted to supervisor, tries to check his own booking
- **GIVEN** Marco Bautista submitted Maria Santos's booking and the case is BOOKING_PENDING_CHECK
- **AND** a test-only fixture then changed Marco Bautista's role to loan operations supervisor through the owner login, and he signed in again
- **WHEN** Marco Bautista checks Maria Santos's booking, sending the current version 5
- **THEN** the response is 403 with code `SELF_CHECK_NOT_ALLOWED`, the title "You can't check your own booking" and the detail "You prepared this booking; a different user must check it."
- **AND** the simulated core banking service received no request and holds no account for Maria Santos's application
- **AND** the case is still BOOKING_PENDING_CHECK with the same version, no checker and no new history entry

### Requirement: Only a loan operations supervisor checks, from BOOKING_PENDING_CHECK, on the current version
The system SHALL refuse a check by any role but loan operations supervisor with 403 `ROLE_NOT_ALLOWED`; then from a version that is no longer current with 409 `CONCURRENT_UPDATE`; then, on the current version, on a case not in BOOKING_PENDING_CHECK with 409 `INVALID_STATUS_TRANSITION`; then by the maker with 403 `SELF_CHECK_NOT_ALLOWED`. A refused check SHALL send nothing to the core, store nothing and write no history.

#### Scenario: Loan operations tries to check
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **WHEN** Marco Bautista, still in the loan operations role, checks it
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED` and the core received no request

#### Scenario: Loan officer or approver tries to check
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **WHEN** Paolo Tan, then Rina Aquino, checks it
- **THEN** each response is 403 with code `ROLE_NOT_ALLOWED`

#### Scenario: Checking a case that was not submitted for booking
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED at version 4 with no booking
- **WHEN** Ella Reyes checks it, sending the current version 4
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION` and the core received no request

#### Scenario: Checking a case again after it was booked
- **GIVEN** Ella Reyes checked Maria Santos's booking while the simulated disbursement service was in outage, so the case is BOOKED at version 6
- **WHEN** she checks it again with a new `Idempotency-Key`, sending the current version 6
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION` and the simulated core still holds one account for the application
- **AND** the case is still BOOKED at version 6 with one check and no new history entry

#### Scenario: Check from a stale page
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK at version 5
- **WHEN** Ella Reyes checks it sending the old version 4, while the current version is 5
- **THEN** the response is 409 with code `CONCURRENT_UPDATE`, the core received no request and the case is unchanged

### Requirement: The booked account is compared with the accepted offer
Before BOOKED is committed, the system SHALL compare the account the core returned with the accepted offer by value: principal, tenor, monthly add-on rate, processing fee rate, interest, total of payments, processing fee, instalment count, and each schedule line's instalment, principal part and interest part, but never a date. Any difference SHALL move the case to BOOKING_FAILED with the cause `mismatch`, storing the account number and the differing fields, and not to BOOKED.

#### Scenario: Core returns a different interest
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **AND** a test double of the core banking adapter returns an account whose interest is "43200.01", with every other figure as the offer
- **WHEN** Ella Reyes checks the booking
- **THEN** the response is 200 with the status BOOKING_FAILED
- **AND** the response's outcome, and a following read of the case, show the booking's latest attempt with the cause `mismatch`, the account number the double returned, and the differing field "interest"
- **AND** the case's newest history entry is "Booking pending check → Booking failed" by Ella Reyes, Loan operations supervisor, with the reason "The booked account doesn't match the accepted offer (interest). Account SIM-LA-xxxxxx." naming the account number the double returned
- **AND** the case never reached BOOKED and no payout was attempted

#### Scenario: F2, a different last instalment is a mismatch
- **GIVEN** Joel Reyes's case is BOOKING_PENDING_CHECK
- **AND** a test double of the core banking adapter returns an account whose 36th instalment is "5253.46", with every other figure as the offer
- **WHEN** Ella Reyes checks the booking
- **THEN** the case is BOOKING_FAILED with the cause `mismatch` naming instalment 36 as the differing field

#### Scenario: A different principal part on one line is a mismatch
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **AND** a test double of the core banking adapter returns an account whose instalment 12 has the same instalment "8050.00" but a principal part and interest part that differ from the offer's line 12 by "0.01" each
- **WHEN** Ella Reyes checks the booking
- **THEN** the case is BOOKING_FAILED with the cause `mismatch` naming the principal part and interest part of instalment 12

#### Scenario: Booking on a later day than the quote still agrees
- **GIVEN** Maria Santos's offer was quoted for 28 November 2026
- **AND** Ella Reyes checks her booking on 1 December 2026 (Asia/Manila), so the account's value date, maturity date and due dates differ from the quote's
- **AND** every money figure and schedule line of the account equals the offer's
- **WHEN** the check runs
- **THEN** the case moves to BOOKED with no mismatch

#### Scenario: Amounts compared by value
- **GIVEN** a test double of the core banking adapter returns Maria Santos's account with the interest written "43200.0" and every other figure as the offer
- **WHEN** Ella Reyes checks the booking
- **THEN** the case moves to BOOKED with no mismatch

### Requirement: A failed booking moves the case to BOOKING_FAILED with a stored cause
When the core call fails, the system SHALL keep the stored check, record the attempt with its cause, move the case BOOKING_PENDING_CHECK → BOOKING_FAILED and append one history entry by the checker whose reason names the cause and no person. The cause SHALL be `unavailable` with "outage" (no account was created) or "timeout" (no answer in time; outcome unknown), `rejected` with the core's code and any account number, or `mismatch`. The check SHALL answer 200 with the status BOOKING_FAILED.

#### Scenario: Core banking in outage
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **AND** the simulated core banking service is set to outage
- **WHEN** Ella Reyes checks the booking
- **THEN** the response is 200 with the status BOOKING_FAILED
- **AND** a following read of the case shows the booking's checker "Ella Reyes" and its one attempt with the cause `unavailable` with "outage"
- **AND** the case's newest history entry is "Booking pending check → Booking failed" by Ella Reyes, Loan operations supervisor, with the reason "Core banking (simulated) is unavailable (outage); no account was created."
- **AND** the simulated core holds no account for Maria Santos's application

#### Scenario: Core banking in timeout
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **AND** the simulated core banking service is set to timeout and the service timeout is 2 seconds
- **WHEN** Ella Reyes checks the booking
- **THEN** the response arrives after about 2 seconds with 200 and the status BOOKING_FAILED
- **AND** its outcome holds the booking attempt with the cause `unavailable` with "timeout"
- **AND** the newest history entry is "Booking pending check → Booking failed" by Ella Reyes, Loan operations supervisor, with the reason "Core banking (simulated) did not answer in time (timeout); the outcome is unknown. A retry with the same key is safe."

#### Scenario: Core banking commits and then times out
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **AND** the simulated core banking service is set to timeout_after_commit and the service timeout is 2 seconds
- **WHEN** Ella Reyes checks the booking
- **THEN** the response arrives after about 2 seconds with 200, the status BOOKING_FAILED and an attempt with the cause `unavailable` with "timeout"
- **AND** the newest history entry is by Ella Reyes, Loan operations supervisor, with the same reason as a timeout
- **AND** the simulated core holds exactly one account for Maria Santos's application, created under the booking's key, which a following read of the case does not yet show

#### Scenario: Core refuses because the application is already booked
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK
- **AND** the simulated core already holds an account for Maria Santos's application, created directly in the core under another key
- **WHEN** Ella Reyes checks the booking
- **THEN** the response is 200 with the status BOOKING_FAILED
- **AND** its outcome holds the booking attempt with the cause `rejected`, the code `ALREADY_BOOKED` and the existing account's number
- **AND** the newest history entry is "Booking pending check → Booking failed" by Ella Reyes, Loan operations supervisor, with the reason "Core banking (simulated) refused the booking (ALREADY_BOOKED, account SIM-LA-xxxxxx)." naming the existing account's number
- **AND** the simulated core still holds exactly one account for the application

### Requirement: Loan operations retries an unavailable booking with the same key
Loan operations, the maker included, SHALL be able to retry a BOOKING_FAILED case whose latest cause is `unavailable` with the check's booking key and request, storing no new check. A matching account SHALL in one transaction be stored and move the case to BOOKED, with one history entry by the retrier naming no person. A failed retry SHALL record its attempt, changing no status, version or history, only if the case kept its starting version; else 409 `CONCURRENT_UPDATE`, recording nothing.

#### Scenario: Marco retries after an outage
- **GIVEN** Ella Reyes checked Maria Santos's booking while core banking was in outage, and the case is BOOKING_FAILED with the cause `unavailable` with "outage"
- **AND** the simulated core banking service is now set to normal
- **WHEN** Marco Bautista sends `POST /api/v1/applications/:id/booking/retry` with the case's current version
- **THEN** the response is 200
- **AND** the simulated core received the same booking key and the same request as at the check, and holds exactly one account for the application
- **AND** the case's history has the entry "Booking failed → Booked" by Marco Bautista, Loan operations, with the reason "Booking retried with the same key; the earlier check stands. Loan account SIM-LA-xxxxxx (Simulated core banking)." naming that account number
- **AND** a following read of the case shows the booking's checker is still "Ella Reyes" and the booking has one check
- **AND** the payout that follows is as specified in `loan-disbursement`

#### Scenario: Booking retry ends rejected
- **GIVEN** Maria Santos's case is BOOKING_FAILED at version 6 with one attempt, its cause `unavailable` with "outage"
- **AND** a test double of the core banking adapter refuses the booking with the code `INVALID_REQUEST`
- **WHEN** Marco Bautista retries the booking, sending the current version 6
- **THEN** the response is 200 with the status BOOKING_FAILED and an outcome holding the new attempt with the cause `rejected` and the code `INVALID_REQUEST`
- **AND** a following read of the case shows it still BOOKING_FAILED at version 6 with two attempts, the latest `rejected`, and no new history entry
- **AND** a further retry by Marco Bautista with a new key, sending the current version 6, is refused with 409 `RETRY_NOT_AVAILABLE`, and the core receives no request for it

#### Scenario: Booking retry ends mismatch
- **GIVEN** Maria Santos's case is BOOKING_FAILED at version 6 with one attempt, its cause `unavailable` with "outage"
- **AND** a test double of the core banking adapter returns an account whose interest is "43200.01", with every other figure as the offer
- **WHEN** Marco Bautista retries the booking, sending the current version 6
- **THEN** the response is 200 with the status BOOKING_FAILED and an outcome holding the new attempt with the cause `mismatch`, the account number the double returned and the differing field "interest"
- **AND** a following read of the case shows it still BOOKING_FAILED at version 6 with two attempts, the latest `mismatch`, and no new history entry
- **AND** a further retry by Marco Bautista with a new key, sending the current version 6, is refused with 409 `RETRY_NOT_AVAILABLE`, and the core receives no request for it

#### Scenario: Failed retry after another request moved the case
- **GIVEN** Maria Santos's case is BOOKING_FAILED at version 6 with the cause `unavailable` with "outage"
- **AND** a second loan operations user, Nina Cruz, was created by a test-only fixture through the owner login
- **AND** a test double of the core banking adapter holds Marco Bautista's call, answers other calls normally, and the simulated disbursement service is set to normal
- **WHEN** Marco Bautista retries the booking sending version 6, and while his core call is held Nina Cruz retries it sending version 6 and her retry succeeds
- **AND** the test double then fails Marco Bautista's held call with `unavailable` "outage"
- **THEN** Marco Bautista's response is 409 with code `CONCURRENT_UPDATE`, and no attempt is recorded for his request
- **AND** the case is as Nina Cruz's request left it: DISBURSED, with one "Booking failed → Booked" history entry by Nina Cruz, Loan operations, and one successful booking attempt

### Requirement: A booking retry is refused when it cannot help or the user may not make it
A booking retry SHALL be refused, in this order: 403 `ROLE_NOT_ALLOWED` for any role but loan operations; 409 `CONCURRENT_UPDATE` from a stale version; 409 `INVALID_STATUS_TRANSITION` on a case not BOOKING_FAILED, DISBURSED included; 409 `RETRY_NOT_AVAILABLE`, titled "This can't be retried" with a detail naming the cause and "Retrying will not help. Escalate this case.", if the latest cause is `rejected` or `mismatch`. A refused retry SHALL call no service, store nothing and write no history.

#### Scenario: Supervisor tries to retry
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable`
- **WHEN** Ella Reyes retries it
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED` and the core received no request

#### Scenario: Loan officer tries to retry
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable`
- **WHEN** Paolo Tan retries it
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

#### Scenario: Retrying a rejected booking
- **GIVEN** Maria Santos's case is BOOKING_FAILED at version 6 with the cause `rejected` (`ALREADY_BOOKED`)
- **WHEN** Marco Bautista retries it, sending the current version 6
- **THEN** the response is 409 with code `RETRY_NOT_AVAILABLE`, the title "This can't be retried" and a detail that names the cause "rejected" and says "Retrying will not help. Escalate this case."
- **AND** the core received no request and the case is still BOOKING_FAILED at version 6 with no new history entry or attempt

#### Scenario: Retrying a mismatched booking
- **GIVEN** Maria Santos's case is BOOKING_FAILED at version 6 with the cause `mismatch`
- **WHEN** Marco Bautista retries it, sending the current version 6
- **THEN** the response is 409 with code `RETRY_NOT_AVAILABLE` and a detail that names the cause "mismatch" and says "Retrying will not help. Escalate this case."

#### Scenario: Retry from a stale page
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable` at version 6
- **WHEN** Marco Bautista retries it sending the old version 5, while the current version is 6
- **THEN** the response is 409 with code `CONCURRENT_UPDATE` and the core received no request

#### Scenario: Booking retry on a disbursed case
- **GIVEN** Maria Santos's case was booked by a retry and disbursed, and is DISBURSED at version 8
- **WHEN** Marco Bautista retries the booking with a new key, sending the current version 8
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION`
- **AND** the simulated core banking service received no request, no attempt is recorded, and the case is still DISBURSED at version 8 with no new history entry

### Requirement: A retry after a timeout after commit returns the account the core already holds
When the core committed the account but did not answer in time, a retry with the same booking key SHALL receive that same account from the core, and the case SHALL be booked with it. The core SHALL hold exactly one account for the application afterwards.

#### Scenario: Timeout after commit, then a safe retry
- **GIVEN** Ella Reyes checked Maria Santos's booking while core banking was set to timeout_after_commit with a service timeout of 2 seconds
- **AND** the case is BOOKING_FAILED with the cause `unavailable` with "timeout", and the simulated core holds account A for the application
- **AND** the simulated core banking service is now set to normal
- **WHEN** Marco Bautista retries the booking
- **THEN** the response is 200 and its outcome holds the successful booking attempt with account A
- **AND** a following read of the case shows the loan account number A
- **AND** the history entry "Booking failed → Booked" by Marco Bautista, Loan operations, names account A
- **AND** the simulated core holds exactly one account for Maria Santos's application

### Requirement: A retry while the core is still unavailable records another attempt
A retry whose core call fails again with the cause `unavailable` SHALL record one more attempt with its cause, SHALL leave the case in BOOKING_FAILED, and SHALL write no history entry, since the status does not change. The response SHALL be 200 with the status BOOKING_FAILED and the new attempt as its outcome. Every attempt SHALL stay readable with the case.

#### Scenario: Retry during a continuing outage
- **GIVEN** Maria Santos's case is BOOKING_FAILED after a check during an outage, with one attempt
- **AND** the simulated core banking service is still set to outage
- **WHEN** Marco Bautista retries the booking
- **THEN** the response is 200 with the status BOOKING_FAILED and an outcome holding the new attempt with the cause `unavailable` with "outage"
- **AND** a following read of the case shows two attempts, oldest first, each with the cause `unavailable` with "outage" and its time
- **AND** the case's history has no new entry

#### Scenario: Retry that times out
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable`
- **AND** the simulated core banking service is set to timeout and the service timeout is 2 seconds
- **WHEN** Marco Bautista retries the booking
- **THEN** the response arrives after about 2 seconds with 200, the status BOOKING_FAILED, and an outcome holding the new attempt with the cause `unavailable` with "timeout"

### Requirement: Checking and retrying a booking are idempotent
Every check and retry SHALL carry a UUID `Idempotency-Key`, or get 422, and answer 200 with `{ applicationId, status, version, outcome }` (its attempts). The key binds action, case, body and user: a repeat matching all four SHALL answer 200 with what the request has recorded (its full result once finished) and `Idempotent-Replayed: true`, changing nothing and calling no service; any other reuse SHALL get 409 `IDEMPOTENCY_KEY_REUSED`.

#### Scenario: Check sent twice
- **GIVEN** Ella Reyes checked Maria Santos's booking with key K and the case was booked
- **WHEN** Ella Reyes sends the same request with key K again
- **THEN** the response is 200 with the original result, the same `{ applicationId, status, version, outcome }` as the first response, and the header `Idempotent-Replayed: true`
- **AND** nothing changes: the case has the same status, version and history, with one "Booking pending check → Booked" entry
- **AND** no service is called: the simulated core banking and disbursement services received no new request, and the simulated core holds one account for the application

#### Scenario: A repeat while the check is still paying out
- **GIVEN** Ella Reyes's check of Maria Santos's booking with key K has booked the case at version 6, and a test double holds its payout call
- **WHEN** Ella Reyes sends the same request with key K again
- **THEN** the response is 200 with status BOOKED, version 6 and the book attempt, and the header `Idempotent-Replayed: true`
- **AND** nothing changes and no service is called
- **AND** once the held payout completes, the first request answers 200 with status DISBURSED at version 7, and a further repeat with key K returns that same result

#### Scenario: Same check key from another supervisor
- **GIVEN** Ella Reyes checked Maria Santos's booking with key K
- **AND** a second loan operations supervisor, Lito Ramos, was created by a test-only fixture through the owner login
- **WHEN** Lito Ramos sends the same check request with key K
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`
- **AND** nothing changes: the case has the same status, version and history, the booking has one check, by Ella Reyes, and no service received a new request

#### Scenario: Retry sent twice
- **GIVEN** Marco Bautista retried Maria Santos's booking with key R and the case was booked
- **WHEN** Marco Bautista sends the same request with key R again
- **THEN** the response is 200 with the original result, the same `{ applicationId, status, version, outcome }` as the first response, and the header `Idempotent-Replayed: true`
- **AND** nothing changes: the case has the same status, version and history, with one "Booking failed → Booked" entry
- **AND** no service is called: the simulated core banking and disbursement services received no new request

#### Scenario: A replayed failed retry does not call the core
- **GIVEN** Marco Bautista retried Maria Santos's booking with key R during an outage, and the booking has two attempts
- **WHEN** Marco Bautista sends the same request with key R again
- **THEN** the response is 200 with the original result, the same `{ applicationId, status, version, outcome }` as the first response, and the header `Idempotent-Replayed: true`
- **AND** nothing changes: the case has the same version and the booking still has two attempts
- **AND** no service is called: the simulated core banking service received no new request

#### Scenario: Same retry key from another loan operations user
- **GIVEN** Marco Bautista retried Maria Santos's booking with key R
- **AND** a second loan operations user, Nina Cruz, was created by a test-only fixture through the owner login
- **WHEN** Nina Cruz sends the same retry request with key R
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`
- **AND** nothing changes: the case has the same status, version, attempts and history, and no service received a new request

#### Scenario: Missing idempotency key on check or retry
- **WHEN** a check or a retry is sent without an `Idempotency-Key` header, or with a value that is not a UUID
- **THEN** the response is 422 with a field error for "Idempotency-Key", the core received no request and nothing is stored

#### Scenario: Same check key used on another case
- **GIVEN** Ella Reyes checked Maria Santos's booking with key K
- **WHEN** she checks Joel Reyes's BOOKING_PENDING_CHECK booking with key K
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`, the core received no request for Joel Reyes, and his case is unchanged

#### Scenario: Same check key with another version
- **GIVEN** Ella Reyes checked Maria Santos's booking with key K from version 5
- **WHEN** she sends a check with key K from version 6
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`

### Requirement: Concurrent checks and retries on one case have one winner
Two checks, or two retries, of one case from the same version SHALL produce exactly one move: the other SHALL be refused with 409 `CONCURRENT_UPDATE` and change nothing. Both may reach the core with the same booking key; the core SHALL hold one account. No database transaction or row lock SHALL be held while the core is called, so the case stays readable during the call.

#### Scenario: Two checks at the same time
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK at version 5
- **WHEN** two checks by Ella Reyes, both sending version 5 and with different keys, arrive at the same time, and both requests pass their checks before either commits
- **THEN** exactly one books the case and the other is refused with 409 `CONCURRENT_UPDATE`
- **AND** the simulated core holds exactly one account for the application
- **AND** the case has one "Booking pending check → Booked" history entry and one check

#### Scenario: Two retries at the same time
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable` at version 6, and core banking now answers normally
- **WHEN** two retries by Marco Bautista, both sending version 6 and with different keys, arrive at the same time, and both requests pass their checks before either commits
- **THEN** exactly one books the case and the other is refused with 409 `CONCURRENT_UPDATE`
- **AND** the simulated core holds exactly one account for the application, and the case has one "Booking failed → Booked" history entry

#### Scenario: The case can be read while the core is answering
- **GIVEN** the simulated core banking service is set to timeout and the service timeout is 2 seconds
- **WHEN** Ella Reyes checks Maria Santos's booking and, while that check waits, Marco Bautista reads the case
- **THEN** Marco's read answers 200 at once with the case in BOOKING_PENDING_CHECK

### Requirement: Bookings, checks and attempts cannot be changed or deleted
Bookings, booking checks, booking attempts and booking request outcomes SHALL be append-only. The database SHALL refuse any update or delete of one, and the database login the API uses SHALL have no privilege to update, delete or truncate them.

#### Scenario: Editing a booking's destination is refused
- **GIVEN** Maria Santos's booking with destination "100200300401"
- **WHEN** an update of its destination to "100200300499" is attempted directly in the database
- **THEN** the database refuses it and the destination is unchanged

#### Scenario: Deleting a check or an attempt is refused
- **GIVEN** Maria Santos's booking with a check by Ella Reyes and a failed attempt
- **WHEN** a delete of the check, or an update of the attempt's cause, is attempted directly in the database
- **THEN** the database refuses each and the records are unchanged

#### Scenario: The API's database login cannot change booking records
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate bookings, booking checks, booking attempts or booking request outcomes
- **THEN** each attempt is refused with a permission error

#### Scenario: Editing a request outcome is refused
- **GIVEN** Ella Reyes's check of Maria Santos's booking stored the outcome "payout completed by another request"
- **WHEN** an update of that outcome, or a delete, is attempted directly in the database
- **THEN** the database refuses it and the outcome is unchanged

### Requirement: The database enforces the booking rules
The database SHALL refuse, whatever the API does: a check whose checker is the booking's maker; a second booking for an application; a booking that names another application's accepted offer; a booking key already used as another booking's booking key, or a disbursement key already used as another booking's disbursement key; and a second successful booking attempt for one booking.

#### Scenario: Database refuses a check by the maker
- **GIVEN** Marco Bautista submitted Maria Santos's booking
- **WHEN** a check of that booking with Marco Bautista as the checker is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Database refuses a second booking for one application
- **GIVEN** Maria Santos's application has a booking
- **WHEN** a second booking for it is inserted directly in the database
- **THEN** the database refuses it and the application still has one booking

#### Scenario: Database refuses a booking of another case's offer
- **GIVEN** Maria Santos's case and Joel Reyes's case each have an accepted offer
- **WHEN** a booking for Joel Reyes's application that names Maria Santos's offer is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Database refuses a reused booking or disbursement key
- **GIVEN** Maria Santos's booking holds booking key B and disbursement key D
- **WHEN** a booking for Joel Reyes's application using B as its booking key, or D as its disbursement key, is inserted directly in the database
- **THEN** the database refuses each

#### Scenario: Database refuses a second successful booking outcome
- **GIVEN** Maria Santos's booking has a successful attempt with its loan account number
- **WHEN** a second successful attempt for the same booking is inserted directly in the database
- **THEN** the database refuses it

### Requirement: The case page lets loan operations submit the booking after a confirmation
For an OFFER_ACCEPTED case, the case page SHALL show loan operations a booking panel with the pre-booking checklist, the offer's figures, the net proceeds after the fee, a destination field labelled "Synthetic" and a "Submit booking for check" action. Nothing SHALL be sent until the user confirms, and the action SHALL be disabled while its request is pending. Other roles SHALL see no submit action. Errors SHALL say what happened and what to do. The panel SHALL work at 360 px and 1280 px wide.

#### Scenario: Booking panel for Marco
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Marco Bautista opens it
- **THEN** he sees the checklist with all three items complete: auto-approved, offer accepted, and signed with the simulated e-signature reference starting "SIM-ES-"
- **AND** a destination field labelled "Synthetic" and the action "Submit booking for check"

#### Scenario: Submit confirmation
- **GIVEN** Marco Bautista entered "100200300401" on Maria Santos's OFFER_ACCEPTED case
- **WHEN** he presses "Submit booking for check"
- **THEN** a confirmation shows "Submit booking for Maria Santos: ₱150,000.00 over 24 months, 24 × ₱8,050.00. Net proceeds ₱147,000.00 after the ₱3,000.00 processing fee, paid to synthetic account 100200300401. A loan operations supervisor must check it."
- **AND** nothing is sent until he confirms, and after he confirms the case reads "Booking pending check"

#### Scenario: Invalid destination in the form
- **GIVEN** Marco Bautista entered "12345" as the destination
- **WHEN** he presses "Submit booking for check"
- **THEN** the destination field shows "Enter a synthetic account number of 10 to 16 digits." and no request is sent

#### Scenario: Stale page on submit
- **GIVEN** Marco Bautista's page shows Maria Santos's case at a version that is no longer current
- **WHEN** he confirms the submit
- **THEN** the page says the case changed and tells him to reload it, and no booking is stored

#### Scenario: Other roles see no submit action
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Ella Reyes or Paolo Tan opens it
- **THEN** neither sees "Submit booking for check"

#### Scenario: Submit button disabled while pending
- **GIVEN** Marco Bautista entered "100200300401" on Maria Santos's OFFER_ACCEPTED case and the submit confirmation is open
- **WHEN** he double-clicks the confirm button
- **THEN** exactly one submit request is sent
- **AND** the button is disabled until the response arrives

#### Scenario: Booking panel at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Marco Bautista opens Maria Santos's OFFER_ACCEPTED case
- **THEN** the checklist, the figures, the destination field and "Submit booking for check" are readable and usable without horizontal scrolling, and the same holds at 1280 px

### Requirement: The case page lets a different supervisor check the booking after a confirmation
For a BOOKING_PENDING_CHECK case, the case page SHALL show a loan operations supervisor who is not the maker the maker, the offer's figures, the net proceeds after the fee, the destination labelled "Synthetic" and an action that books only after a confirmation and is disabled while its request is pending. The maker SHALL see no check action, only "You prepared this booking; a different user must check it." The booked account SHALL show as "Simulated". It SHALL work at 360 px and 1280 px wide.

#### Scenario: Check panel for Ella
- **GIVEN** Marco Bautista submitted Maria Santos's booking to "100200300401"
- **WHEN** Ella Reyes opens the case
- **THEN** she sees "Prepared by Marco Bautista", "₱150,000.00 over 24 months", "24 × ₱8,050.00", net proceeds "₱147,000.00" after the "₱3,000.00" processing fee, and the destination "100200300401" labelled "Synthetic"

#### Scenario: Check confirmation
- **GIVEN** Ella Reyes is on Maria Santos's BOOKING_PENDING_CHECK case
- **WHEN** she presses the check action
- **THEN** a confirmation shows "Book and disburse? Core banking (simulated) opens the loan account for ₱150,000.00 over 24 months, and ₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300401 (Simulated disbursement). Prepared by Marco Bautista."
- **AND** nothing is sent until she confirms

#### Scenario: Check button disabled while pending
- **GIVEN** Ella Reyes is on Maria Santos's BOOKING_PENDING_CHECK case and the check confirmation is open
- **WHEN** she double-clicks the confirm button
- **THEN** exactly one check request is sent
- **AND** the button is disabled until the response arrives

#### Scenario: The maker sees no check action
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK with the booking Marco Bautista submitted
- **WHEN** Marco Bautista opens it, in the loan operations role or after a test-only fixture made him a loan operations supervisor
- **THEN** he sees no check action and the line "You prepared this booking; a different user must check it."

#### Scenario: Self-check refusal shown on the page
- **GIVEN** the API refuses a check with `SELF_CHECK_NOT_ALLOWED`
- **WHEN** the page shows the result
- **THEN** it shows "You can't check your own booking" and "You prepared this booking; a different user must check it.", and the case still reads "Booking pending check"

#### Scenario: Booked account shown as simulated
- **GIVEN** Ella Reyes checked Maria Santos's booking and it was booked
- **WHEN** the case page is shown
- **THEN** the loan account number "SIM-LA-" followed by 6 digits shows with a "Simulated" label

#### Scenario: Check panel at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Ella Reyes opens Maria Santos's BOOKING_PENDING_CHECK case
- **THEN** the maker, figures, net proceeds, destination and the check action are readable and usable without horizontal scrolling, and the same holds at 1280 px

### Requirement: A viewer who may not check sees who must check
On a BOOKING_PENDING_CHECK case, a viewer who is neither the maker nor allowed to check SHALL see no check action and the line "A loan operations supervisor other than the maker must check this booking."

#### Scenario: A viewer who may not check sees who must
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK with the booking Marco Bautista submitted
- **WHEN** Paolo Tan, a loan officer, opens it
- **THEN** he sees no check action and the line "A loan operations supervisor other than the maker must check this booking."

### Requirement: The case page explains a failed booking and offers a retry only when it can help
For a BOOKING_FAILED case, the case page SHALL show the latest cause's message (see the scenarios) and every attempt with its cause and time. Only for the cause `unavailable`, and only to loan operations, it SHALL offer "Retry booking" behind a confirmation that says the same key is reused and cannot create a second account, sending nothing until confirmed and disabled while its request is pending. `rejected` and `mismatch` SHALL show no action. The panel SHALL work at 360 px and 1280 px wide.

#### Scenario: Timeout shown to loan operations
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable` with "timeout"
- **WHEN** Marco Bautista opens it
- **THEN** he sees "Booking failed", the message "Booking not confirmed by core banking (simulated): it did not answer in time. The outcome is unknown. Retrying with the same key is safe and cannot create a second account." and the action "Retry booking"

#### Scenario: Outage shown, and the supervisor gets no retry
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable` with "outage"
- **WHEN** Ella Reyes opens it
- **THEN** she sees "Core banking (simulated) is unavailable (outage). No account was created. Retry the booking when it is back." and no "Retry booking" action

#### Scenario: Retry confirmation
- **GIVEN** Marco Bautista is on Maria Santos's BOOKING_FAILED case with the cause `unavailable`
- **WHEN** he presses "Retry booking"
- **THEN** a confirmation says the booking is retried with the same key and cannot create a second account, and nothing is sent until he confirms

#### Scenario: Retry booking button disabled while pending
- **GIVEN** Marco Bautista is on Maria Santos's BOOKING_FAILED case with the cause `unavailable` and the retry confirmation is open
- **WHEN** he double-clicks the confirm button
- **THEN** exactly one retry request is sent
- **AND** the button is disabled until the response arrives

#### Scenario: Rejected shown with no action
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `rejected`, code `ALREADY_BOOKED` and the existing account SIM-LA-100001
- **WHEN** Marco Bautista opens it
- **THEN** he sees "Core banking (simulated) refused the booking (ALREADY_BOOKED, account SIM-LA-100001). Retrying will not help. Escalate this case; it can't be resolved in this release." and no "Retry booking" action

#### Scenario: Mismatch shown with no action
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `mismatch` on "interest" and the account SIM-LA-100002
- **WHEN** Marco Bautista opens it
- **THEN** he sees "The account core banking (simulated) created doesn't match the accepted offer (interest). Account SIM-LA-100002. Retrying will not help. Escalate this case; it can't be resolved in this release." and no "Retry booking" action

#### Scenario: Attempts listed on the page
- **GIVEN** Maria Santos's booking has two failed attempts, both `unavailable` with "outage"
- **WHEN** Marco Bautista opens the case
- **THEN** both attempts are listed with their cause and time, and the history shows one "Booking pending check → Booking failed" entry

#### Scenario: Failed booking panel at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Marco Bautista opens a BOOKING_FAILED case
- **THEN** the message, the attempts and "Retry booking" are readable and usable without horizontal scrolling, and the same holds at 1280 px

### Requirement: Loan operations finds failed bookings in the booking exceptions list
`GET /api/v1/applications?view=booking-exceptions` SHALL list, within the caller's case view, every BOOKING_FAILED case and every BOOKED case with no successful payout, and no case in another status. The console's "Booking exceptions" filter, for loan operations and the supervisor, SHALL word each row as its case page does: "Booking failed" with the latest cause; "Booked, not yet disbursed" when the latest payout attempt failed; "Booked, payout not started" when there is no payout attempt.

#### Scenario: Marco's booking exceptions
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable` with "timeout"
- **AND** Joel Reyes's case is BOOKING_FAILED with the cause `rejected` (`ALREADY_BOOKED`)
- **AND** another case is BOOKING_PENDING_CHECK and another is DISBURSED
- **WHEN** Marco Bautista requests `GET /api/v1/applications?view=booking-exceptions`
- **THEN** the response is 200 listing exactly Maria Santos's and Joel Reyes's cases, each with the status BOOKING_FAILED and its cause

#### Scenario: The supervisor sees the same list
- **GIVEN** the same cases
- **WHEN** Ella Reyes requests the booking exceptions list
- **THEN** she gets the same two cases

#### Scenario: An approver sees none
- **GIVEN** the same cases
- **WHEN** Rina Aquino requests `GET /api/v1/applications?view=booking-exceptions`
- **THEN** the response is 200 with an empty list

#### Scenario: A loan officer sees the same rows through the API
- **GIVEN** the same cases
- **WHEN** Paolo Tan, a loan officer, whose case view covers every status, requests `GET /api/v1/applications?view=booking-exceptions`
- **THEN** the response is 200 with the same rows Marco Bautista gets
- **AND** the console shows the "Booking exceptions" tab only to loan operations and the supervisor

#### Scenario: Booking exceptions filter in the console
- **GIVEN** the same cases
- **WHEN** Marco Bautista chooses "Booking exceptions" on the case list
- **THEN** the two cases are shown, Maria Santos's as "Booking failed" with the cause "timeout" and Joel Reyes's as "Booking failed" with the cause "rejected (ALREADY_BOOKED)", each linking to its case page, readable at 360 px and 1280 px wide
- **AND** neither row reads "Booked, not yet disbursed" or "Booked, payout not started", which are only for BOOKED cases

#### Scenario: Booked cases in the exceptions tab
- **GIVEN** Maria Santos's case is BOOKED and its payout attempt failed with the cause `unavailable` with "outage"
- **AND** Joel Reyes's case is BOOKED with no payout attempt, made by a test-only fixture that stops the request after the booking is committed
- **AND** another case is BOOKING_FAILED with the cause `unavailable` with "timeout"
- **WHEN** Marco Bautista chooses "Booking exceptions" on the case list
- **THEN** it shows Maria Santos's case as "Booked, not yet disbursed", Joel Reyes's case as "Booked, payout not started", and the other case as "Booking failed" with the cause "timeout", each linking to its case page
- **AND** each case page uses the same wording as its row

### Requirement: The booking exceptions list pages the same way
`GET /api/v1/applications?view=booking-exceptions` SHALL accept `limit` and `cursor` and answer as the case list does, with the same checks. Because a booked case whose payout succeeded is not an exception, a page MAY hold fewer than `limit` exceptions while older ones follow: the `Link` header with `rel="next"` SHALL be sent whenever older cases may still hold exceptions. The Booking exceptions tab SHALL show 20 per page with "Show older cases" and "Back to newest".

#### Scenario: Exceptions in pages
- **GIVEN** 30 booking failures visible to Marco Bautista
- **WHEN** he requests the exceptions with `limit` 20 and then follows the `Link` target
- **THEN** the first page holds 20 exceptions and has a `Link`, and the second holds 10 and has none

#### Scenario: A short page that still has a next page
- **GIVEN** older booked cases whose payouts succeeded sit between failed bookings
- **WHEN** the exceptions are requested with `limit` 2
- **THEN** the page holds only exceptions, possibly fewer than 2 when the scan stops, and a `Link` is sent while older cases remain to be scanned
- **AND** following the `Link` targets until none is sent returns every exception once

#### Scenario: An empty page that still has a next page
- **GIVEN** Ella Reyes opens the Booking exceptions tab and a page holds no exception but older cases remain to be scanned
- **WHEN** the page is shown
- **THEN** it says there are no booking exceptions on this page yet and offers "Show older cases"

#### Scenario: Approver and administrator
- **WHEN** Rina Aquino requests the exceptions with `limit` 20
- **THEN** the list is empty with no `Link`
- **AND** Leo Santiago still gets 403 `ROLE_NOT_ALLOWED`

#### Scenario: The Booking exceptions tab pages
- **GIVEN** 25 booking exceptions visible to Ella Reyes
- **WHEN** she opens the Booking exceptions tab and chooses "Show older cases"
- **THEN** the older exceptions are shown with "Back to newest", and the tab stays the Booking exceptions tab
