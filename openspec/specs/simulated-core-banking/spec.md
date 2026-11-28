# simulated-core-banking Specification

## Purpose
Defines the simulated core banking service that owns loan accounts and their repayment schedules: how a loan is quoted, how a loan account is created and read, how repeated or conflicting requests are handled, how its records are protected, and how it can be made to fail on demand.

## Requirements

### Requirement: The core creates a loan account with the schedule it calculates
A create request gives a tenant, an idempotency key (UUID), an external and a borrower reference, a principal, a tenor, a monthly add-on rate and a processing fee rate. The simulated core SHALL calculate the schedule itself (repayment-schedule capability), store the account and every schedule line in one step, and return the account number, the terms, interest, total of payments, processing fee, value and maturity dates, and the full schedule.

#### Scenario: Booking the ADR-001 example
- **GIVEN** the simulated core is in mode `normal`
- **WHEN** a loan account is created for principal 120000.00, 36 months, monthly add-on rate 1.6000% and fee rate 2.0000%
- **THEN** the result has an account number of the form "SIM-LA-" followed by six digits, interest 69120.00, total of payments 189120.00, processing fee 2400.00 and 36 schedule lines matching the repayment-schedule worked example

#### Scenario: Nothing is half-stored
- **GIVEN** storing a schedule line will fail
- **WHEN** a loan account is created
- **THEN** the call fails, and neither the account nor any of its schedule lines is stored

### Requirement: The value date is the booking date in Asia/Manila
The value date of a new loan account SHALL be the current calendar date in Asia/Manila when the account is created, whatever the server's own timezone. The schedule's due dates SHALL count from it.

#### Scenario: Late evening UTC is the next day in Manila
- **GIVEN** the current time is 2026-12-14T17:30:00Z
- **WHEN** a 6-month loan account is created
- **THEN** its value date is 2026-12-15, and its first due date is 2027-01-15

### Requirement: Every core result is labelled as simulated
Every result from the simulated core SHALL carry `simulated: true`, the provider name "Simulated core banking" and a reference: the account number for an account, the quote reference for a quote. The core SHALL never contact a real core banking system, vendor sandbox or free trial.

#### Scenario: Result labels
- **GIVEN** the simulated core is in mode `normal`
- **WHEN** a loan account is created or read
- **THEN** the result carries `simulated: true`, provider "Simulated core banking" and the account number as its reference

#### Scenario: Quote labels
- **GIVEN** the simulated core is in mode `normal`
- **WHEN** a loan is quoted
- **THEN** the result carries `simulated: true`, provider "Simulated core banking" and its quote reference as its reference

#### Scenario: No route to a real provider
- **GIVEN** the simulated core banking code
- **WHEN** the test suite inspects its imports and calls
- **THEN** it uses no HTTP client or network library

### Requirement: A loan account can be read back with its schedule
The simulated core SHALL return a stored account and its full schedule by tenant and account number, with exactly the values given when it was created. An unknown account number, one belonging to another tenant, or one that isn't 1 to 64 visible ASCII characters SHALL return no account.

#### Scenario: Read back equals the creation result
- **GIVEN** a loan account has been created
- **WHEN** it is read by its tenant and account number
- **THEN** the read result equals the creation result, including every schedule line

#### Scenario: Unknown or other tenant's account
- **GIVEN** a loan account held for one tenant
- **WHEN** an account number that doesn't exist, or this account's number under another tenant, is read
- **THEN** no account is returned

#### Scenario: Account number with a control character
- **GIVEN** the simulated core is in mode `normal`
- **WHEN** the account number "SIM-LA-" followed by a NUL character is read
- **THEN** no account is returned, and the call doesn't fail

### Requirement: The core quotes a loan with the same calculation it books with
A quote request gives a principal, a tenor, a monthly add-on rate and a processing fee rate, and needs no tenant, idempotency key or references. The simulated core SHALL calculate the quote with the same schedule calculation it uses to create a loan account (repayment-schedule capability), valued at the current calendar date in Asia/Manila. It SHALL return the terms, interest, total of payments, processing fee, value and maturity dates, the full schedule and a quote reference.

#### Scenario: Quoting the ADR-001 example
- **GIVEN** the simulated core is in mode `normal`
- **WHEN** a loan is quoted for principal 120000.00, 36 months, monthly add-on rate 1.6000% and fee rate 2.0000%
- **THEN** the quote has interest 69120.00, total of payments 189120.00, processing fee 2400.00 and 36 schedule lines matching the repayment-schedule worked example

#### Scenario: The quote equals the booked schedule
- **GIVEN** a quote for principal 120000.00, 36 months, monthly add-on rate 1.6000% and fee rate 2.0000%
- **WHEN** a loan account is created with the same terms on the same day
- **THEN** the account's interest, total of payments, processing fee, value date, maturity date and every schedule line equal the quote's

### Requirement: A quote stores nothing and has a stable reference
A quote SHALL store nothing: no loan account, no schedule line and no processed idempotency key. Its reference SHALL be "SIM-QT-" followed by 16 lowercase hexadecimal characters, and SHALL be the same for the same terms on the same value date.

#### Scenario: A quote stores nothing
- **GIVEN** the simulated core holds no loan account
- **WHEN** a loan is quoted twice with the same terms
- **THEN** both quotes have the same quote reference, and no loan account, schedule line or processed idempotency key is stored

### Requirement: Invalid quote terms are refused
A quote whose terms aren't valid under the repayment-schedule rules SHALL be refused with the code `INVALID_REQUEST`, naming each invalid term, or naming `schedule` when the terms would not give a valid schedule, as for a create request.

#### Scenario: Quote with invalid terms
- **GIVEN** a quote request with principal "120000.001"
- **WHEN** it is sent
- **THEN** it is refused with `INVALID_REQUEST` naming the principal

### Requirement: The same idempotency key returns the same account
A create request whose tenant and idempotency key were already processed with the same request SHALL return the account first created, and SHALL NOT create a second account or schedule. This SHALL hold for concurrent requests too, enforced by the database.

#### Scenario: Retry with the same key
- **GIVEN** a loan account was created with idempotency key K
- **WHEN** the same create request is sent again with key K
- **THEN** both results have the same account number, and one account with one schedule is stored

#### Scenario: Two identical requests at the same time
- **GIVEN** no request has used idempotency key K
- **WHEN** two identical create requests with key K are sent concurrently
- **THEN** both return the same account number, and one account is stored

### Requirement: An idempotency key cannot be reused for a different request
A create request that reuses a processed idempotency key with different terms, external reference or borrower reference SHALL be refused with the code `IDEMPOTENCY_KEY_REUSED`, and nothing SHALL be stored. Amounts SHALL be compared by value, so "120000" and "120000.00" are the same request.

#### Scenario: Same key, different principal
- **GIVEN** key K was used to create an account for principal 120000.00
- **WHEN** a create request with key K and principal 150000.00 is sent
- **THEN** it is refused with `IDEMPOTENCY_KEY_REUSED`, and no second account is stored

#### Scenario: Same key, same amount written differently
- **GIVEN** key K was used to create an account for principal "120000.00"
- **WHEN** the same request is sent with key K and principal "120000"
- **THEN** the first account is returned

### Requirement: One loan account per external reference
The simulated core SHALL hold at most one loan account per tenant and external reference, enforced by the database. A create request with a new idempotency key for an external reference that already has an account SHALL be refused with the code `ALREADY_BOOKED`, carrying the existing account number. Nothing SHALL be stored.

#### Scenario: A second key for the same case
- **GIVEN** an account exists for external reference "APP-1001"
- **WHEN** a create request with a different key names "APP-1001"
- **THEN** it is refused with `ALREADY_BOOKED` and the existing account number, and still only one account exists for "APP-1001"

#### Scenario: Two keys for the same case at the same time
- **GIVEN** no account exists for external reference "APP-1002"
- **WHEN** two create requests with different keys for "APP-1002" are sent concurrently
- **THEN** one creates the account, the other is refused with `ALREADY_BOOKED`, and one account is stored

### Requirement: Invalid create requests are refused without storing anything
A create request that isn't valid SHALL be refused with the code `INVALID_REQUEST`, naming each invalid field, and nothing SHALL be stored. That means:
- a schedule input outside the repayment-schedule rules;
- an idempotency key or tenant that isn't a UUID;
- an external or borrower reference that isn't 1 to 64 visible ASCII characters;
- terms whose schedule would not reconcile or would have a negative part, named as `schedule`.

#### Scenario: Terms that cannot give a valid schedule
- **GIVEN** a create request for principal 1.00 over 36 months
- **WHEN** it is sent
- **THEN** it is refused with `INVALID_REQUEST` naming `schedule`, and no account is stored

#### Scenario: Principal with three decimal places
- **GIVEN** a create request with principal "120000.001"
- **WHEN** it is sent
- **THEN** it is refused with `INVALID_REQUEST` naming the principal, and no account is stored

#### Scenario: Idempotency key that is not a UUID
- **GIVEN** a create request with idempotency key "retry-1"
- **WHEN** it is sent
- **THEN** it is refused with `INVALID_REQUEST` naming the idempotency key

### Requirement: Core records cannot be changed or deleted
Loan accounts, schedule lines and processed idempotency keys SHALL never be updated or deleted. The database SHALL refuse both. The API's database login SHALL be able only to read and insert them.

#### Scenario: Update refused
- **GIVEN** a stored loan account and its schedule
- **WHEN** an update to the account's principal or a schedule line's instalment is attempted, even by the database owner
- **THEN** the database refuses it and the stored values are unchanged

#### Scenario: Delete refused for the API login
- **GIVEN** a stored loan account, its schedule lines and its processed key
- **WHEN** the API's database login tries to delete any of them
- **THEN** the database refuses it

### Requirement: Core banking fault modes
The simulated core SHALL have a fault mode:
- `normal`: answer.
- `outage`: fail at once as unavailable with cause "outage", storing nothing.
- `timeout`: never answer on its own; fail when the caller's deadline passes, storing nothing.
- `timeout_after_commit`: store the account, then give no answer until the caller's deadline passes.

Every mode SHALL apply to reads and quotes too. A read or a quote has nothing to commit, so in `timeout_after_commit` it behaves as `timeout`.

#### Scenario: Outage
- **GIVEN** the simulated core is in mode `outage`
- **WHEN** a loan account is created
- **THEN** the call fails at once as unavailable with cause "outage", and no account is stored

#### Scenario: Timeout
- **GIVEN** the simulated core is in mode `timeout`
- **WHEN** a loan account is created with a 200 ms caller deadline
- **THEN** the call fails when the deadline passes, and no account is stored

#### Scenario: Timeout after the core committed, then a safe retry
- **GIVEN** the simulated core is in mode `timeout_after_commit`
- **WHEN** a loan account is created with a 200 ms caller deadline, the mode is set back to `normal`, and the same request is sent again with the same idempotency key
- **THEN** the first call fails at its deadline, the retry returns an account, and exactly one account with one schedule is stored for that key

#### Scenario: Reads follow the fault mode
- **GIVEN** a stored loan account, and the simulated core in mode `outage` and then `timeout_after_commit`
- **WHEN** the account is read, the second time with a 200 ms caller deadline
- **THEN** the first read fails at once as unavailable with cause "outage", and the second fails when the deadline passes

#### Scenario: Quotes follow the fault mode
- **GIVEN** the simulated core in mode `outage` and then `timeout_after_commit`
- **WHEN** a loan is quoted, the second time with a 200 ms caller deadline
- **THEN** the first quote fails at once as unavailable with cause "outage", the second fails when the deadline passes, and nothing is stored

### Requirement: A create whose deadline has already passed stores nothing
In every fault mode, a create whose caller's deadline has already passed before anything is stored SHALL fail with the deadline's reason and store nothing.

#### Scenario: Deadline already passed
- **GIVEN** the simulated core is in mode `normal`
- **WHEN** a loan account is created with a caller deadline that has already passed
- **THEN** the call fails with the deadline's reason, and no account is stored

### Requirement: The core banking fault mode is configured when the API starts
The API SHALL read the core banking fault mode at start-up from `SIM_CORE_BANKING_MODE`, one of `normal`, `outage`, `timeout` or `timeout_after_commit`, default `normal`. Any other value SHALL stop the API from starting, with an error that names the variable but not the value.

#### Scenario: Unset means normal
- **GIVEN** `SIM_CORE_BANKING_MODE` is not set
- **WHEN** the API starts
- **THEN** the simulated core is in mode `normal`

#### Scenario: Invalid value
- **GIVEN** `SIM_CORE_BANKING_MODE=broken`
- **WHEN** the API starts
- **THEN** it refuses to start, and the error names `SIM_CORE_BANKING_MODE` without printing "broken"
