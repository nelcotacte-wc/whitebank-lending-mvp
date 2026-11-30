# Spec Delta

## MODIFIED Requirements

### Requirement: Error pages offer a way back
In the staff console, a signed-in user refused a page SHALL see the "not allowed" view with a "Back to cases" link, not "Back to sign-in". When the API refuses the session itself for this console with 403 (for example a tenant administrator's session presented to the staff console), the "not allowed" view SHALL show without the shell, with "Back to sign-in". A browser with no session never reaches either view: it is taken to the sign-in page, as role-access requires, and a session the API answers with 401 also ends at the sign-in page. A case address that does not exist SHALL show "Case not found" with "Back to cases", not "Something went wrong" with "Try again". Other unexpected errors keep "Try again" and also offer "Back to cases". An address that has no page at all is covered by the console-shell capability.

#### Scenario: Refused case has a way back
- **GIVEN** Rina Aquino is signed in and opens a case outside her view by its address
- **WHEN** the "not allowed" view is shown
- **THEN** it offers "Back to cases", which opens the case list

#### Scenario: Unknown case
- **GIVEN** Paolo Tan is signed in
- **WHEN** he opens the address of a case that does not exist
- **THEN** the page's heading is "Case not found", with the API's explanation and a "Back to cases" link
- **AND** there is no "Try again" link

#### Scenario: Session refused for this console
- **GIVEN** a browser whose session the API refuses for the staff console with 403 `ROLE_NOT_ALLOWED`, such as a tenant administrator's session
- **WHEN** it opens a staff console page
- **THEN** the "not allowed" view is shown without the shell, with a "Back to sign-in" link and no "Back to cases" link

#### Scenario: Unexpected error has two ways forward
- **GIVEN** Paolo Tan is signed in and the page fails to load
- **WHEN** the error view is shown
- **THEN** it shows "Something went wrong", the request id when the server supplied one, and both "Try again" and "Back to cases"

### Requirement: Lists fit at desktop width and links are easy to tap at phone width
At 768 px to 1280 px wide, the case list and the booking exceptions list SHALL not break a case reference across lines. At 360 px wide, text links that open a case, and every "Back to …" link, SHALL have a tappable height of at least 44 px. The "Prototype: services are simulated" label SHALL sit in the shell, not in a page's own header, so it is never placed beside a page's "Back to …" link. Both consoles SHALL show the same empty-list and loading presentation. A loading page SHALL keep the layout of the page it stands in for: the case list, the case page, or the admin console's Simulated services page. The case list and the booking exceptions list SHALL show as cards below 1024 px wide, where a table would not fit beside the side panel, and as a table from 1024 px.

#### Scenario: Case reference stays whole
- **GIVEN** the case list at 1280 px wide and at 900 px wide
- **WHEN** it shows case "APP-1008"
- **THEN** "APP-1008" is on one line

#### Scenario: Tap targets at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** the case list and the case page are shown
- **THEN** each case reference link and each "Back to …" link is at least 44 px tall

#### Scenario: Badge and back link do not touch
- **GIVEN** the case list, the new application form and a case page, each at 1280 px and at 360 px wide
- **WHEN** each is shown
- **THEN** "Prototype: services are simulated" appears once on the page, in the shell and outside the main region, so it is never beside a "Back to …" link in the page

#### Scenario: Cards below 1024 px, table from 1024 px
- **GIVEN** the case list beside the side panel
- **WHEN** it is shown at 768 px, at 900 px, at 1024 px and at 1280 px wide
- **THEN** at 768 px and 900 px it shows one card per case with every field, and no part of it is cut off or needs sideways scrolling
- **AND** at 1024 px and 1280 px it shows a table whose last column is fully inside the page

#### Scenario: Same empty state in both lists
- **GIVEN** an empty case list and an empty booking exceptions list
- **WHEN** each is shown
- **THEN** each shows its existing empty-list text in a `role="status"` element, with the same presentation in both

#### Scenario: Same loading view in both consoles
- **GIVEN** a slow API response
- **WHEN** a console page is loading in the staff console and in the admin console
- **THEN** each shows the same "Loading…" text in a polite status region, and the same placeholder style in the shape of the page it stands in for

#### Scenario: Loading keeps the list layout
- **GIVEN** a slow API response for the case list
- **WHEN** the list is loading
- **THEN** the page shows the shell, the page header and placeholder rows where the list will be, and the list replaces them without the header moving

#### Scenario: Loading keeps the case page layout
- **GIVEN** a slow API response for a case
- **WHEN** the case page is loading
- **THEN** the page shows the shell and placeholders in the places of the case header and its panels, and the case replaces them without the shell moving

#### Scenario: Loading keeps the Simulated services layout
- **GIVEN** a slow API response for the admin console's Simulated services page
- **WHEN** the page is loading
- **THEN** the page shows the shell, the page header and placeholder cards where the service cards will be, and the cards replace them without the header moving

## ADDED Requirements

### Requirement: Back links show an arrow
Every "Back to …" link SHALL show a leading arrow, and the arrow SHALL NOT be part of the link's accessible name.

#### Scenario: Back to cases has an arrow
- **GIVEN** the case page or the New application page
- **WHEN** it is shown
- **THEN** the "Back to cases" link shows a leading arrow, and its accessible name is "Back to cases"

### Requirement: The Simulated services page says what the controls are for
The admin console's Simulated services page SHALL say, below the page header and after any warning, above the services, and whether or not the controls are on, that these are simulation controls for demos and testing only and are turned off in production, naming the setting `SIM_CONTROLS_ENABLED`.

#### Scenario: The intro is shown with the controls on
- **GIVEN** Leo Santiago opens the Simulated services page and the simulation controls are on
- **WHEN** the page is shown
- **THEN** a line above the service cards says these are simulation controls for demos and testing only, turned off in production, with `SIM_CONTROLS_ENABLED`

#### Scenario: The intro is shown with the controls off
- **GIVEN** the simulation controls are off in this environment
- **WHEN** Leo Santiago opens the page
- **THEN** the same line is shown above "Simulation controls are off in this environment."

#### Scenario: The intro is not an alert
- **GIVEN** the Simulated services page
- **WHEN** it is shown
- **THEN** the line is plain text, not in a `role="alert"` or `role="status"` element

