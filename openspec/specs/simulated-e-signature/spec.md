# simulated-e-signature Specification

## Purpose
Stands in for the e-signature provider: signs an accepted offer with a deterministic, clearly simulated signature reference, and can be switched to an outage or a timeout.

## Requirements

### Requirement: E-signature is simulated and never contacts a real provider
The system SHALL get e-signatures only from a simulated e-signature service that never contacts a real provider, vendor sandbox or free trial. For a signing request it SHALL return a signature reference of the form "SIM-ES-" plus 12 upper-case hexadecimal characters, the provider name "Simulated e-signature" and the time of signing.

#### Scenario: Signing an offer
- **WHEN** the simulated e-signature service is asked to sign an offer for Maria Santos
- **THEN** it returns a reference matching "SIM-ES-" followed by 12 characters from 0–9 and A–F, the provider "Simulated e-signature", and a signing time

### Requirement: The same signing request gets the same reference
The simulated e-signature service SHALL return the same signature reference for the same idempotency key, so a retried acceptance never produces a second signature. Different keys SHALL get different references.

#### Scenario: Same key twice
- **WHEN** the service is asked twice to sign with key K
- **THEN** both answers carry the same signature reference

#### Scenario: Different keys
- **WHEN** the service is asked to sign with key K1 and with key K2
- **THEN** the two references differ

### Requirement: Every e-signature is labelled as simulated
Every e-signature result SHALL be labelled as simulated, with the service's name, in API responses, in the case history entry that records it and on every console screen that shows it.

#### Scenario: Labels on an accepted case
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Paolo Tan opens it, or its data is read from the API
- **THEN** the signature reference carries a "Simulated" label and the name "Simulated e-signature"
- **AND** the history entry for the acceptance names the simulated e-signature

### Requirement: E-signature can be switched to an outage or a timeout
The simulated e-signature service SHALL have its own fault mode: normal, outage or timeout, set when the API starts and defaulting to normal. In outage, a call SHALL fail at once as unavailable. In timeout, a call SHALL get no answer within the service timeout and SHALL be treated as unavailable when it passes. Its mode SHALL NOT affect any other simulated service.

#### Scenario: E-signature in outage, bureau unaffected
- **GIVEN** the API started with the e-signature service set to outage and every other service normal
- **WHEN** an application is submitted and then an acceptance is recorded
- **THEN** the application is decided normally, and the acceptance is refused as unavailable with cause "outage"

#### Scenario: Default mode
- **GIVEN** the API started with no e-signature fault mode configured
- **WHEN** an acceptance is recorded
- **THEN** the e-signature service answers normally

### Requirement: The e-signature fault mode is checked when the API starts
The API SHALL refuse to start when the e-signature fault mode is configured as anything other than normal, outage or timeout. The error SHALL name the variable and SHALL NOT print its value. The e-signature service SHALL use the same service timeout setting as the other simulated services.

#### Scenario: Unknown e-signature fault mode
- **GIVEN** the e-signature fault mode is configured as "slow"
- **WHEN** the API starts
- **THEN** it exits with an error that names the e-signature fault mode variable and does not print "slow"
