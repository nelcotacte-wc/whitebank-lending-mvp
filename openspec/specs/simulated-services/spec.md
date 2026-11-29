# simulated-services Specification

## Purpose
Defines the simulated external services the lending flow depends on (in this release the credit bureau and KYC/AML screening). Each gives a fixed result per seeded applicant, is labelled as simulated wherever it appears, and can be switched to an outage or a timeout.

## Requirements

### Requirement: The credit bureau is simulated with a fixed report per seeded applicant
The system SHALL get credit bureau data only from a simulated credit bureau that never contacts a real provider. For each seeded applicant it SHALL return the same report every time: file depth, number of trade lines, credit history years, existing default, recent missed payment and monthly obligations. An applicant it has no report for SHALL get a report with file depth "none".

#### Scenario: Reports for the seeded applicants
- **WHEN** the simulated credit bureau is asked for each seeded applicant's report
- **THEN** it returns:

| Applicant | File depth | Trade lines | History years | Existing default | Recent missed payment | Monthly obligations |
|---|---|---|---|---|---|---|
| Maria Santos | full | 6 | 7 | no | no | 12000.00 |
| Joel Reyes | thin | 1 | 0 | no | no | 12000.00 |
| Ramon Cruz | full | 4 | 9 | no | no | 18000.00 |
| Liza Navarro | full | 5 | 6 | no | no | 10000.00 |
| Nico Villareal | full | 8 | 10 | no | no | 21500.00 |
| Rafael Gomez | full | 7 | 12 | no | no | 15000.00 |

#### Scenario: Same answer every time
- **WHEN** Joel Reyes's report is requested twice
- **THEN** both reports are identical apart from the time they were produced

#### Scenario: Applicant without a report
- **WHEN** the simulated credit bureau is asked for an applicant it has no report for
- **THEN** it returns file depth "none", zero trade lines and monthly obligations "0.00"

### Requirement: KYC/AML screening is simulated with a fixed result per seeded applicant
The system SHALL get identity and sanctions screening only from a simulated KYC/AML service that never contacts a real provider or a real watchlist. For each seeded applicant it SHALL return the same result every time: whether identity is verified, and whether the applicant matches the simulated sanctions list, naming the list entry when they do.

#### Scenario: Ramon Cruz matches the simulated sanctions list
- **WHEN** the simulated KYC/AML service screens Ramon Cruz
- **THEN** it returns identity verified and a match on "Simulated sanctions list", with a synthetic entry name

#### Scenario: Other seeded applicants are clear
- **WHEN** it screens Maria Santos, Joel Reyes, Liza Navarro, Nico Villareal or Rafael Gomez
- **THEN** each result is identity verified and no sanctions match

### Requirement: Every simulated result is labelled as simulated
Every result from a simulated service SHALL be labelled as simulated, with the service's name, in API responses, in the decision record and on every console screen that shows it.

#### Scenario: Labels on the case page
- **WHEN** Paolo Tan opens any decided case
- **THEN** the credit bureau result and the KYC/AML result each carry a visible "Simulated" label and the service name

#### Scenario: Labels in the API and the decision record
- **WHEN** a case's data is read from the API
- **THEN** each service result in it, and in its decision record, is marked as simulated with the service's name

### Requirement: Each simulated service can be switched to an outage or a timeout
The simulated credit bureau and the simulated KYC/AML service SHALL each have their own fault mode: normal, outage or timeout. In outage, a call SHALL fail at once as unavailable. In timeout, a call SHALL get no answer within the service timeout and SHALL be treated as unavailable when it passes. Each mode SHALL be set when the API starts, defaulting to normal, and the tenant administrator SHALL be able to change it while the API runs (simulated-service-modes capability).

#### Scenario: Bureau in outage
- **GIVEN** the API started with the credit bureau set to outage
- **WHEN** an application is submitted
- **THEN** the bureau call is recorded as unavailable with cause "outage", and the KYC/AML call is unaffected

#### Scenario: KYC/AML in timeout
- **GIVEN** the API started with KYC/AML set to timeout and a service timeout of 2 seconds
- **WHEN** an application is submitted
- **THEN** the KYC/AML call is abandoned after about 2 seconds and recorded as unavailable with cause "timeout"
- **AND** the submission still gets a decided case

#### Scenario: Default mode
- **GIVEN** the API started with no fault mode configured
- **WHEN** an application is submitted
- **THEN** both services answer normally

#### Scenario: Mode changed while the API runs
- **GIVEN** the API started with no fault mode configured
- **WHEN** the tenant administrator sets the credit bureau to outage, and an application is then submitted
- **THEN** the bureau call is recorded as unavailable with cause "outage", with no restart of the API

### Requirement: Fault mode and timeout settings are checked when the API starts
In addition to the checks in local-stack's "Configuration is checked when the API starts", the API SHALL refuse to start when the credit bureau's or KYC/AML's fault mode is not normal, outage or timeout, or when the service timeout is not a whole number of milliseconds from 100 to 10000. The error SHALL name the variable and SHALL NOT print its value. When unset, the service timeout SHALL be 3000 milliseconds.

#### Scenario: Unknown fault mode
- **GIVEN** the credit bureau's fault mode is configured as "broken"
- **WHEN** the API starts
- **THEN** it exits with an error that names the credit bureau fault mode variable

#### Scenario: Timeout out of range
- **GIVEN** the service timeout is configured as 50 milliseconds
- **WHEN** the API starts
- **THEN** it exits with an error that names the service timeout variable

#### Scenario: Core banking's extra mode is not a bureau mode
- **GIVEN** the credit bureau's fault mode is configured as "timeout_after_commit"
- **WHEN** the API starts
- **THEN** it exits with an error that names the credit bureau fault mode variable

### Requirement: Core banking has a fourth fault mode
The simulated core banking service SHALL accept the fault modes normal, outage, timeout and `timeout_after_commit`, in which it stores its result and then gives no answer (simulated-core-banking capability). The simulated disbursement service SHALL accept normal, outage and timeout (simulated-disbursement capability).

#### Scenario: Core banking's extra mode is allowed
- **GIVEN** the core banking fault mode is configured as "timeout_after_commit"
- **WHEN** the API starts
- **THEN** it starts, with the simulated core in mode `timeout_after_commit`
