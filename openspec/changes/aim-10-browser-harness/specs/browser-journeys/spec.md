# Spec Delta: browser-journeys

## Purpose

Proves the staff journeys work in a real browser against the running local stack, at desktop and phone width, with evidence kept when a journey fails. It grows as later slices add the referral, booking and failure journeys.

## ADDED Requirements

### Requirement: Browser journeys run at desktop and phone width against the local stack
The browser journey suite SHALL run headless in Chromium. Every journey SHALL run at desktop width (1280 × 800) and phone width (360 × 800) unless a requirement below says otherwise. The suite SHALL NOT start, stop or reset the stack itself.

#### Scenario: Suite passes on a freshly seeded stack
- **GIVEN** the Compose stack was started on an empty volume and reports every service healthy
- **WHEN** the browser journey suite runs
- **THEN** every journey runs at both widths, unless a requirement below says otherwise
- **AND** the run ends with exit status 0

### Requirement: Browser journeys reach only a running local stack
The suite SHALL reach only the staff console, the admin console and the API's health check, all on the loopback address. Before it opens any page, it SHALL refuse any of these addresses whose host is not loopback. If the API's health check or a console does not answer, it SHALL stop before any journey runs, with a message that says how to start the stack.

#### Scenario: Console not running
- **GIVEN** nothing answers on the staff console's address, or on the API's health check
- **WHEN** the browser journey suite runs
- **THEN** it stops before any journey with a message naming the address that did not answer and the command that starts the e2e stack
- **AND** the run ends with a non-zero exit status

#### Scenario: Non-loopback console address refused
- **GIVEN** the staff console, admin console or API address is set to a host other than localhost, 127.0.0.1 or [::1]
- **WHEN** the browser journey suite runs
- **THEN** it stops before opening any page, with a message that only the local stack may be tested

### Requirement: Browser journeys need a freshly seeded stack
Before any journey runs, the suite SHALL check that the stack holds no applications. If it holds any, the suite SHALL stop without running a journey and without changing anything, with a message naming the command that resets the e2e stack. The journeys rely on this because an open application blocks a second one for the same applicant.

#### Scenario: Stack holds applications from an earlier run
- **GIVEN** the stack already holds an application
- **WHEN** the browser journey suite runs
- **THEN** it stops before any journey with a message that the stack must be freshly seeded, naming the reset command
- **AND** no application is created

### Requirement: Failure evidence is kept, without the password
For a failing journey, the suite SHALL keep a screenshot and a trace. For a passing journey it SHALL keep neither, unless key-step screenshots were requested for that run. Steps that type a password SHALL NOT be traced. No kept file (trace, screenshot, error context, JSON or HTML report) SHALL contain the demo password. Kept evidence SHALL be written only to folders the repository ignores.

#### Scenario: Failing journey keeps a trace and a screenshot
- **GIVEN** a journey whose assertion fails
- **WHEN** the suite runs it
- **THEN** a screenshot and a trace for that journey are kept in the ignored test output folder, and the report names them
- **AND** passing journeys in the same run keep neither

#### Scenario: Kept evidence holds no password
- **GIVEN** a run in which a sign-in journey fails after the password was typed, and a full journey run that includes signing in
- **WHEN** every file each run kept is searched: traces, screenshots, error context, and the JSON and HTML reports
- **THEN** the demo password appears in none of them
- **AND** the failed sign-in journey kept a screenshot and no trace

### Requirement: Key-step screenshots are kept only on request
The suite SHALL keep screenshots of the key steps of passing journeys only when they are requested for that run. They SHALL go to an ignored evidence folder, each named after its step. None SHALL show a page while a typed password is on it.

#### Scenario: Key-step screenshots only on request
- **GIVEN** a journey that takes key-step screenshots
- **WHEN** it passes in a run that did not request them
- **THEN** no key-step screenshot is kept
- **AND** when the same journey passes in a run that requested them, its named key-step screenshots are kept in the ignored evidence folder

### Requirement: Each seeded role signs in and lands on its console in the browser
Each seeded staff user SHALL be able to sign in, in the browser, to the console their role uses. They SHALL land on that console's landing page, which shows their name, their role and "Sign out" without horizontal scrolling. Signing out SHALL return them to the sign-in page. The sign-out journey SHALL run at desktop width only, to keep each account under its sign-in limit.

#### Scenario: Staff roles land on the staff console
- **GIVEN** the staff console sign-in page
- **WHEN** each of these users signs in to the staff console with the demo password
- **THEN** each lands on the staff console landing page showing their name, their role and "Sign out", with these links:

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
- **THEN** he lands on the admin console landing page showing "Leo Santiago", "Tenant administrator" and "Sign out"

#### Scenario: Landing page fits at phone width
- **GIVEN** a 360 px wide browser
- **WHEN** a seeded user who is already signed in opens their console's landing page
- **THEN** the name, the role and "Sign out" are visible and the page does not scroll horizontally

#### Scenario: Sign out
- **GIVEN** a 1280 px wide browser
- **AND** Ben Castro has signed in to the staff console
- **WHEN** he chooses "Sign out"
- **THEN** he is on the staff console sign-in page
- **AND** opening the landing page again shows the sign-in page

### Requirement: Signing in to the wrong console is refused in the browser
A seeded user who signs in to a console their role does not use SHALL stay on that console's sign-in page. They SHALL see a message pointing them to the right console, and no session SHALL start. These journeys SHALL run at desktop width only, to keep each account under its sign-in limit.

#### Scenario: Loan officer at the admin console
- **GIVEN** the admin console sign-in page
- **WHEN** Paolo Tan signs in to the admin console with the demo password
- **THEN** the admin sign-in page shows a message pointing him to the staff console
- **AND** opening the admin console landing page still shows the sign-in page

#### Scenario: Tenant administrator at the staff console
- **GIVEN** the staff console sign-in page
- **WHEN** Leo Santiago signs in to the staff console with the demo password
- **THEN** the staff sign-in page shows a message pointing him to the admin console
- **AND** opening the staff console landing page still shows the sign-in page

### Requirement: A loan officer captures and submits an application in the browser
In the browser, the loan officer SHALL be able to fill in the new application form for a seeded applicant and submit it, landing on the new case's page. A refused submission SHALL show the message at the field, keep what was entered and create no application. The form SHALL be usable at phone width.

#### Scenario: Submit lands on the new case page
- **GIVEN** Paolo Tan is on the new application form
- **WHEN** he chooses Ramon Cruz, enters 100000.00 over 12 months with declared and verified income 70000.00, gives the three consents and chooses "Submit application"
- **THEN** he lands on a case page showing a reference starting "APP-", "Ramon Cruz" and "₱100,000.00 over 12 months"

#### Scenario: Amount outside the product limits
- **GIVEN** Paolo Tan has filled in the form for Ramon Cruz
- **WHEN** he enters 600000 as the amount and submits
- **THEN** the amount field shows "Amount must be between ₱20,000.00 and ₱500,000.00."
- **AND** the other values he entered are still in the form
- **AND** the case list has no more applications than before

#### Scenario: Form fits at phone width
- **GIVEN** a 360 px wide browser
- **WHEN** Paolo Tan opens the new application form
- **THEN** every field, the three consents and "Submit application" can be used and the page does not scroll horizontally

### Requirement: Each automated outcome reads clearly in the browser
After submission, the case page SHALL show the automated outcome as a banner ("Auto-approved", "Referred for review" or "Auto-declined"), with the score and grade or "Not scored", and the reasons in staff wording. The journeys SHALL use seeded applicants whose simulated results produce each outcome. Each width SHALL use its own applicants for the outcomes that leave an application open, so both widths run on one freshly seeded stack.

#### Scenario: Each outcome at desktop width
- **GIVEN** a 1280 px wide browser
- **WHEN** Paolo Tan submits each application below, with the three consents
- **THEN** its case page shows:

| Applicant | Amount / tenor | Declared / verified income | Banner | Score and grade | Reasons |
|---|---|---|---|---|---|
| Maria Santos | 150000.00 / 24 | 85000.00 / 85000.00 | Auto-approved | 742, A | none |
| Joel Reyes | 200000.00 / 24 | 40000.00 / 40000.00 | Referred for review | 612, C | "Thin credit bureau file: 1 trade line." and "Score 612 is in the referral band (600–699)." |
| Ramon Cruz | 100000.00 / 12 | 70000.00 / 70000.00 | Auto-declined | Not scored | "Possible match on the simulated sanctions list." |

#### Scenario: Each outcome at phone width
- **GIVEN** a 360 px wide browser
- **WHEN** Paolo Tan submits each application below, with the three consents
- **THEN** its case page shows the following, and the page does not scroll horizontally:

| Applicant | Amount / tenor | Declared / verified income | Banner | Score and grade | Reasons |
|---|---|---|---|---|---|
| Rafael Gomez | 250000.00 / 36 | 120000.00 / 120000.00 | Auto-approved | 722, B | none |
| Liza Navarro | 180000.00 / 24 | 60000.00 / 50000.00 | Referred for review | 732, B | one starting "Declared income ₱60,000.00 differs from verified income ₱50,000.00" |
| Ramon Cruz | 100000.00 / 12 | 70000.00 / 70000.00 | Auto-declined | Not scored | "Possible match on the simulated sanctions list." |

### Requirement: The decision record shows simulated results and replays in the browser
The case page's decision record SHALL show the rule results, the score breakdown, the recommended terms, the versions used, and each service result labelled "Simulated". The outcome SHALL say it was decided using simulated results. The replay check SHALL report its result on the page. The record SHALL be readable at phone width.

#### Scenario: Decision record with simulated labels
- **GIVEN** a scored case created in the browser (Maria Santos at desktop width, Rafael Gomez at phone width)
- **WHEN** Paolo Tan opens its case page
- **THEN** the decision record shows "Rule results", "Score breakdown", "Recommended terms", "Versions used" and "Service results"
- **AND** the credit bureau result and the KYC/AML result are each labelled "Simulated"
- **AND** the outcome reads "Decided using simulated bureau and screening results."

#### Scenario: Replay check matches
- **GIVEN** a case created in the browser
- **WHEN** Paolo Tan chooses "Run replay check" on its case page
- **THEN** the page shows "Replay matches the stored decision" with the versions the replay used

#### Scenario: Decision record at phone width
- **GIVEN** a 360 px wide browser and a scored case
- **WHEN** its case page is opened
- **THEN** the outcome, amounts, reasons, decision record and history are readable and the page does not scroll horizontally

### Requirement: Unauthorized actions are refused in the browser, from the UI and by direct navigation
The consoles SHALL offer no control for an action the user's role may not take. Opening that action's page, or a case outside the role's view, by its address SHALL show the "not allowed" view. That view names the user's role and shows none of the page's data. A browser with no session that opens a console page SHALL be shown the sign-in page.

#### Scenario: Approver has no way to start an application
- **GIVEN** Rina Aquino is signed in to the staff console
- **WHEN** she views the landing page and the case list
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

#### Scenario: Signed-out browser opens a console page
- **GIVEN** no one is signed in to the staff console in this browser
- **WHEN** the case list is opened by its address
- **THEN** the staff console sign-in page is shown

### Requirement: Submitting twice in the browser creates one application
A double click on "Submit application" SHALL create exactly one application and land on its page. Submitting a new application for an applicant who already has an open one SHALL show the duplicate message with a link to the open case, and SHALL create nothing. The second journey SHALL run at desktop width only, because it leaves an application open.

#### Scenario: Double click on submit
- **GIVEN** Paolo Tan has filled in a valid form for Ramon Cruz
- **WHEN** he double-clicks "Submit application"
- **THEN** he lands on one new case page
- **AND** the case list shows exactly one more Ramon Cruz application than before

#### Scenario: Second application for an applicant with an open one
- **GIVEN** a 1280 px wide browser
- **AND** Paolo Tan has submitted Nico Villareal's application (150000.00 / 24, income 50000.00 / 50000.00) and it is REFERRED
- **WHEN** he submits another application for Nico Villareal
- **THEN** the form shows "Nico Villareal already has an open Personal loan application (APP-…)." with the open case's reference and the link "Open the existing application"
- **AND** following the link opens that case
- **AND** the case list still shows one Nico Villareal application
