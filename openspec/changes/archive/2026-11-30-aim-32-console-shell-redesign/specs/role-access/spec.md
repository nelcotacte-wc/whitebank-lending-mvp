# Spec Delta

## REMOVED Requirements

### Requirement: Each role lands on a console page that shows who is signed in
**Reason**: The landing page is replaced by the shell (assumption (a), confirmed by the product owner on 2026-11-30). Staff land on the case list and the administrator on Simulated services, and the identity, "Sign out", simulation label and the items not in this release live in the shell on every page (console-shell capability).
**Migration**: Replaced by "Each role lands on the first page of its console, inside the shell" below, and by the console-shell requirements "Signed-in pages sit in a shell" and "The shell labels what is simulated and what is not built". The old "Nothing planned" scenario no longer applies: the shell always lists the three items under "Not in this release" (assumption (b), waiting for the product owner). The landing page's sentence that names the five simulated services (credit bureau, KYC/AML, core banking, e-signature and disbursement) and says nothing connects to a real provider is dropped from signed-in pages (assumption (c), waiting for the product owner). Simulation stays labelled in these places: the shell's "Prototype: services are simulated" on every signed-in page; each service result's "Simulated" label on the case page; the "Simulated" label on each card of the admin Simulated services page. The sign-in pages carry no shell, so each states the full sentence instead (staff-sign-in "The sign-in pages say the services are simulated").

## MODIFIED Requirements

### Requirement: The current role and status are checked on every request
The system SHALL check, on every request, that the session's user still exists, is still active and still has the role the session was issued for. If any of these no longer holds, the request SHALL be refused with 401 and code `SESSION_INVALID`, even before the session's expiry time.

#### Scenario: User deactivated during a session
- **GIVEN** Paolo Tan has a valid staff console session
- **AND** his account is then deactivated
- **WHEN** he requests the staff console's landing data with that session
- **THEN** the response is 401 with code `SESSION_INVALID`

#### Scenario: Role changed during a session
- **GIVEN** Ben Castro has a valid staff console session as an approver
- **AND** his role is then changed to loan officer
- **WHEN** he requests the staff console's landing data with that session
- **THEN** the response is 401 with code `SESSION_INVALID`

#### Scenario: Console says the session ended
- **GIVEN** Paolo Tan's staff console session is refused with `SESSION_INVALID`
- **WHEN** he opens the staff console's root address, or any other staff console page
- **THEN** he is taken to the sign-in page with the message "Your session ended. Sign in again."

### Requirement: A user cannot open another role's console pages
The system SHALL show a console page only when the API allows the signed-in user to read that page's data. A user without a session SHALL be taken to that console's sign-in page; this holds for every console address, including one that has no page. A user whose role may not use the page SHALL see a "not allowed" view that names their role, shows none of the page's data and offers a way back.

#### Scenario: Signed-out user opens a console page
- **GIVEN** no one is signed in to the staff console in this browser
- **WHEN** the staff console's root address, or any other staff console address, is opened
- **THEN** the staff console sign-in page is shown instead

#### Scenario: Loan officer opens the admin console
- **GIVEN** Paolo Tan is signed in to the staff console only
- **WHEN** he opens the admin console's root address
- **THEN** he is shown the admin console sign-in page
- **AND** signing in there with his credentials is refused with a message pointing him to the staff console

#### Scenario: API unavailable while opening a console page
- **GIVEN** Paolo Tan is signed in to the staff console
- **AND** the API cannot be reached or does not answer within 10 seconds
- **WHEN** he opens a staff console page, such as the root address or the case list
- **THEN** he sees "The service is not reachable. Try again shortly.", a "Try again" control, and none of the page's data
- **AND** he stays signed in: his session cookie is kept and he is not sent to the sign-in page

#### Scenario: Unexpected error on a console page
- **GIVEN** a signed-in user
- **AND** the API answers the console's landing data (the session read the shell makes for every page) with 500 `INTERNAL_ERROR` and a request id
- **WHEN** a console page, such as the root address, is opened
- **THEN** it shows the API's message, the request id labelled "Request id", a "Try again" control and none of the page's data

#### Scenario: Page whose data the API refuses
- **GIVEN** a signed-in user whose role the API refuses for a page's data
- **WHEN** that page is opened
- **THEN** a "not allowed" view names the user's role and shows none of the page's data

## ADDED Requirements

### Requirement: Each role lands on the first page of its console, inside the shell
After sign-in, and when a signed-in user opens the console's root address, the system SHALL show the first page of their console inside the shell: the case list for every staff role, and Simulated services for the tenant administrator. The shell shows the user's display name, role label and "Sign out". It SHALL work at phone width (360 px) and desktop width (1280 px).

#### Scenario: Loan officer lands on the case list
- **GIVEN** Paolo Tan signs in to the staff console
- **WHEN** sign-in succeeds
- **THEN** he sees the case list, with "Paolo Tan", "Loan officer" and "Sign out" in the shell

#### Scenario: Other staff roles land on the case list
- **GIVEN** Rina Aquino, Ben Castro, Marco Bautista or Ella Reyes signs in to the staff console
- **WHEN** sign-in succeeds
- **THEN** each sees the case list, with their own name, role and "Sign out" in the shell

#### Scenario: Tenant administrator lands on Simulated services
- **GIVEN** Leo Santiago signs in to the admin console
- **WHEN** sign-in succeeds
- **THEN** he sees the Simulated services page, with "Leo Santiago", "Tenant administrator" and "Sign out" in the shell

#### Scenario: The console's root address opens the first page
- **GIVEN** a signed-in staff user
- **WHEN** they open the staff console's root address
- **THEN** the case list opens
- **AND** a browser with no session that opens the same address is taken to the sign-in page

#### Scenario: Not-yet-built features are labelled
- **GIVEN** any signed-in user
- **WHEN** any console page is shown
- **THEN** each feature not built appears in the shell under the heading "Not in this release", with its label and no working link
- **AND** no internal ticket key (such as "AIM-9") appears anywhere on the page

#### Scenario: Simulated services are stated
- **GIVEN** any signed-in user
- **WHEN** any console page is shown
- **THEN** the shell shows "Prototype: services are simulated"

#### Scenario: Identity and sign-out at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** a signed-in user opens the menu on their console's first page
- **THEN** the name, role and "Sign out" are visible without horizontal scrolling
