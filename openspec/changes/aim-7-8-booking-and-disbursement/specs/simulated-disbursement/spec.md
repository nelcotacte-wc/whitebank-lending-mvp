# Spec Delta

## MODIFIED Requirements

### Requirement: A disbursement pays the given amount against a simulated loan account
A disbursement request gives a tenant, an idempotency key (UUID), a loan account number, an amount and a destination account (a synthetic account number of 10 to 16 digits). The simulated disbursement service SHALL store one disbursement with its destination account, and return its reference, the account number, the amount, the destination account and the time it was made. The service SHALL pay exactly the amount given and SHALL NOT decide between net and gross proceeds. It SHALL check only the destination account's format and SHALL treat it as synthetic, never as a real account.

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
