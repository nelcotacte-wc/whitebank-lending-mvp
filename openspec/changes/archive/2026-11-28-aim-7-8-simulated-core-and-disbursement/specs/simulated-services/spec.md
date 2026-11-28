# Spec Delta

## MODIFIED Requirements

### Requirement: Each simulated service can be switched to an outage or a timeout
The simulated credit bureau and the simulated KYC/AML service SHALL each have their own fault mode: normal, outage or timeout. In outage, a call SHALL fail at once as unavailable. In timeout, a call SHALL get no answer within the service timeout and SHALL be treated as unavailable when the timeout passes. The mode SHALL be set for each service when the API starts, and SHALL default to normal.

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

## ADDED Requirements

### Requirement: Core banking has a fourth fault mode
The simulated core banking service SHALL accept the fault modes normal, outage, timeout and `timeout_after_commit`, in which it stores its result and then gives no answer (simulated-core-banking capability). The simulated disbursement service SHALL accept normal, outage and timeout (simulated-disbursement capability).

#### Scenario: Core banking's extra mode is allowed
- **GIVEN** the core banking fault mode is configured as "timeout_after_commit"
- **WHEN** the API starts
- **THEN** it starts, with the simulated core in mode `timeout_after_commit`
