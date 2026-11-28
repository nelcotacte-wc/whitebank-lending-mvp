# loan-disbursement Specification

## Purpose
Pays out a booked loan's net proceeds to the borrower's synthetic account through the simulated disbursement service, under the loan operations supervisor's check, and shows on the case page that the decision, offer, loan account, schedule and payout agree. A failed or unstarted payout leaves the case booked, and loan operations retries it with the same key.

## Requirements

### Requirement: The supervisor's check pays out the net proceeds once the loan is booked
Once BOOKED commits in the supervisor's check or a booking retry, the system SHALL, in the same request, disburse the net proceeds with the booking's disbursement key and stored synthetic destination. If the payout succeeds and agrees, it SHALL store the outcome, move the case BOOKED → DISBURSED with the requesting staff user as history actor and a reason naming the net amount, fee and reference but no person, and answer 200 with `{ applicationId, status, version, outcome }`, status DISBURSED.

#### Scenario: F1, Maria Santos is booked and disbursed by Ella Reyes's check
- **GIVEN** Marco Bautista submitted the booking for Maria Santos's OFFER_ACCEPTED case with destination "100200300401"
- **AND** core banking and disbursement (simulated) are both in mode `normal`
- **WHEN** Ella Reyes checks the booking and confirms
- **THEN** the response is 200 with status DISBURSED
- **AND** a following read of the case shows a `disbursement` with a reference of the form "SIM-DB-" followed by six digits, amount "147000.00", processing fee deducted "3000.00", destination "100200300401", the loan account number "SIM-LA-" followed by six digits, the time, labelled simulated with provider "Simulated disbursement"
- **AND** the newest history entry is "Booked → Disbursed" by Ella Reyes, Loan operations supervisor, with the reason "Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference SIM-DB-xxxxxx (Simulated disbursement)." where SIM-DB-xxxxxx is the payout reference
- **AND** the entry before it is "Booking pending check → Booked" by Ella Reyes, Loan operations supervisor

#### Scenario: F2, Joel Reyes is booked and disbursed
- **GIVEN** Marco Bautista submitted the booking for Joel Reyes's OFFER_ACCEPTED case with destination "100200300402"
- **WHEN** Ella Reyes checks the booking and confirms
- **THEN** the response is 200 with status DISBURSED, and a following read of the case shows a `disbursement` of amount "117600.00", processing fee deducted "2400.00" and destination "100200300402"
- **AND** the newest history entry is "Booked → Disbursed" by Ella Reyes, Loan operations supervisor, with the reason "Disbursed ₱117,600.00 net of the ₱2,400.00 processing fee. Reference SIM-DB-xxxxxx (Simulated disbursement)."

#### Scenario: One payout in the simulated service
- **GIVEN** Maria Santos's case was disbursed by Ella Reyes's check
- **WHEN** the simulated disbursement service's records are read
- **THEN** it holds exactly one disbursement for her loan account, made with the disbursement key stored with her booking, for "147000.00" to "100200300401"

#### Scenario: Payout after a successful booking retry
- **GIVEN** Ella Reyes's check of Maria Santos's booking ended in BOOKING_FAILED because core banking (simulated) was in outage
- **AND** core banking and disbursement (simulated) now answer normally
- **WHEN** Marco Bautista retries the booking (as loan-booking specifies) and confirms
- **THEN** the response is 200 with status DISBURSED
- **AND** the newest history entry is "Booked → Disbursed" by Marco Bautista, Loan operations, with the reason "Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference SIM-DB-xxxxxx (Simulated disbursement)."
- **AND** the entry before it is "Booking failed → Booked" by Marco Bautista, Loan operations

#### Scenario: No payout when the booking fails
- **GIVEN** core banking (simulated) is in mode `outage`
- **WHEN** Ella Reyes checks Maria Santos's booking
- **THEN** the case is BOOKING_FAILED, no payout attempt is recorded for the case, and the simulated disbursement service holds no disbursement for it

### Requirement: Net proceeds are the booked account's principal minus its processing fee
The system SHALL compute the amount it disburses as the booked account's principal minus the booked account's processing fee, both read from the account the simulated core returned, in exact decimal arithmetic. It SHALL use no figure from the request body, the offer or the client for the amount. The API response and the case page SHALL show the net amount and the processing fee deducted.

#### Scenario: F1 net proceeds
- **GIVEN** Maria Santos's booked account has principal "150000.00" and processing fee "3000.00"
- **WHEN** Ella Reyes's check pays it out
- **THEN** the amount sent to the simulated disbursement service is "147000.00"

#### Scenario: F2 net proceeds
- **GIVEN** Joel Reyes's booked account has principal "120000.00" and processing fee "2400.00"
- **WHEN** Ella Reyes's check pays it out
- **THEN** the amount sent to the simulated disbursement service is "117600.00"

#### Scenario: Net amount and fee are shown
- **GIVEN** Maria Santos's case is DISBURSED
- **WHEN** Marco Bautista opens the case page
- **THEN** the disbursement panel shows the net amount "₱147,000.00" and the processing fee deducted "₱3,000.00"

#### Scenario: Amounts are decimal strings
- **GIVEN** Joel Reyes's case is DISBURSED
- **WHEN** `GET /api/v1/applications/:id` is read for it
- **THEN** the disbursement's amount is the string "117600.00" and its processing fee deducted is the string "2400.00", not numbers

### Requirement: The payout is compared with the booked account before the case is disbursed
The system SHALL compare, by value, the payout's amount, account number and destination with the account's principal minus its fee, the booked account and the booking's destination, and move to DISBURSED only when all agree. Otherwise it SHALL keep the case BOOKED, store a payout attempt with the cause `mismatch`, the differing fields and the account number, write no history, offer no retry, and the case page SHALL say to escalate.

#### Scenario: Payout agrees
- **GIVEN** the simulated disbursement service returns, for Maria Santos's payout, amount "147000.00" with her booked account number and destination "100200300401"
- **WHEN** Ella Reyes's check disburses Maria Santos's case
- **THEN** the case is DISBURSED

#### Scenario: Payout amount differs
- **GIVEN** a test double of the disbursement adapter returns, for Maria Santos's payout, amount "147000.01" with her booked account number and destination "100200300401"
- **WHEN** Ella Reyes checks Maria Santos's booking
- **THEN** the response is 200 with status BOOKED
- **AND** a payout attempt is recorded with the cause `mismatch`, the differing field "amount" and the account number
- **AND** the newest history entry is still "Booking pending check → Booked" by Ella Reyes
- **AND** the case page names the differing field "amount" and the account number, says "Retrying will not help. Escalate this case; it can't be resolved in this release.", and shows no retry action

#### Scenario: Payout destination differs
- **GIVEN** a test double of the disbursement adapter returns, for Joel Reyes's payout, amount "117600.00" with his booked account number and destination "100200300499"
- **WHEN** Ella Reyes checks Joel Reyes's booking
- **THEN** the case is BOOKED and the payout attempt is recorded with the cause `mismatch` and the differing field "destination"

#### Scenario: Payout account differs
- **GIVEN** a test double of the disbursement adapter returns, for Maria Santos's payout, amount "147000.00", destination "100200300401" and an account number that is not her booked account's
- **WHEN** Ella Reyes checks Maria Santos's booking
- **THEN** the case is BOOKED and the payout attempt is recorded with the cause `mismatch` and the differing field "account number"

#### Scenario: A payout mismatch cannot be retried
- **GIVEN** Maria Santos's case is BOOKED at version 6 and its latest payout attempt has the cause `mismatch`
- **WHEN** Marco Bautista sends `POST /api/v1/applications/:id/disbursement/retry` for it, sending the current version 6
- **THEN** the response is 409 with code `RETRY_NOT_AVAILABLE`, the title "This can't be retried" and a detail that names the cause `mismatch` and says "Retrying will not help. Escalate this case."
- **AND** nothing is sent to the simulated disbursement service, no attempt is recorded and the case is still BOOKED

### Requirement: A payout that fails leaves the case booked
When the payout is unavailable (outage or timeout) during a check or booking retry, the request SHALL answer 200 with status BOOKED. It SHALL store a payout attempt with the cause and write no history, and the page SHALL read "Booked, not yet disbursed". If another request disbursed the case meanwhile, it SHALL store no attempt and answer 200 with status BOOKED and `payout: "completed by another request"`, kept on its own result.

#### Scenario: Disbursement in outage during the check
- **GIVEN** core banking (simulated) is in mode `normal` and disbursement (simulated) is in mode `outage`
- **WHEN** Ella Reyes checks Maria Santos's booking
- **THEN** the response is 200 with status BOOKED and an outcome holding her loan account number
- **AND** one payout attempt is recorded with the cause `unavailable` (outage)
- **AND** the newest history entry is "Booking pending check → Booked" by Ella Reyes, and no entry records the failed payout
- **AND** the simulated disbursement service holds no disbursement for her account

#### Scenario: Disbursement times out during the check
- **GIVEN** disbursement (simulated) is in mode `timeout` and the service timeout is 2 seconds
- **WHEN** Ella Reyes checks Joel Reyes's booking
- **THEN** the response arrives after about 2 seconds with 200 and status BOOKED
- **AND** one payout attempt is recorded with the cause `unavailable` (timeout)

#### Scenario: Failed payout on the case page
- **GIVEN** Maria Santos's case is BOOKED and its latest payout attempt failed with the cause `unavailable` (outage)
- **WHEN** Marco Bautista opens the case page
- **THEN** it reads "Booked, not yet disbursed. Disbursement (simulated) is unavailable (outage). Retry the disbursement; the same key cannot pay twice."
- **AND** the payout attempt is listed with its time and cause
- **AND** a "Retry disbursement" action is shown

#### Scenario: Payout fails after a booking retry
- **GIVEN** Maria Santos's case is BOOKING_FAILED with the cause `unavailable`
- **AND** core banking (simulated) now answers normally but disbursement (simulated) is in mode `outage`
- **WHEN** Marco Bautista retries the booking
- **THEN** the response is 200 with status BOOKED, and a payout attempt is recorded with the cause `unavailable` (outage)

### Requirement: Booked cases without a payout are booking exceptions, worded the same everywhere
`GET /api/v1/applications?view=booking-exceptions` SHALL list, besides BOOKING_FAILED cases (loan-booking), every BOOKED case with no successful payout. A BOOKED case whose latest payout attempt failed, for any cause, SHALL read "Booked, not yet disbursed", and a BOOKED case with no payout attempt SHALL read "Booked, payout not started", with the same wording on the case page and in the booking exceptions list. A case SHALL leave the list once it is DISBURSED.

#### Scenario: Failed payout in the booking exceptions view
- **GIVEN** Maria Santos's case is BOOKED and its latest payout attempt failed with the cause `unavailable`
- **WHEN** Marco Bautista, or Ella Reyes, lists `GET /api/v1/applications?view=booking-exceptions`
- **THEN** Maria Santos's case is in the list
- **AND** the booking exceptions list in the staff console shows her case as "Booked, not yet disbursed" with the cause, the same wording as her case page

#### Scenario: Disbursed case leaves the exceptions view
- **GIVEN** Maria Santos's case was in the booking exceptions view after a failed payout
- **WHEN** a payout retry disburses it
- **THEN** `GET /api/v1/applications?view=booking-exceptions` no longer lists it

### Requirement: Loan operations retries a failed payout with the same key
Loan operations, the maker included, SHALL be able to retry the payout of a BOOKED case whose latest payout attempt failed as `unavailable`, or that has none, via `POST /api/v1/applications/:id/disbursement/retry` with `{ version }`, reusing the same key, destination and amount. On success the system SHALL move the case to DISBURSED with the retrier as history actor and a reason naming the net amount, fee and reference but no person, and answer 200.

#### Scenario: Marco retries the payout
- **GIVEN** Maria Santos's case is BOOKED after a payout outage during Ella Reyes's check
- **AND** disbursement (simulated) now answers normally
- **WHEN** Marco Bautista retries the disbursement from the version his page showed and confirms
- **THEN** the response is 200 with status DISBURSED, and a following read of the case shows a disbursement of "147000.00" to "100200300401"
- **AND** the newest history entry is "Booked → Disbursed" by Marco Bautista, Loan operations, with the reason "Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference SIM-DB-xxxxxx (Simulated disbursement)." where SIM-DB-xxxxxx is the payout reference
- **AND** the simulated disbursement service holds exactly one disbursement for her account

#### Scenario: Payout that was made but not confirmed
- **GIVEN** a test double of the disbursement adapter lets the simulated disbursement service store Maria Santos's payout and then fails the call as unavailable (timeout)
- **AND** her case is BOOKED with that failed payout attempt
- **WHEN** Marco Bautista retries the disbursement
- **THEN** the response is 200 with status DISBURSED, and a following read of the case shows the reference of the payout already stored
- **AND** the simulated disbursement service holds exactly one disbursement for her account

#### Scenario: Booked case whose payout never started
- **GIVEN** a test fixture stopped Ella Reyes's check of Maria Santos's booking after the booking committed, so her case is BOOKED with no payout attempt
- **AND** disbursement (simulated) answers normally
- **WHEN** Marco Bautista opens the case page and the booking exceptions view, then retries the disbursement and confirms
- **THEN** before the retry, the case page reads "Booked, payout not started. Retry the disbursement; the same key cannot pay twice." with a "Retry disbursement" action, `GET /api/v1/applications?view=booking-exceptions` lists her case, and the booking exceptions list in the staff console shows it as "Booked, payout not started"
- **AND** the retry answers 200 with status DISBURSED, and the newest history entry is "Booked → Disbursed" by Marco Bautista, Loan operations, with the reason "Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference SIM-DB-xxxxxx (Simulated disbursement)."
- **AND** the simulated disbursement service holds exactly one disbursement for her account

### Requirement: A payout retry that fails records its attempt and keeps the case booked
When a payout retry fails, the system SHALL record its attempt with the cause, keep the case BOOKED, write no history and answer 200 with status BOOKED. After a retry that ends `rejected` or `mismatch`, a further retry SHALL get 409 `RETRY_NOT_AVAILABLE` and the case SHALL stay in the booking exceptions list. A failed retry SHALL record its attempt only if the case is still at the version the retry started from; otherwise it SHALL answer 409 `CONCURRENT_UPDATE` and record nothing.

#### Scenario: Retry while the service is still unavailable
- **GIVEN** Maria Santos's case is BOOKED after a payout outage
- **AND** disbursement (simulated) is still in mode `outage`
- **WHEN** Marco Bautista retries the disbursement
- **THEN** the response is 200 with status BOOKED
- **AND** a second payout attempt is recorded with the cause `unavailable` (outage), and both attempts are listed on the case page
- **AND** no history entry is added and the case is still in the booking exceptions view

#### Scenario: Retry that times out
- **GIVEN** Joel Reyes's case is BOOKED after a payout outage
- **AND** disbursement (simulated) is in mode `timeout` and the service timeout is 2 seconds
- **WHEN** Marco Bautista retries the disbursement
- **THEN** the response arrives after about 2 seconds with 200 and status BOOKED, and a payout attempt is recorded with the cause `unavailable` (timeout)

#### Scenario: Payout retry ends rejected
- **GIVEN** Maria Santos's case is BOOKED at version 6 after a payout outage during Ella Reyes's check
- **AND** a test double of the disbursement adapter refuses the retry's payout with `ALREADY_DISBURSED`
- **WHEN** Marco Bautista retries the disbursement, sending the current version 6
- **THEN** the response is 200 with status BOOKED
- **AND** a second payout attempt is recorded whose cause is `rejected` with the code `ALREADY_DISBURSED`, and no history entry is added
- **AND** a further disbursement retry by him with a new key, sending the current version 6, answers 409 with code `RETRY_NOT_AVAILABLE` and sends nothing to the simulated disbursement service
- **AND** `GET /api/v1/applications?view=booking-exceptions` still lists her case, shown as "Booked, not yet disbursed"

#### Scenario: Payout retry ends mismatch
- **GIVEN** Maria Santos's case is BOOKED at version 6 after a payout outage during Ella Reyes's check
- **AND** a test double of the disbursement adapter returns, for the retry's payout, amount "147000.01" with her booked account number and destination "100200300401"
- **WHEN** Marco Bautista retries the disbursement, sending the current version 6
- **THEN** the response is 200 with status BOOKED
- **AND** a second payout attempt is recorded with the cause `mismatch`, the differing field "amount" and the account number, and no history entry is added
- **AND** a further disbursement retry by him with a new key, sending the current version 6, answers 409 with code `RETRY_NOT_AVAILABLE` and sends nothing to the simulated disbursement service
- **AND** `GET /api/v1/applications?view=booking-exceptions` still lists her case, shown as "Booked, not yet disbursed"

#### Scenario: Failed payout retry after the case was disbursed meanwhile
- **GIVEN** Ella Reyes's check of Maria Santos's booking has committed BOOKED at version 6 and its payout is in flight
- **AND** Marco Bautista sends a disbursement retry for her case, sending version 6, and a test double of the disbursement adapter holds his retry's payout call
- **AND** both requests pass their checks before either commits
- **WHEN** the check's payout disburses the case, moving it to DISBURSED at version 7, and Marco Bautista's held call is then released and fails as unavailable (outage)
- **THEN** Marco Bautista's retry answers 409 with code `CONCURRENT_UPDATE`
- **AND** no payout attempt is recorded for his request, and the only payout attempt on the case is the check's
- **AND** the case is DISBURSED at version 7 with one "Booked → Disbursed" history entry, by Ella Reyes, Loan operations supervisor, and the simulated disbursement service holds exactly one disbursement for her account

### Requirement: Only loan operations retries a payout, and only when the cause allows it
The system SHALL check a payout retry in this order and refuse it: from any role but loan operations with 403 `ROLE_NOT_ALLOWED`; from a stale version with 409 `CONCURRENT_UPDATE`; on a case not BOOKED with 409 `INVALID_STATUS_TRANSITION`; on a case whose latest payout attempt is `rejected` or `mismatch` with 409 `RETRY_NOT_AVAILABLE`. A refused retry SHALL send nothing to the simulated disbursement service, record no attempt and write no history.

#### Scenario: Supervisor tries to retry the payout
- **GIVEN** Maria Santos's case is BOOKED after a payout outage
- **WHEN** Ella Reyes sends a disbursement retry for it
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED` and nothing is recorded

#### Scenario: Loan officer tries to retry the payout
- **GIVEN** Maria Santos's case is BOOKED after a payout outage
- **WHEN** Paolo Tan sends a disbursement retry for it
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED` and nothing is recorded

#### Scenario: Retry on a case that is not booked
- **GIVEN** Joel Reyes's case is OFFER_ACCEPTED at version 6
- **WHEN** Marco Bautista sends a disbursement retry for it, sending the current version 6
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION` and nothing is recorded

#### Scenario: Retry from a stale page
- **GIVEN** Marco Bautista's page showed Maria Santos's case at version 5, BOOKING_PENDING_CHECK, and Ella Reyes's check has since booked it, so it is BOOKED at version 6 after a payout outage
- **WHEN** he sends a disbursement retry sending the old version 5
- **THEN** the response is 409 with code `CONCURRENT_UPDATE`, nothing is sent to the simulated disbursement service and no attempt is recorded

### Requirement: Retrying a payout is idempotent
Every payout retry SHALL carry a UUID `Idempotency-Key` header, or get 422. The key SHALL be bound to its action (payout retry), case, body and user. A repeat with the same key, body and user SHALL answer 200 with the original `{ applicationId, status, version, outcome }` and `Idempotent-Replayed: true`, change nothing and call no service. The key reused for another action, case or body, or by another user, SHALL get 409 `IDEMPOTENCY_KEY_REUSED` and change nothing.

#### Scenario: Retry sent twice
- **GIVEN** Marco Bautista's disbursement retry with key K disbursed Maria Santos's case
- **WHEN** the same request with key K is sent again by him
- **THEN** the response is 200 with the same `{ applicationId, status, version, outcome }` as the first response (status DISBURSED, the outcome holding the payout reference) and the header `Idempotent-Replayed: true`
- **AND** nothing changes: the simulated disbursement service received no new request and holds one disbursement for her account, no attempt is recorded, and the case has one "Booked → Disbursed" history entry

#### Scenario: Same retry key from another loan operations user
- **GIVEN** Marco Bautista retried Maria Santos's payout with key K
- **AND** a second loan operations user, Nina Cruz, is created as a test fixture through the owner login
- **WHEN** Nina Cruz sends the same disbursement retry for Maria Santos's case with key K and the same body
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`
- **AND** nothing changes: nothing is sent to the simulated disbursement service, no attempt is recorded and the history has no new entry

#### Scenario: Missing idempotency key on a retry
- **WHEN** a disbursement retry is sent without an `Idempotency-Key` header, or with a value that is not a UUID
- **THEN** the response is 422 with a field error for "Idempotency-Key", nothing is sent to the simulated disbursement service and no attempt is recorded

#### Scenario: Same key used on another case
- **GIVEN** Marco Bautista retried Maria Santos's payout with key K
- **WHEN** he sends a disbursement retry for Joel Reyes's BOOKED case with key K
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED` and Joel Reyes's case is unchanged

#### Scenario: Booking-retry key reused for a payout retry
- **GIVEN** Maria Santos's case was BOOKING_FAILED at version 6 with the cause `unavailable`, and Marco Bautista's booking retry with key R and body `{ version: 6 }` booked it, and the payout that followed in that request failed as unavailable (outage), so the case is BOOKED at version 7
- **WHEN** he sends `POST /api/v1/applications/:id/disbursement/retry` for her case with key R and the same body `{ version: 6 }`
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`, because key R belongs to a booking retry, and it is not a replay of that booking retry
- **AND** nothing changes: nothing is sent to the simulated disbursement service, no attempt is recorded, and the case is still BOOKED at version 7 with no new history entry

### Requirement: Two payout retries from one version have one winner
Of two payout retries of one case from the same version, exactly one SHALL apply, the other SHALL get 409 `CONCURRENT_UPDATE` and change nothing, and the simulated disbursement service SHALL hold one disbursement.

#### Scenario: Two retries at the same time
- **GIVEN** Maria Santos's case is BOOKED at version 6 after a payout outage, and disbursement (simulated) now answers normally
- **WHEN** two disbursement retries by Marco Bautista, both sending version 6 and with different keys, arrive at the same time, and both requests pass their checks before either commits
- **THEN** exactly one answers 200 with status DISBURSED and the other answers 409 with code `CONCURRENT_UPDATE`
- **AND** the case has one "Booked → Disbursed" history entry and the simulated disbursement service holds one disbursement for her account

### Requirement: A payout retry racing the check's own payout disburses once
When a payout retry races the payout inside a check or booking retry, both SHALL send the booking's disbursement key, so the service holds one disbursement, and the version SHALL pick the winner. A losing payout retry SHALL get 409 `CONCURRENT_UPDATE` and record nothing. A losing check or booking retry SHALL record no payout attempt, keep `payout: "completed by another request"` on its own result and answer 200 with it, also on replay.

#### Scenario: The payout retry wins the race with the check
- **GIVEN** Ella Reyes's check of Maria Santos's booking has committed BOOKED at version 6, and a test double of the disbursement adapter holds the check's payout call
- **AND** Marco Bautista's page shows her case BOOKED at version 6 with no payout attempt
- **WHEN** Marco Bautista retries the disbursement, sending version 6, and confirms, and his retry completes before the check's payout call is released
- **THEN** Marco Bautista's retry answers 200 with status DISBURSED
- **AND** Ella Reyes's check answers 200 with status BOOKED, version 6 (the version its booking left the case in), an outcome holding the book attempt with the loan account "SIM-LA-" followed by six digits, and `payout: "completed by another request"`
- **AND** no payout attempt is recorded for the check; its outcome, `payout: "completed by another request"`, is kept with the check's own result
- **AND** the case has exactly one payout attempt, Marco Bautista's retry's, and the simulated disbursement service holds exactly one disbursement for her account, made with the booking's disbursement key
- **AND** the case is DISBURSED at version 7 with one "Booked → Disbursed" history entry, by Marco Bautista, Loan operations, and `GET /api/v1/applications?view=booking-exceptions` does not list it

#### Scenario: Replaying a check whose payout lost the race
- **GIVEN** Ella Reyes's check of Maria Santos's booking, sent with key C and body `{ version: 5 }`, lost its payout race to Marco Bautista's payout retry, as in the scenario above
- **WHEN** Ella Reyes sends the same check request again with key C and the same body
- **THEN** the response is 200 with exactly the original response: status BOOKED, version 6 (the version its booking left the case in), the book attempt, and `payout: "completed by another request"`, with the header `Idempotent-Replayed: true`
- **AND** nothing changes and no service is called: the core and the simulated disbursement service receive no request, and the case is still DISBURSED at version 7 with one "Booked → Disbursed" history entry
- **AND** the case still has exactly one payout attempt, Marco Bautista's retry's, and `GET /api/v1/applications?view=booking-exceptions` does not list it

#### Scenario: The check's payout wins the race with a payout retry
- **GIVEN** Ella Reyes's check of Maria Santos's booking has committed BOOKED at version 6 and its payout is in flight
- **AND** Marco Bautista sends a disbursement retry for her case, sending version 6, and a test double of the disbursement adapter holds his retry's payout call until the check has finished
- **AND** both requests pass their checks before either commits
- **WHEN** the check completes and Marco Bautista's retry is then released
- **THEN** Ella Reyes's check answers 200 with status DISBURSED at version 7
- **AND** Marco Bautista's retry answers 409 with code `CONCURRENT_UPDATE` and records no attempt
- **AND** the simulated disbursement service holds exactly one disbursement for her account, made with the booking's disbursement key
- **AND** the case is DISBURSED with one "Booked → Disbursed" history entry, by Ella Reyes, Loan operations supervisor

#### Scenario: A booking retry's payout loses the race
- **GIVEN** Maria Santos's case was BOOKING_FAILED at version 6 with the cause `unavailable`, and Marco Bautista's booking retry with key R has booked it at version 7, and a test double holds that request's payout call
- **WHEN** Nina Cruz, a second loan operations user, retries the payout sending version 7, and both payout calls pass their checks before either commits, and Nina Cruz's request commits first
- **THEN** the case is DISBURSED at version 8 with one "Booked → Disbursed" history entry, by Nina Cruz, Loan operations, and the simulated disbursement service holds exactly one disbursement
- **AND** Marco Bautista's booking retry answers 200 with status BOOKED, version 7, the book attempt and `payout: "completed by another request"`, and records no payout attempt
- **AND** the same booking retry sent again with key R returns exactly that response with `Idempotent-Replayed: true`, and nothing changes

#### Scenario: The check's own payout fails after the case was disbursed meanwhile
- **GIVEN** Ella Reyes's check of Maria Santos's booking has committed BOOKED at version 6, and a test double holds the check's payout call
- **WHEN** Marco Bautista's payout retry, sending version 6, disburses the case at version 7, and the check's held call is then released and fails as unavailable (timeout)
- **THEN** the check answers 200 with status BOOKED, version 6, the book attempt and `payout: "completed by another request"`
- **AND** no payout attempt is recorded for the check, the case is DISBURSED at version 7 with one payout attempt (Marco Bautista's), and `GET /api/v1/applications?view=booking-exceptions` does not list it

### Requirement: A disbursed case cannot be disbursed again
DISBURSED SHALL be a final status in this release. Every move out of DISBURSED sent with the case's current version, including a payout retry, a booking retry, a booking check or a booking submission, SHALL be refused with 409 `INVALID_STATUS_TRANSITION` before any service call, and SHALL send nothing to the simulated core or disbursement service, record no attempt, store nothing and write no history.

#### Scenario: Payout retry on a disbursed case
- **GIVEN** Maria Santos's case is DISBURSED at version 7
- **WHEN** Marco Bautista sends a disbursement retry with a new key, sending the current version 7
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION`, refused before any service call: nothing is sent to the simulated disbursement service and no attempt is recorded
- **AND** the simulated disbursement service still holds one disbursement for her account and the history has no new entry

#### Scenario: Other moves out of DISBURSED
- **GIVEN** Joel Reyes's case is DISBURSED at version 9
- **WHEN** Marco Bautista submits a booking or retries the booking, or Ella Reyes checks the booking, each with a new key and sending the current version 9
- **THEN** each is refused with 409 and code `INVALID_STATUS_TRANSITION`, and the case is still DISBURSED with its one payout

### Requirement: Payout attempts and outcomes cannot be changed, and a booking is paid at most once
Payout attempts and stored payout outcomes SHALL be append-only. The database SHALL refuse any update or delete of one, and SHALL hold at most one successful payout per booking. The database login the API uses SHALL have no privilege to update, delete or truncate them.

#### Scenario: Editing a payout attempt is refused
- **GIVEN** a stored payout attempt with the cause `unavailable`
- **WHEN** an update of its cause, or a delete, is attempted directly in the database
- **THEN** the database refuses it and the attempt is unchanged

#### Scenario: Editing a payout outcome is refused
- **GIVEN** Maria Santos's stored payout outcome with amount "147000.00"
- **WHEN** an update of its amount or reference, or a delete, is attempted directly in the database
- **THEN** the database refuses it and the outcome is unchanged

#### Scenario: The API's database login cannot change payouts
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate payout attempts or payout outcomes
- **THEN** each attempt is refused with a permission error

#### Scenario: Database refuses a payout attempt before the booking succeeded
- **GIVEN** Maria Santos's booking whose only book attempt failed with the cause `unavailable`
- **WHEN** a payout attempt for that booking is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Database refuses a second successful payout for a booking
- **GIVEN** Maria Santos's booking has a successful payout
- **WHEN** a second successful payout for the same booking is inserted directly in the database
- **THEN** the database refuses it and the booking still has one successful payout

### Requirement: The case page shows the loan account and schedule read from the simulated core
For a BOOKED or DISBURSED case, `GET /api/v1/applications/:id` and the case page SHALL show the loan account read from the simulated core with a deadline: account number, value and maturity dates, and every schedule line's due date, instalment, principal part and interest part, labelled "Simulated". If the core is unavailable, the response SHALL still be 200 with the rest of the case, and the page SHALL name the cause and the booked account number.

#### Scenario: F1 loan account and schedule
- **GIVEN** Maria Santos's case is DISBURSED
- **WHEN** Marco Bautista opens the case page
- **THEN** the loan account panel shows the account number "SIM-LA-" followed by six digits, the value date, the maturity date and 24 schedule lines, each with its due date, instalment "₱8,050.00", principal part "₱6,250.00" and interest part "₱1,800.00"
- **AND** the panel carries a "Simulated" label naming "Simulated core banking"

#### Scenario: F2 schedule with its last line
- **GIVEN** Joel Reyes's loan was booked with value date 2026-12-15
- **WHEN** Ella Reyes opens his case page
- **THEN** the schedule has 36 lines; lines 1 to 35 show instalment "₱5,253.33", principal part "₱3,333.33" and interest part "₱1,920.00"
- **AND** line 36 is due 15 Dec 2029 with instalment "₱5,253.45", principal part "₱3,333.45" and interest part "₱1,920.00"
- **AND** the value date is 15 Dec 2026 and the maturity date is 15 Dec 2029

#### Scenario: Loan account on a booked case whose payout failed
- **GIVEN** Maria Santos's case is BOOKED after a payout outage
- **WHEN** Marco Bautista opens the case page
- **THEN** the loan account panel shows her account and its 24 schedule lines

#### Scenario: Core unavailable when the page loads
- **GIVEN** Maria Santos's case is DISBURSED with account SIM-LA-xxxxxx
- **AND** core banking (simulated) is in mode `outage`
- **WHEN** Marco Bautista opens the case page
- **THEN** `GET /api/v1/applications/:id` answers 200 with the case, its booking and its disbursement, and no account figures
- **AND** the page shows the case with "Loan account details are unavailable right now: core banking (simulated) is unavailable (outage). The account SIM-LA-xxxxxx is booked."

#### Scenario: Core times out when the page loads
- **GIVEN** Joel Reyes's case is DISBURSED, core banking (simulated) is in mode `timeout` and the service timeout is 2 seconds
- **WHEN** Ella Reyes opens his case page
- **THEN** the page loads after about 2 seconds with "Loan account details are unavailable right now: core banking (simulated) is unavailable (timeout). The account SIM-LA-xxxxxx is booked." and the rest of the case

### Requirement: A booked account the core holds no record of is shown as unavailable
When the simulated core holds no record of a case's stored loan account number, `GET /api/v1/applications/:id` SHALL still answer 200 with the rest of the case, its loan account SHALL be unavailable with the cause `not_found`, and the page SHALL say so with the account number. The offer-against-account comparison SHALL read "Not compared".

#### Scenario: Core holds no record of the booked account
- **GIVEN** Maria Santos's case is DISBURSED with loan account SIM-LA-xxxxxx, and a test double of core banking (simulated) holds no record of that account
- **WHEN** Marco Bautista opens her case page
- **THEN** the response is 200 with the booking and disbursement, the loan account is unavailable with the cause `not_found` and the account number
- **AND** the page shows "Loan account details are unavailable: core banking (simulated) holds no record of account SIM-LA-xxxxxx, which this case records as booked."

### Requirement: The case page shows the disbursement
For a DISBURSED case, `GET /api/v1/applications/:id` and the case page SHALL show the disbursement: its reference, the net amount, the processing fee deducted, the destination labelled "Synthetic", and the time it was made, labelled "Simulated" with the provider "Simulated disbursement". For a BOOKED case, the page SHALL show every payout attempt with its time and cause, or say the payout has not started when there is none.

#### Scenario: F1 disbursement panel
- **GIVEN** Maria Santos's case is DISBURSED
- **WHEN** Marco Bautista opens the case page
- **THEN** the disbursement panel shows the reference "SIM-DB-" followed by six digits, the net amount "₱147,000.00", the processing fee deducted "₱3,000.00", the destination "100200300401" labelled "Synthetic", and the time
- **AND** the panel carries a "Simulated" label naming "Simulated disbursement"

#### Scenario: F2 disbursement panel
- **GIVEN** Joel Reyes's case is DISBURSED
- **WHEN** Ella Reyes opens the case page
- **THEN** the disbursement panel shows the net amount "₱117,600.00", the processing fee deducted "₱2,400.00" and the destination "100200300402" labelled "Synthetic"

#### Scenario: Status reads clearly
- **WHEN** a DISBURSED case and a BOOKED case whose payout failed are opened
- **THEN** the first reads "Disbursed" and the second reads "Booked" with "Booked, not yet disbursed"

### Requirement: The case page shows whether the records agree
For a BOOKED or DISBURSED case, `recordsAgree` and the case page SHALL show three field-by-field comparisons, each reading "Agrees" or "Differs: " and the differing fields: decision or approved terms against the offer (amount, tenor); offer against loan account (ADR-003 R7's money figures and every line's parts, never dates); payout against account (amount as principal minus fee, account number, destination).

#### Scenario: F1 records agree
- **GIVEN** Maria Santos's case is DISBURSED
- **WHEN** Marco Bautista opens the case page
- **THEN** the "Records agree" panel shows "Agrees" for decision and offer, offer and loan account, and payout and loan account

#### Scenario: F2 records agree, every schedule line included
- **GIVEN** Joel Reyes's case, APPROVED as a counter-offer of "120000.00" over 36 months, is DISBURSED
- **WHEN** `GET /api/v1/applications/:id` is read for it
- **THEN** `recordsAgree` shows each of the three comparisons as agreeing, and the offer and loan account comparison covers all 36 lines

#### Scenario: Payout that differs is shown
- **GIVEN** Maria Santos's case is BOOKED after a payout whose amount was "147000.01" (from a test double of the disbursement adapter)
- **WHEN** Marco Bautista opens the case page
- **THEN** the payout and loan account comparison reads "Differs: amount", and the other two read "Agrees"

#### Scenario: Dates are not compared
- **GIVEN** Joel Reyes's offer was quoted on 14 Dec 2026 and his loan was booked with value date 2026-12-15
- **WHEN** his case page is opened
- **THEN** the offer and loan account comparison reads "Agrees"

### Requirement: A comparison that cannot be made reads "Not compared"
A records-agree comparison that cannot be made SHALL read "Not compared" with the reason and what to do, never "Agrees": offer against account while the core cannot be read, and payout against account until a payout has been made.

#### Scenario: Records not compared while the core cannot be read
- **GIVEN** Maria Santos's case is DISBURSED and core banking (simulated) is in mode `outage`
- **WHEN** Marco Bautista opens it
- **THEN** the offer-against-account row reads "Not compared: the loan account could not be read from core banking (simulated). Reload the page to try again." and the other two rows still read "Agrees"

#### Scenario: Payout not compared before a payout
- **GIVEN** Maria Santos's case is BOOKED and its payout failed as unavailable (outage)
- **WHEN** Marco Bautista opens it
- **THEN** the payout-against-account row reads "Not compared: no payout has been made yet."

### Requirement: The case page retries a payout only after a confirmation, at phone and desktop width
The case page SHALL show loan operations "Retry disbursement" only on a BOOKED case whose latest payout attempt failed as `unavailable` or that has none, and SHALL confirm the net amount, the synthetic destination and that the same key is reused before sending anything. The action SHALL be disabled while its request is pending. A payout mismatch or refusal SHALL show no action. Errors SHALL say what happened and what to do. The panels SHALL work at 360 px and 1280 px wide.

#### Scenario: Retry confirmation
- **GIVEN** Maria Santos's case is BOOKED after a payout outage
- **WHEN** Marco Bautista presses "Retry disbursement"
- **THEN** a confirmation shows "₱147,000.00", synthetic account "100200300401", "Simulated disbursement" and a statement that the same key is reused and cannot pay twice
- **AND** nothing is sent until he confirms, and cancelling leaves the case BOOKED with no new attempt

#### Scenario: Double-click on the payout retry sends one request
- **GIVEN** Maria Santos's case is BOOKED after a payout outage, disbursement (simulated) now answers normally, and Marco Bautista has the retry confirmation open
- **WHEN** he double-clicks the confirm button
- **THEN** the button is disabled while the request is pending and exactly one disbursement retry request is sent
- **AND** the case is DISBURSED with one "Booked → Disbursed" history entry, and the simulated disbursement service holds exactly one disbursement for her account

#### Scenario: No retry action for other roles or causes
- **GIVEN** Maria Santos's case is BOOKED after a payout outage, and Joel Reyes's case is BOOKED after a payout mismatch
- **WHEN** Ella Reyes opens Maria Santos's case, and Marco Bautista opens Joel Reyes's case
- **THEN** neither page shows a "Retry disbursement" action

#### Scenario: Stale page on retry
- **GIVEN** Marco Bautista's page shows Maria Santos's case BOOKED at version 6 after a payout outage
- **AND** another loan operations user's payout retry has since disbursed it, so it is DISBURSED at version 7
- **WHEN** he confirms "Retry disbursement", sending the old version 6
- **THEN** the API answers 409 with code `CONCURRENT_UPDATE`, and the page says the case was changed by someone else and to reload it
- **AND** nothing is sent to the simulated disbursement service and nothing is recorded

#### Scenario: Panels at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Marco Bautista opens Joel Reyes's DISBURSED case
- **THEN** the loan account details, all 36 schedule lines, the disbursement and the "Records agree" result are readable without horizontal scrolling of the page

#### Scenario: Panels at desktop width
- **GIVEN** a 1280 px wide screen
- **WHEN** Marco Bautista opens Maria Santos's BOOKED case after a payout outage
- **THEN** the loan account, the payout attempts, the "Booked, not yet disbursed" message and the "Retry disbursement" action are all visible and usable

### Requirement: A payout the disbursement service refuses leaves the case booked with no retry
When the simulated disbursement service refuses the payout (for example `ALREADY_DISBURSED`), the system SHALL keep the case BOOKED, record the payout attempt with the cause `rejected` and the service's code, write no history entry, and offer no retry. The case page SHALL name the code and say "Retrying will not help. Escalate this case; it can't be resolved in this release.", and the case SHALL appear in the booking exceptions list as "Booked, not yet disbursed".

#### Scenario: The service already holds a payout for the account
- **GIVEN** Maria Santos's booking is checked by Ella Reyes
- **AND** a test double of the simulated disbursement service refuses the payout with `ALREADY_DISBURSED`
- **WHEN** the check completes
- **THEN** the response is 200 with status BOOKED, and a payout attempt is recorded whose cause is `rejected` with the code `ALREADY_DISBURSED`
- **AND** the case page shows the code and "Retrying will not help. Escalate this case; it can't be resolved in this release." with no "Retry disbursement" action

#### Scenario: Retrying a refused payout
- **GIVEN** Maria Santos's case is BOOKED at version 6 with a payout attempt refused with `ALREADY_DISBURSED`
- **WHEN** Marco Bautista retries the payout, sending the current version 6
- **THEN** the response is 409 with code `RETRY_NOT_AVAILABLE` and nothing is sent to the simulated disbursement service
