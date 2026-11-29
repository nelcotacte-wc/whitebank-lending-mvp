## ADDED Requirements

### Requirement: One setting switches the simulation controls off
The system SHALL serve the mode endpoints and the admin console's controls only while the simulation controls are on; the rest of this capability and the role-access rows for these endpoints apply then. While off, the three endpoints SHALL answer 404 `NOT_FOUND` for every caller and the console SHALL say the controls are off. The simulated services SHALL keep their start-up modes and labels either way.

#### Scenario: Controls off, endpoints not served
- **GIVEN** the API started with the simulation controls off
- **WHEN** Leo Santiago reads the simulated services, reads the mode changes, and sets the credit bureau to `outage`
- **THEN** each response is 404 `NOT_FOUND` as a problem detail, and no mode changes

#### Scenario: Controls off, staff get the same answer
- **GIVEN** the API started with the simulation controls off
- **WHEN** Paolo Tan sets the credit bureau to `outage`
- **THEN** the response is 404 `NOT_FOUND`, the same as for an unknown path

#### Scenario: Controls off, the admin console says so
- **GIVEN** the simulation controls are off
- **WHEN** Leo Santiago opens the admin console
- **THEN** the page says "Simulation controls are off in this environment." where the simulated services would be, with no service cards, no warning at the top and no recent changes
- **AND** it says that each simulated service still runs in the mode it was started with, so a fault set at start-up is not shown here

#### Scenario: Controls off, the services still run with their start-up modes
- **GIVEN** the API started with the simulation controls off and the credit bureau configured as `outage`
- **WHEN** Paolo Tan submits a new application for an applicant with no open application
- **THEN** the bureau call is recorded as unavailable with cause "outage" and labelled simulated

#### Scenario: Controls on, nothing changes
- **GIVEN** the API started with the simulation controls on
- **WHEN** Leo Santiago reads the simulated services
- **THEN** the response is 200 with the five services, as the other requirements of this capability define

### Requirement: The simulation controls setting is checked when the API starts
In addition to the checks in local-stack's "Configuration is checked when the API starts", the API SHALL read whether the simulation controls are on from a setting that accepts only `true` or `false`. When unset, the controls SHALL be on outside production and off in production. The API SHALL refuse to start when the setting turns the controls on in production, or holds any other value; the error SHALL name the setting and SHALL NOT print its value.

#### Scenario: Unset outside production
- **GIVEN** the environment is development and the setting is unset
- **WHEN** the API starts
- **THEN** it starts with the simulation controls on

#### Scenario: Unset in production
- **GIVEN** the environment is production and the setting is unset
- **WHEN** the API starts
- **THEN** it starts with the simulation controls off

#### Scenario: Turned on in production
- **GIVEN** the environment is production and the setting is `true`
- **WHEN** the API starts
- **THEN** it exits with an error that names the simulation controls setting

#### Scenario: Turned off outside production
- **GIVEN** the environment is development and the setting is `false`
- **WHEN** the API starts
- **THEN** it starts with the simulation controls off

#### Scenario: Unknown value
- **GIVEN** the setting is configured as `yes`
- **WHEN** the API starts
- **THEN** it exits with an error that names the simulation controls setting and does not print "yes"
