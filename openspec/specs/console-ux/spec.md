# console-ux Specification

## Purpose

How the staff and admin consoles present feedback, errors, focus, formats, status and navigation on every page, so that each role can see what happened, what comes next and how to recover, at phone and desktop width.

## Requirements

### Requirement: Text meets AA contrast and colour never carries meaning alone
Every text colour and background pair in both consoles SHALL reach a contrast of at least 4.5:1, or 3:1 for text of 18.66 px bold or 24 px and larger. The accent gold `#D88728` SHALL never be used as text or as a focus indicator on white or on the slate page. Text on a gold surface SHALL be ink. A state that a colour shows SHALL also be shown by a label, with an icon or dot.

#### Scenario: Token text pairs pass
- **GIVEN** the consoles' colour tokens
- **WHEN** each text token is measured against each background it is used on (page, card, and each soft tone)
- **THEN** every pair reaches at least 4.5:1

#### Scenario: Gold text uses the darker gold
- **GIVEN** a page that shows accent-coloured text
- **WHEN** the text sits on white or on the slate page
- **THEN** its colour is the gold text colour `#9D5E17`, never `#D88728`
- **AND** it reaches at least 4.5:1 on white, on the slate page and on soft gold

#### Scenario: The main action reads on gold
- **GIVEN** a screen with an accent button such as "Submit application"
- **WHEN** it is shown
- **THEN** its label is ink on gold

### Requirement: Status pills show a tone, a dot or icon and a label
Each case status SHALL be shown as a pill with a dot or icon and its status label, in one of four tones: ok for Auto-approved, Approved, Offer accepted, Booked and Disbursed; warn for Referred for review, Recommended and Booking pending check; bad for Auto-declined, Declined and Booking failed; neutral for Draft and Submitted. A pill SHALL never be styled like a button.

#### Scenario: Approved reads as a state, not a button
- **GIVEN** an APPROVED case
- **WHEN** its case page is shown
- **THEN** the status shows "Approved" with a dot in the ok tone
- **AND** the pill is not a button and does not use the primary or accent button colours

#### Scenario: Each status has its tone
- **GIVEN** a case in each status of the closed set
- **WHEN** its pill is shown
- **THEN** Auto-approved, Approved, Offer accepted, Booked and Disbursed use the ok tone; Referred for review, Recommended and Booking pending check use warn; Auto-declined, Declined and Booking failed use bad; Draft and Submitted use neutral
- **AND** each pill shows its label as text

#### Scenario: A pill stays on one line
- **GIVEN** the case list at 1280 px wide
- **WHEN** a case shows "Booking pending check"
- **THEN** the pill's label does not wrap

### Requirement: Every consequential action ends with a status notice
When a consequential action named in the scenarios succeeds, the console SHALL show one polite `role="status"` notice saying what happened and what comes next, from the case's resulting state. A refused action SHALL add no notice of its own. An earlier notice SHALL stay only while the case is unchanged, and SHALL be removed, never reworded, once it changes. No notice SHALL use `role="alert"`.

#### Scenario: Recommendation sent
- **GIVEN** Paolo Tan confirms a counter-offer on Joel Reyes's REFERRED case
- **WHEN** the case becomes RECOMMENDED
- **THEN** the case page shows the status notice "Recommendation sent. An approver decides next."

#### Scenario: Approval within authority
- **GIVEN** Rina Aquino confirms the approval of Joel Reyes's counter-offer of "120000.00" over 36 months
- **WHEN** the case becomes APPROVED
- **THEN** the case page shows the status notice "Approved ₱120,000.00 over 36 months. The loan officer prepares the offer next."

#### Scenario: Approver declines
- **GIVEN** an approver confirms a decline on a RECOMMENDED case
- **WHEN** the case becomes DECLINED
- **THEN** the case page shows the status notice "Case declined. No further action is needed."

#### Scenario: Return lands on the case list with a notice
- **GIVEN** an approver confirms "Return to loan officer" on a RECOMMENDED case
- **WHEN** the console opens the case list
- **THEN** the case list shows the status notice "Case returned to the loan officer."
- **AND** the case list's heading "Cases" and the "Case list" link are unchanged

#### Scenario: Offer prepared
- **GIVEN** the loan officer prepares the offer on an APPROVED case
- **WHEN** the offer is stored
- **THEN** the case page shows the status notice "Offer prepared. Record the borrower's acceptance next."

#### Scenario: Acceptance recorded
- **GIVEN** the loan officer confirms the borrower's acceptance
- **WHEN** the case becomes OFFER_ACCEPTED
- **THEN** the case page shows the status notice "Acceptance recorded. Loan operations books the loan next."

#### Scenario: Booking submitted
- **GIVEN** Marco Bautista confirms the booking of an OFFER_ACCEPTED case
- **WHEN** the case becomes BOOKING_PENDING_CHECK
- **THEN** the case page shows the status notice "Booking submitted. A loan operations supervisor checks it next."

#### Scenario: Check books and pays out
- **GIVEN** a different supervisor confirms the booking check
- **WHEN** the case becomes DISBURSED with loan account "<account number>"
- **THEN** the case page shows the status notice "Booked as <account number> and paid out."

#### Scenario: Check books but the payout fails
- **GIVEN** the supervisor confirms the booking check and the simulated disbursement fails
- **WHEN** the case stays BOOKED with loan account "<account number>"
- **THEN** the case page shows the status notice "Booked as <account number>. The payout did not go through. See Disbursement."

#### Scenario: Check leaves the booking failed
- **GIVEN** the supervisor confirms the booking check
- **WHEN** the case becomes BOOKING_FAILED
- **THEN** the page shows the existing failure explanation, and the status notice reads "The booking did not go through. See Booking failed."

#### Scenario: A retry that does not succeed is not a success
- **GIVEN** loan operations retries a booking or a payout
- **WHEN** the case stays BOOKING_FAILED or BOOKED
- **THEN** the page shows the existing message "The retry did not succeed. The attempt is listed on this page."
- **AND** no status notice appears

#### Scenario: Payout retry succeeds
- **GIVEN** loan operations confirms a payout retry on a BOOKED case
- **WHEN** the case becomes DISBURSED
- **THEN** the case page shows the status notice "Payout sent. The case is disbursed."

#### Scenario: Refused action shows no notice
- **GIVEN** the API refuses an approval with `CONCURRENT_UPDATE`
- **WHEN** the approver's confirmation is sent
- **THEN** the page shows the existing refusal and its "Reload" control
- **AND** no status notice appears

#### Scenario: A refusal never changes an earlier notice
- **GIVEN** the loan officer prepared the offer and sees "Offer prepared. Record the borrower's acceptance next."
- **WHEN** recording the acceptance is refused
- **THEN** the page shows the refusal, and the refused action adds no notice of its own
- **AND** the earlier notice, still true because the case has not moved, keeps its wording

#### Scenario: A notice never describes a later change by someone else
- **GIVEN** a notice is shown for this user's action
- **WHEN** the case moves on again without a new action by this user, for example after a reload
- **THEN** the notice disappears rather than being reworded

#### Scenario: Notices add no alert
- **GIVEN** a case page before an action
- **WHEN** any notice in this requirement is shown
- **THEN** the number of `role="alert"` elements on the page is the same as before the action

### Requirement: Refusing actions look destructive and their confirmation keeps Cancel first
Decline, Return to loan officer, and any action that refuses or reverses a case SHALL use the destructive button style. Their confirmation's confirm button SHALL also use it. Every confirmation dialog SHALL show Cancel first, in reading order and on screen, at every width, and SHALL put focus on Cancel when it opens.

#### Scenario: Approver's refusing actions
- **GIVEN** an approver on a RECOMMENDED case
- **WHEN** the decision panel is shown
- **THEN** "Decline" and "Return to loan officer" use the destructive style, and "Approve" does not

#### Scenario: Cancel first at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** any confirmation dialog opens
- **THEN** Cancel is the first of the two buttons on screen and in reading order
- **AND** focus is on Cancel

#### Scenario: Cancel first at desktop width
- **GIVEN** a 1280 px wide screen
- **WHEN** the decline confirmation opens
- **THEN** Cancel comes before the destructive confirm button, and focus is on Cancel

### Requirement: Form errors are tied to their fields and announced politely
On the application form and the sign-in form, each invalid field SHALL be marked invalid and SHALL point to its message, which sits next to it. One polite live region SHALL announce how many fields need attention. Field messages SHALL not add a `role="alert"`. The entries SHALL be kept.

#### Scenario: Application form sent with missing fields
- **GIVEN** Paolo Tan is on the new application form
- **WHEN** he presses the submit button with the amount and the tenor empty
- **THEN** the amount and tenor fields are marked invalid, and each is described by its message shown next to it
- **AND** a polite status region says "2 fields need attention."
- **AND** no new `role="alert"` element appears

#### Scenario: Sign-in sent empty
- **GIVEN** the staff console sign-in page
- **WHEN** the form is sent with the email and password empty
- **THEN** the email and password fields are marked invalid, each described by its message
- **AND** a polite status region says "2 fields need attention."

### Requirement: Form controls look and behave the same on every form
Selects, checkboxes, radio groups, text fields and their messages SHALL share one look on the application form and on the case panels: the same border, radius, focus indicator, invalid styling and message placement. Radio groups and fieldsets SHALL fill the width of their card.

#### Scenario: Same invalid select on two forms
- **GIVEN** an invalid select on the application form and an invalid reason select on the recommendation form
- **WHEN** both are shown
- **THEN** both show the same invalid border and their message directly below

#### Scenario: Fieldsets fill their card
- **GIVEN** the recommendation form or the approver's decline form at 1280 px wide
- **WHEN** it is shown
- **THEN** its radio group and fieldset span the full width of their card

### Requirement: Focus is visible on every link and control
Every link, button, field, select, checkbox, radio and summary control in both consoles SHALL show a focus indicator when it receives keyboard focus. The indicator SHALL be at least 2 px thick, offset from the control, and reach 3:1 against the page around it.

#### Scenario: Keyboard focus on a text link
- **GIVEN** the application form shows the duplicate-application refusal with "Open the existing application"
- **WHEN** the link receives keyboard focus
- **THEN** a visible focus indicator surrounds it

#### Scenario: Focus on white and on the slate page
- **GIVEN** a keyboard user
- **WHEN** a button on a white card and a link on the slate page each receive keyboard focus
- **THEN** each indicator reaches at least 3:1 against the colour around it

### Requirement: Dates and money read the same way everywhere
Both consoles SHALL show a calendar date as "29 Nov 2026", and a moment in time as "29 Nov 2026, 7:03 AM (Manila)". Every peso amount SHALL be shown as "₱12,000.00", with the peso sign, thousands separators and two decimals, including amounts inside simulated service results. Money SHALL use tabular figures. Loan account numbers, request keys and timestamps SHALL use a monospaced face.

#### Scenario: One date style on a case
- **GIVEN** a disbursed case
- **WHEN** its case page is shown
- **THEN** the decision date, the offer and schedule dates read like "29 Nov 2026"
- **AND** history entries, service result times and the record time read like "29 Nov 2026, 7:03 AM (Manila)"
- **AND** no date is shown as "2026-11-29"

#### Scenario: Age and score read the same as the decision
- **GIVEN** Joel Reyes's referred case, score 612, whose applicant is <n> years old
- **WHEN** the case page is shown
- **THEN** the header's "Age" reads "<n> years"
- **AND** the decision summary's "Score" reads "612", the same number as the banner's "Score 612, grade C", and an unscored case reads "Not scored" in both places

#### Scenario: Money in service results
- **GIVEN** a case whose simulated credit bureau result has monthly obligations of 12000.00
- **WHEN** the service results are shown
- **THEN** the value reads "₱12,000.00"

### Requirement: Grades show as a badge
Where a risk grade is shown as its own labelled value, it SHALL be a badge with the letter A to E and the accessible name "Grade <letter>". A grade inside a sentence SHALL stay text: the outcome's score line, the approval confirmation, the authority line and the refusal messages SHALL not change.

#### Scenario: Grade badge in the decision summary
- **GIVEN** Joel Reyes's referred case, grade C
- **WHEN** the decision summary is shown
- **THEN** its "Grade" value is a badge "C" named "Grade C"
- **AND** the outcome banner still reads "Score 612, grade C"

#### Scenario: Grades inside sentences stay text
- **GIVEN** Ben Castro is on Joel Reyes's RECOMMENDED case
- **WHEN** he presses "Approve"
- **THEN** the confirmation still reads "Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?"
- **AND** his authority line still reads "Your authority: up to ₱250,000.00 for grades A, B, C"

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
