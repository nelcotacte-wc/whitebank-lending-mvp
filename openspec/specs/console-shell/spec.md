# console-shell Specification

## Purpose
The shared frame around every signed-in page of the staff and admin consoles: where navigation, identity, sign-out and the simulation labels live, how it adapts to a phone, how each page opens, and what an address that does not exist shows.

## Requirements

### Requirement: Signed-in pages sit in a shell
Every page a signed-in user opens in the staff or admin console SHALL show the shell: the brand and console name ("Staff console" or "Admin console"), navigation, the signed-in user's display name and role label, and a "Sign out" control. The sign-in pages and any page shown to a signed-out browser SHALL NOT show the shell.

#### Scenario: Signed-in page shows the shell at desktop width
- **GIVEN** Paolo Tan is signed in to the staff console on a 1280 px wide screen
- **WHEN** he opens the case list
- **THEN** a side panel beside the page shows "Staff console", navigation, "Paolo Tan", "Loan officer" and "Sign out"

#### Scenario: Admin console has its own shell
- **GIVEN** Leo Santiago is signed in to the admin console
- **WHEN** he opens any page
- **THEN** the shell shows "Admin console", "Leo Santiago", "Tenant administrator" and "Sign out"

#### Scenario: Sign-in has no shell
- **GIVEN** a browser with no session
- **WHEN** the staff console sign-in page is shown
- **THEN** it shows no navigation, no user name and no "Sign out"

#### Scenario: Sign out from the shell
- **GIVEN** a signed-in staff user on any page
- **WHEN** they choose "Sign out"
- **THEN** they are taken to the staff console sign-in page and no console page opens without signing in again

#### Scenario: The shell adds no duplicate landmark or alert
- **GIVEN** any signed-in page
- **WHEN** it is shown
- **THEN** the page has exactly one main region and the shell adds no `role="alert"` element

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

### Requirement: The phone layout is a top bar with a menu
Below 768 px wide the shell SHALL be a top bar with the brand and a "Menu" button instead of the side panel. The button SHALL report whether the menu is open. The open menu SHALL show the navigation, the user's name and role and "Sign out". Escape SHALL close it and return focus to the button. No shell element SHALL cause horizontal scrolling at 360 px.

#### Scenario: Closed menu at phone width
- **GIVEN** a 360 px wide screen and a signed-in staff user
- **WHEN** a page is shown
- **THEN** a top bar shows the brand and a "Menu" button that reports it is closed, and no navigation is visible

#### Scenario: Open menu
- **GIVEN** the "Menu" button at phone width
- **WHEN** the user opens it
- **THEN** the navigation, their name, their role and "Sign out" are visible, and the button reports it is open

#### Scenario: Escape closes the menu
- **GIVEN** the menu is open
- **WHEN** the user presses Escape
- **THEN** the menu closes and focus is on the "Menu" button

#### Scenario: Choosing a link closes the menu
- **GIVEN** the menu is open
- **WHEN** the user chooses "Case list"
- **THEN** the case list opens and the menu is closed

#### Scenario: No horizontal scroll
- **GIVEN** a 360 px wide screen
- **WHEN** any shell page is shown with its menu open or closed
- **THEN** the page does not scroll horizontally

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

### Requirement: Every page opens with the same header
The case list, the New application page and the Simulated services page SHALL each open with a context line naming the user's role and name, a level-one heading, and at most one primary action on the same row. The case list's heading SHALL stay "Cases". The case page adopts this header in AIM-33.

#### Scenario: Case list header for a loan officer
- **GIVEN** Paolo Tan on the case list
- **WHEN** it is shown
- **THEN** the context line reads "Loan officer · Paolo Tan", the heading is "Cases", and "New application" is the page's one primary action

#### Scenario: No action for a role that cannot start one
- **GIVEN** Rina Aquino on the case list
- **WHEN** it is shown
- **THEN** the heading is "Cases" and the page shows no "New application" action

### Requirement: An address that does not exist shows a branded not-found page
An address with no page SHALL show "Page not found" with a plain explanation and one way forward, never the framework's default page. For a signed-in user it SHALL show inside the shell with a link back to their first page ("Back to cases", or "Back to simulated services" for the administrator). A browser with no session that opens an address with no page SHALL be taken to that console's sign-in page, as for every other console address (role-access); it never sees the not-found page.

#### Scenario: Signed-in user opens an unknown address
- **GIVEN** Paolo Tan is signed in
- **WHEN** he opens an address that has no page
- **THEN** the page, inside the shell, shows the heading "Page not found" and a "Back to cases" link that opens the case list
- **AND** it shows no "Try again" link

#### Scenario: Administrator opens an unknown address
- **GIVEN** Leo Santiago is signed in to the admin console
- **WHEN** he opens an admin console address that has no page
- **THEN** the page, inside the shell, shows the heading "Page not found" and a "Back to simulated services" link that opens the Simulated services page

#### Scenario: Signed-out browser opens an unknown address
- **GIVEN** a browser with no session
- **WHEN** it opens a staff console address that has no page
- **THEN** it is taken to the staff console sign-in page
- **AND** "Page not found" is not shown

#### Scenario: Not found is not an alert
- **GIVEN** the "Page not found" page
- **WHEN** it is shown
- **THEN** it shows no `role="alert"` element and no request id, stack trace or internal code

### Requirement: A page whose session cannot be read shows no shell
Every signed-in page in both consoles reads the user's session from the API (the console's landing data) before it draws the shell. When that read fails, the page SHALL show no shell and none of the page's data, and SHALL show the role-access view for the answer: sign-in for a 401, "not allowed" with "Back to sign-in" for a 403, and the error view with a "Try again" control that reloads the opened address otherwise.

#### Scenario: Session ended while opening a page
- **GIVEN** Paolo Tan's staff console session is refused with `SESSION_INVALID`
- **WHEN** he opens the case list
- **THEN** he is taken to the sign-in page with the message "Your session ended. Sign in again."

#### Scenario: Session refused for this console
- **GIVEN** a browser whose session the API refuses for the admin console with 403 `ROLE_NOT_ALLOWED`
- **WHEN** it opens the admin console's root address
- **THEN** the "not allowed" view is shown with a "Back to sign-in" link, without the shell and with none of the page's data

#### Scenario: API not reachable while reading the session
- **GIVEN** Leo Santiago is signed in to the admin console
- **AND** the API cannot be reached or does not answer within 10 seconds
- **WHEN** he opens the admin console's root address
- **THEN** he sees "The service is not reachable. Try again shortly." and a "Try again" control, without the shell
- **AND** he stays signed in: his session cookie is kept and he is not sent to the sign-in page

#### Scenario: Unexpected answer while reading the session
- **GIVEN** Paolo Tan is signed in to the staff console
- **AND** the API answers the staff console's landing data with 500 `INTERNAL_ERROR` and a request id
- **WHEN** he opens the case list
- **THEN** he sees the API's message, the request id labelled "Request id", "Try again" and "Back to cases", without the shell
- **AND** "Try again" reloads the case list's address

### Requirement: Sign out asks for confirmation
Choosing "Sign out" in the shell SHALL open a confirmation titled "Sign out?" that says the user will need to sign in again. Cancel SHALL come first and have focus, and Cancel or Escape SHALL close it and change nothing. Only the "Sign out" confirm SHALL end the session.

#### Scenario: Choosing Sign out opens the confirmation
- **GIVEN** a signed-in user on any console page
- **WHEN** they choose "Sign out"
- **THEN** a confirmation "Sign out?" opens with Cancel first and focused, and they are still signed in

#### Scenario: Cancel keeps the session
- **GIVEN** the "Sign out?" confirmation is open
- **WHEN** the user chooses Cancel, or presses Escape
- **THEN** the confirmation closes, the page is unchanged and the session continues

#### Scenario: Confirming signs out
- **GIVEN** the "Sign out?" confirmation is open
- **WHEN** the user confirms with "Sign out"
- **THEN** the session ends and the sign-in page is shown

#### Scenario: Sign out at phone width
- **GIVEN** a 360 px wide screen with the menu open
- **WHEN** the user chooses "Sign out"
- **THEN** the same confirmation opens, and its buttons are at least 44 px tall
