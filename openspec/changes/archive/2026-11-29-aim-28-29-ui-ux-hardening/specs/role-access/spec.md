# Spec Delta: role-access

## MODIFIED Requirements

### Requirement: Each role lands on a console page that shows who is signed in
After sign-in, the system SHALL show the user the landing page of their console, with the user's display name and role label. Features that arrive later SHALL be labelled "Not in this release", with their label and no internal ticket key; when none are planned, the planned-features section SHALL not be shown. The page SHALL say, in the present tense, that the external services are simulated. The page SHALL work at phone width (360 px) and desktop width (1280 px).

#### Scenario: Loan officer lands on the staff console
- **GIVEN** Paolo Tan signs in to the staff console
- **WHEN** sign-in succeeds
- **THEN** he sees the staff console landing page showing "Paolo Tan" and "Loan officer", with a "Sign out" control

#### Scenario: Tenant administrator lands on the admin console
- **GIVEN** Leo Santiago signs in to the admin console
- **WHEN** sign-in succeeds
- **THEN** he sees the admin console landing page showing "Leo Santiago" and "Tenant administrator"

#### Scenario: Not-yet-built features are labelled
- **GIVEN** a console with a feature planned for later
- **WHEN** any signed-in user views its landing page
- **THEN** each planned feature appears with its label and "Not in this release", with no working link
- **AND** no internal ticket key (such as "AIM-9") appears anywhere on the page

#### Scenario: Nothing planned
- **GIVEN** a console with no feature planned for later
- **WHEN** a signed-in user views its landing page
- **THEN** no planned-features section is shown

#### Scenario: Simulated services are stated
- **GIVEN** any signed-in user
- **WHEN** they view their landing page
- **THEN** the page says that the credit bureau, KYC/AML, core banking, e-signature and disbursement services are simulated and that nothing connects to a real provider, in the present tense

#### Scenario: Landing page at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** a signed-in user views their landing page
- **THEN** the name, role and "Sign out" are visible without horizontal scrolling
