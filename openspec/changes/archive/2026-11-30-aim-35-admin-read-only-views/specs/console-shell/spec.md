# Spec Delta

## MODIFIED Requirements

### Requirement: Navigation shows only what the role may open
The shell navigation SHALL list "Case list" for every staff role, "New application" for the loan officer only, and "Simulated services", "Users and roles" and "Credit policy" for the tenant administrator. It SHALL mark the current page. A navigation link SHALL never lead to a page the role is refused.

#### Scenario: Loan officer navigation
- **GIVEN** Paolo Tan is signed in to the staff console
- **WHEN** any page is shown
- **THEN** the navigation lists "Case list" and "New application", and marks the page he is on

#### Scenario: Other staff roles have no New application
- **GIVEN** Rina Aquino, Marco Bautista or Ella Reyes is signed in to the staff console
- **WHEN** any page is shown
- **THEN** the navigation lists "Case list" and not "New application"

#### Scenario: Administrator navigation
- **GIVEN** Leo Santiago is signed in to the admin console
- **WHEN** any page is shown
- **THEN** the navigation lists "Simulated services", "Users and roles" and "Credit policy", marking the page he is on

### Requirement: The shell labels what is simulated and what is not built
Every shell page SHALL show "Prototype: services are simulated". The shell SHALL list the features that are not built in a group headed "Not in this release", each with its label and no link, and no internal ticket key SHALL appear anywhere in the shell.

#### Scenario: Prototype label on every page
- **GIVEN** a signed-in user on any console page, at either width
- **WHEN** the page is shown
- **THEN** "Prototype: services are simulated" is visible, in the side panel or in the top bar

#### Scenario: Items not in this release are labelled
- **GIVEN** a signed-in user at 1280 px
- **WHEN** the shell is shown
- **THEN** in the staff console a group headed "Not in this release" lists "Customer site", "Real credit bureau and KYC/AML" and "Real core banking and payouts", as text and not as links
- **AND** no ticket key such as "AIM-9" appears

#### Scenario: The admin console lists its own items too
- **GIVEN** the tenant administrator signed in to the admin console at 1280 px
- **WHEN** the shell is shown
- **THEN** the group headed "Not in this release" lists "Customer site", "Real credit bureau and KYC/AML", "Real core banking and payouts", "Editing users" and "Editing credit policy", as text and not as links
