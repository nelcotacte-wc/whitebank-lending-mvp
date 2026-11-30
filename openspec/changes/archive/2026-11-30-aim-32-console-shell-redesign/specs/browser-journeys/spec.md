# Spec Delta

## REMOVED Requirements

### Requirement: Each seeded role signs in and lands on its console in the browser
**Reason**: The console landing page is replaced by the shell (assumption (a), confirmed by the product owner on 2026-11-30), so the journey now ends on the case list or Simulated services.
**Migration**: Replaced by "Each seeded role signs in and lands on the first page of its console in the browser" below. Its scenarios are kept, reworded for the shell.

## MODIFIED Requirements

### Requirement: Signing in to the wrong console is refused in the browser
A seeded user who signs in to a console their role does not use SHALL stay on that console's sign-in page. They SHALL see a message pointing them to the right console, and no session SHALL start. These journeys SHALL run at desktop width only, to keep each account under its sign-in limit.

#### Scenario: Loan officer at the admin console
- **GIVEN** the admin console sign-in page
- **WHEN** Paolo Tan signs in to the admin console with the demo password
- **THEN** the admin sign-in page shows a message pointing him to the staff console
- **AND** opening the admin console's root address still shows the sign-in page

#### Scenario: Tenant administrator at the staff console
- **GIVEN** the staff console sign-in page
- **WHEN** Leo Santiago signs in to the staff console with the demo password
- **THEN** the staff sign-in page shows a message pointing him to the admin console
- **AND** opening the staff console's root address still shows the sign-in page

### Requirement: Unauthorized actions are refused in the browser, from the UI and by direct navigation
The consoles SHALL offer no control for an action the user's role may not take. Opening that action's page, or a case outside the role's view, by its address SHALL show the "not allowed" view. That view names the user's role and shows none of the page's data. A browser with no session that opens a console page SHALL be shown the sign-in page.

#### Scenario: Approver has no way to start an application
- **GIVEN** Rina Aquino is signed in to the staff console
- **WHEN** she opens the console's root address, which opens the case list, and looks at the case list and the shell's navigation
- **THEN** neither shows "New application"

#### Scenario: Approver opens the new application page by its address
- **GIVEN** Rina Aquino is signed in to the staff console
- **WHEN** she opens the new application page by its address
- **THEN** she sees the "not allowed" view naming her role, with no application form and no applicant names

#### Scenario: Loan operations opens the new application page by its address
- **GIVEN** Marco Bautista is signed in to the staff console
- **WHEN** he opens the new application page by its address
- **THEN** he sees the "not allowed" view naming his role, with no application form

#### Scenario: Approver opens a case outside her view by its address
- **GIVEN** Paolo Tan has submitted Ramon Cruz's application and it is AUTO_DECLINED
- **AND** Rina Aquino is signed in to the staff console
- **WHEN** she opens that case's page by its address
- **THEN** she sees the "not allowed" view naming her role
- **AND** the page shows neither the case reference nor "Ramon Cruz"

#### Scenario: Loan operations opens a case outside his view by its address
- **GIVEN** Paolo Tan has submitted Ramon Cruz's application and it is AUTO_DECLINED
- **AND** Marco Bautista is signed in to the staff console
- **WHEN** he opens that case's page by its address, at desktop and at phone width
- **THEN** he sees the "not allowed" view naming his role
- **AND** the page shows neither the case reference nor "Ramon Cruz"

#### Scenario: Signed-out browser opens a console page
- **GIVEN** no one is signed in to the staff console in this browser
- **WHEN** the case list is opened by its address
- **THEN** the staff console sign-in page is shown

## ADDED Requirements

### Requirement: Each seeded role signs in and lands on the first page of its console in the browser
Each seeded user SHALL sign in, in the browser, to their role's console and land on its first page inside the shell, showing their name, role and "Sign out" without horizontal scrolling. Signing out SHALL return them to sign-in, at desktop width only. A signed-in user who opens an address with no page SHALL see "Page not found" with a way back.

#### Scenario: Staff roles land on the staff console
- **GIVEN** the staff console sign-in page
- **WHEN** each of these users signs in to the staff console with the demo password
- **THEN** each lands on the case list with the heading "Cases", and the shell shows their name, their role and "Sign out", with these navigation links:

| User | Role | Links |
|---|---|---|
| Paolo Tan | Loan officer | "Case list", "New application" |
| Rina Aquino | Approver | "Case list" |
| Ben Castro | Approver | "Case list" |
| Marco Bautista | Loan operations | "Case list" |
| Ella Reyes | Loan operations supervisor | "Case list" |

#### Scenario: Tenant administrator lands on the admin console
- **GIVEN** the admin console sign-in page
- **WHEN** Leo Santiago signs in to the admin console with the demo password
- **THEN** he lands on the Simulated services page, and the shell shows "Leo Santiago", "Tenant administrator" and "Sign out"

#### Scenario: First page fits at phone width
- **GIVEN** a 360 px wide browser
- **WHEN** a seeded user who is already signed in opens their console's first page and opens the menu
- **THEN** the name, the role and "Sign out" are visible and the page does not scroll horizontally

#### Scenario: Sign out
- **GIVEN** a 1280 px wide browser
- **AND** Ben Castro has signed in to the staff console
- **WHEN** he chooses "Sign out" and confirms
- **THEN** he is on the staff console sign-in page
- **AND** opening the console's root address again shows the sign-in page

#### Scenario: Unknown address shows the not-found page
- **GIVEN** Paolo Tan is signed in to the staff console
- **WHEN** he opens an address that has no page
- **THEN** the page shows "Page not found" and a "Back to cases" link

### Requirement: Back and the sign-in page behave in the browser
In the browser, a signed-in user who opens a console's sign-in address SHALL be taken to the console's first page, Back after sign-in SHALL NOT show the sign-in form, and Back after sign-out SHALL NOT show a signed-in page. These journeys SHALL run at desktop width only, to keep each account under its sign-in limit.

#### Scenario: Signed-in user opens the sign-in address
- **GIVEN** Paolo Tan is signed in to the staff console in the browser
- **WHEN** he opens the staff console's sign-in address
- **THEN** the case list opens

#### Scenario: Back after sign-in
- **GIVEN** a 1280 px wide browser on the staff console's sign-in page
- **WHEN** Rina Aquino signs in and then presses Back
- **THEN** the sign-in form is not shown

#### Scenario: Back after sign-out
- **GIVEN** a 1280 px wide browser with Ben Castro signed in
- **WHEN** he signs out (choosing "Sign out" and confirming) and presses Back
- **THEN** the sign-in page is shown and no signed-in page is shown

