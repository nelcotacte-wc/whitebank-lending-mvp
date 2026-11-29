# Spec Delta: console-ux

## Purpose

How the staff and admin consoles present feedback, errors, focus, formats, status and navigation on every page, so that each role can see what happened, what comes next and how to recover, at phone and desktop width.

## ADDED Requirements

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
- **GIVEN** Rina Aquino is on Joel Reyes's RECOMMENDED case
- **WHEN** she presses "Approve"
- **THEN** the confirmation still reads "Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?"
- **AND** her authority line still reads "Your authority: up to ₱250,000.00 for grades A, B, C"

### Requirement: The case page is navigable
The case page SHALL start with links to the sections present: Decision, Review, Offer, Booking, Loan account and History. Rule results SHALL list Fail and Warning rows before Pass rows, with every rule still shown. The schedule SHALL sit in a scrollable area that a keyboard can reach, with every line still present. Nothing SHALL be hidden behind a control. Every heading the browser journeys use SHALL stay.

#### Scenario: Section links jump to their sections
- **GIVEN** a disbursed case at 1280 px wide
- **WHEN** the user follows "Loan account" in the section links
- **THEN** the page moves to the loan account section and focus can continue from there

#### Scenario: Only present sections are linked
- **GIVEN** an AUTO_DECLINED case
- **WHEN** its case page is shown
- **THEN** the section links list Decision and History, and no Offer, Booking or Loan account link

#### Scenario: Failing rules first, all rules shown
- **GIVEN** Joel Reyes's referred case, with Warning rules and Pass rules
- **WHEN** the rule results are shown
- **THEN** every Warning row comes before every Pass row
- **AND** all 12 rules are shown under the "Rule results" heading, with no control needed to see them

#### Scenario: Schedule in a scrollable area
- **GIVEN** a disbursed case with a 36-month schedule, at 360 px or 1280 px wide
- **WHEN** the loan account section is shown
- **THEN** all 36 schedule lines are present, inside an area that scrolls on its own and can be scrolled from the keyboard
- **AND** the area has an accessible name
- **AND** at desktop width the table's header row stays visible while it scrolls; at phone width, where each line is a card that carries its own labels, every line is labelled without a header row

#### Scenario: Shorter page
- **GIVEN** the F2 case after disbursement, at 1280 px wide
- **WHEN** its case page first loads
- **THEN** the page is shorter than before this change, with the same sections present

### Requirement: Error pages offer a way back
In the staff console, a signed-in user refused a page SHALL see the "not allowed" view with a "Back to cases" link, not "Back to sign-in". A case address that does not exist SHALL show "Case not found" with "Back to cases", not "Something went wrong" with "Try again". Other unexpected errors keep "Try again".

#### Scenario: Refused case has a way back
- **GIVEN** Rina Aquino is signed in and opens a case outside her view by its address
- **WHEN** the "not allowed" view is shown
- **THEN** it offers "Back to cases", which opens the case list

#### Scenario: Unknown case
- **GIVEN** Paolo Tan is signed in
- **WHEN** he opens the address of a case that does not exist
- **THEN** the page's heading is "Case not found", with the API's explanation and a "Back to cases" link
- **AND** there is no "Try again" link

### Requirement: Lists fit at desktop width and links are easy to tap at phone width
At 768 px to 1280 px wide, the case list and the booking exceptions list SHALL not break a case reference across lines. At 360 px wide, text links that open a case, and every "Back to …" link, SHALL have a tappable height of at least 44 px. Both consoles SHALL show the same empty-list and loading presentation.

#### Scenario: Case reference stays whole
- **GIVEN** the case list at 1280 px wide and at 900 px wide
- **WHEN** it shows case "APP-1008"
- **THEN** "APP-1008" is on one line

#### Scenario: Tap targets at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** the case list and the case page are shown
- **THEN** each case reference link and each "Back to …" link is at least 44 px tall

#### Scenario: Badge and back link do not touch
- **GIVEN** a page that shows the "Prototype" badge next to a "Back to …" link, at 1280 px wide
- **WHEN** it is shown
- **THEN** there is a visible gap of at least 8 px between the badge and the link

#### Scenario: Same empty state in both lists
- **GIVEN** an empty case list and an empty booking exceptions list
- **WHEN** each is shown
- **THEN** each shows its existing empty-list text in a `role="status"` element, with the same presentation in both

#### Scenario: Same loading view in both consoles
- **GIVEN** a slow API response
- **WHEN** a console page is loading in the staff console and in the admin console
- **THEN** each shows the same "Loading…" text in a polite status region, with the same look

### Requirement: The console shell lists only the pages a role can use
Both consoles SHALL show a sidebar that lists only the pages that exist for the signed-in role. The sidebar SHALL replace the header links, and SHALL leave out any link the page's own content already shows (such as the landing page's "Available now" list), so no link name appears twice. Below 860 px it SHALL be a drawer opened by a menu button. It SHALL show no search, notifications, counts or simulation control.

#### Scenario: Loan officer's sidebar on a case page
- **GIVEN** Paolo Tan is signed in at 1280 px wide
- **WHEN** a case page is shown
- **THEN** the sidebar shows "Case list" and "New application", each exactly once on the page
- **AND** the page's h1 is unchanged

#### Scenario: Landing page keeps its own list
- **GIVEN** Paolo Tan is signed in
- **WHEN** the staff console landing page is shown
- **THEN** the "Available now" list still links "Case list" and "New application"
- **AND** the sidebar repeats neither, so each name is one link on the page

#### Scenario: Approver's sidebar
- **GIVEN** Rina Aquino is signed in
- **WHEN** a case page is shown
- **THEN** the sidebar shows "Case list" and no "New application"

#### Scenario: Drawer at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** the user presses the menu button
- **THEN** the drawer opens with the same links, and Escape closes it and returns focus to the menu button

#### Scenario: No fake features
- **GIVEN** any signed-in user
- **WHEN** either console's shell is shown
- **THEN** it has no search field, notification bell, count badges or simulation button
