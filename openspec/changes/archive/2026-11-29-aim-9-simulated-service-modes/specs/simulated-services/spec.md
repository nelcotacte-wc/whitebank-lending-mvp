## MODIFIED Requirements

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
