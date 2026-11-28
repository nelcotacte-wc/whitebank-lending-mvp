# simulated-disbursement Specification

## Purpose
Defines the simulated disbursement service that pays out an amount against a loan account held by the simulated core: what it accepts, how repeated or conflicting requests are handled, how its records are protected, and how it can be made to fail on demand.

## Requirements

### Requirement: A disbursement pays the given amount against a simulated loan account
A disbursement request gives a tenant, an idempotency key (UUID), a loan account number, an amount and a synthetic destination account of 10 to 16 digits. The service SHALL store one disbursement with its destination and return its reference, account number, amount, destination and time. It SHALL pay exactly the amount given, SHALL NOT decide between net and gross proceeds, and SHALL check only the destination's format, never treating it as a real account.

#### Scenario: Disbursing net proceeds
- **GIVEN** a simulated loan account with principal 120000.00
- **WHEN** 117600.00 is disbursed against it to destination account "100200300402"
- **THEN** the result has a reference of the form "SIM-DB-" followed by six digits, the account number, amount 117600.00 and destination account "100200300402"

#### Scenario: Disbursing gross proceeds
- **GIVEN** a simulated loan account with principal 120000.00
- **WHEN** 120000.00 is disbursed against it to destination account "100200300402"
- **THEN** the disbursement is stored with amount 120000.00

#### Scenario: The destination account is stored
- **GIVEN** a simulated loan account with principal 150000.00
- **WHEN** 147000.00 is disbursed against it to destination account "100200300401"
- **THEN** the stored disbursement has destination account "100200300401"
- **AND** the result carries destination account "100200300401"

#### Scenario: A replay returns the destination account
- **GIVEN** a disbursement was made with idempotency key K to destination account "100200300401"
- **WHEN** the same request is sent again with key K
- **THEN** the result carries the same reference and destination account "100200300401"

### Requirement: Every disbursement result is labelled as simulated
Every result from the simulated disbursement service SHALL carry `simulated: true`, the provider name "Simulated disbursement" and its reference. The service SHALL never contact a real payment system, bank, vendor sandbox or free trial.

#### Scenario: Result labels
- **GIVEN** a simulated loan account
- **WHEN** an amount is disbursed against it
- **THEN** the result carries `simulated: true`, provider "Simulated disbursement" and its reference

#### Scenario: No route to a real provider
- **GIVEN** the simulated disbursement code
- **WHEN** the test suite inspects its imports and calls
- **THEN** it uses no HTTP client or network library

### Requirement: Invalid disbursement requests are refused without storing anything
A disbursement request whose tenant or idempotency key isn't a UUID, whose account number isn't 1 to 64 visible ASCII characters (no spaces or control characters), or whose destination account is missing or isn't 10 to 16 digits (0 to 9 only) SHALL be refused with the code `INVALID_REQUEST`, naming each invalid field, and nothing SHALL be stored.

#### Scenario: Account number with a control character
- **GIVEN** the simulated disbursement service is in mode `normal`
- **WHEN** an amount is disbursed against the account number "SIM-LA-" followed by a NUL character
- **THEN** it is refused with `INVALID_REQUEST` naming the account number, and no disbursement is stored

#### Scenario: Destination account missing
- **GIVEN** the simulated disbursement service is in mode `normal` and a simulated loan account
- **WHEN** an amount is disbursed against it with no destination account
- **THEN** it is refused with `INVALID_REQUEST` naming `destinationAccount`, and no disbursement is stored

#### Scenario: Destination account of the wrong length or with other characters
- **GIVEN** the simulated disbursement service is in mode `normal` and a simulated loan account
- **WHEN** an amount is disbursed against it to the destination account "123456789" (9 digits), "12345678901234567" (17 digits), "10020030040A", "1002-0030-0401" or ""
- **THEN** each is refused with `INVALID_REQUEST` naming `destinationAccount`, and no disbursement is stored

#### Scenario: Destination accounts at the length limits
- **GIVEN** the simulated disbursement service is in mode `normal` and two simulated loan accounts
- **WHEN** an amount is disbursed against one to destination account "1234567890" (10 digits) and against the other to "1234567890123456" (16 digits)
- **THEN** both disbursements are stored with those destination accounts

### Requirement: The amount must be positive, exact and no more than the principal
The amount SHALL be a decimal string greater than zero, with at most two decimal places, and no more than the account's principal. Anything else SHALL be refused with the code `INVALID_REQUEST`, naming the amount, and nothing SHALL be stored.

#### Scenario: More than the principal
- **GIVEN** a simulated loan account with principal 120000.00
- **WHEN** 120000.01 is disbursed against it
- **THEN** it is refused with `INVALID_REQUEST` naming the amount, and no disbursement is stored

#### Scenario: Zero or too many decimal places
- **GIVEN** a simulated loan account
- **WHEN** "0.00" or "117600.005" is disbursed against it
- **THEN** it is refused with `INVALID_REQUEST` naming the amount

### Requirement: The account must exist in the simulated core for the same tenant
A disbursement against an account number the simulated core doesn't hold for that tenant SHALL be refused with the code `ACCOUNT_NOT_FOUND`, and nothing SHALL be stored.

#### Scenario: Unknown account
- **GIVEN** the simulated core holds no account "SIM-LA-999999"
- **WHEN** an amount is disbursed against "SIM-LA-999999"
- **THEN** it is refused with `ACCOUNT_NOT_FOUND`

#### Scenario: Another tenant's account
- **GIVEN** a simulated loan account held for one tenant
- **WHEN** an amount is disbursed against it under another tenant
- **THEN** it is refused with `ACCOUNT_NOT_FOUND`

### Requirement: The same idempotency key returns the same disbursement
A disbursement request whose tenant and idempotency key were already processed with the same request SHALL return the disbursement first made, and SHALL NOT pay out again. This SHALL hold for concurrent requests too, enforced by the database.

#### Scenario: Retry with the same key
- **GIVEN** a disbursement was made with idempotency key K
- **WHEN** the same disbursement request is sent again with key K
- **THEN** both results have the same reference, and one disbursement is stored

#### Scenario: Two identical requests at the same time
- **GIVEN** a simulated loan account with no disbursement
- **WHEN** two identical disbursement requests with the same key are sent concurrently
- **THEN** both return the same reference, and one disbursement is stored

### Requirement: An idempotency key cannot be reused for a different disbursement
A disbursement request that reuses a processed idempotency key with a different account number, amount or destination account SHALL be refused with the code `IDEMPOTENCY_KEY_REUSED`, and nothing SHALL be stored. Amounts SHALL be compared by value.

#### Scenario: Same key, different amount
- **GIVEN** key K was used to disburse 117600.00
- **WHEN** a request with key K and amount 120000.00 is sent
- **THEN** it is refused with `IDEMPOTENCY_KEY_REUSED`

#### Scenario: Same key, different destination account
- **GIVEN** key K was used to disburse 117600.00 to destination account "100200300402"
- **WHEN** a request with key K, the same account number and amount, and destination account "100200300499" is sent
- **THEN** it is refused with `IDEMPOTENCY_KEY_REUSED`, and the service still holds one disbursement, to "100200300402"

### Requirement: One disbursement per loan account
The service SHALL hold at most one disbursement per loan account, enforced by the database. A request with a new idempotency key for an account that already has a disbursement SHALL be refused with the code `ALREADY_DISBURSED`, carrying the existing disbursement's reference.

#### Scenario: A second key for the same account
- **GIVEN** a simulated loan account that has been disbursed
- **WHEN** a request with a different key disburses against it again
- **THEN** it is refused with `ALREADY_DISBURSED` and the existing reference, and one disbursement is stored

#### Scenario: Two keys for the same account at the same time
- **GIVEN** a simulated loan account with no disbursement
- **WHEN** two disbursement requests with different keys are sent against it concurrently
- **THEN** one is stored, the other is refused with `ALREADY_DISBURSED`

### Requirement: Disbursement records cannot be changed or deleted
Disbursements and their processed idempotency keys SHALL never be updated or deleted. The database SHALL refuse both. The API's database login SHALL be able only to read and insert them.

#### Scenario: Update refused
- **GIVEN** a stored disbursement
- **WHEN** an update to its amount is attempted, even by the database owner
- **THEN** the database refuses it and the amount is unchanged

#### Scenario: Delete refused for the API login
- **GIVEN** a stored disbursement
- **WHEN** the API's database login tries to delete it
- **THEN** the database refuses it

### Requirement: Disbursement fault modes
The simulated disbursement service SHALL have a fault mode:
- `normal`: answer.
- `outage`: fail at once as unavailable with cause "outage", storing nothing.
- `timeout`: never answer on its own; fail when the caller's deadline passes, storing nothing.

In every mode, a disbursement whose caller's deadline has already passed before anything is stored SHALL fail with the deadline's reason and store nothing.

#### Scenario: Deadline already passed
- **GIVEN** a simulated loan account, and the simulated disbursement service in mode `normal`
- **WHEN** an amount is disbursed with a caller deadline that has already passed
- **THEN** the call fails with the deadline's reason, and no disbursement is stored

#### Scenario: Outage
- **GIVEN** the simulated disbursement service is in mode `outage`
- **WHEN** an amount is disbursed
- **THEN** the call fails at once as unavailable with cause "outage", and no disbursement is stored

#### Scenario: Timeout
- **GIVEN** the simulated disbursement service is in mode `timeout`
- **WHEN** an amount is disbursed with a 200 ms caller deadline
- **THEN** the call fails when the deadline passes, and no disbursement is stored

### Requirement: The disbursement fault mode is configured when the API starts
The API SHALL read the disbursement fault mode at start-up from `SIM_DISBURSEMENT_MODE`, one of `normal`, `outage` or `timeout`, default `normal`. Any other value, including `timeout_after_commit`, SHALL stop the API from starting, with an error that names the variable but not the value.

#### Scenario: Unset means normal
- **GIVEN** `SIM_DISBURSEMENT_MODE` is not set
- **WHEN** the API starts
- **THEN** the simulated disbursement service is in mode `normal`

#### Scenario: Mode only core banking has
- **GIVEN** `SIM_DISBURSEMENT_MODE=timeout_after_commit`
- **WHEN** the API starts
- **THEN** it refuses to start, and the error names `SIM_DISBURSEMENT_MODE`
