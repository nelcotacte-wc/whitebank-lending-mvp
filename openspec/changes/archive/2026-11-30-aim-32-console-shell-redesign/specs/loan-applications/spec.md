# Spec Delta

## MODIFIED Requirements

### Requirement: The application form shows what is wrong and where
The staff console SHALL offer the application form to the loan officer only. It SHALL show each field error next to its field using the API's messages, keep what was entered when a submission is refused, and after a successful submission go to the new case page. The form SHALL offer a "Back to cases" link and a "Cancel" control that leave without submitting. The form SHALL say what happens next: a hint under the applicant and the verified income fields and an "After you submit" panel. The form SHALL work at 360 px and 1280 px wide.

#### Scenario: Out-of-limit amount in the form
- **GIVEN** Paolo Tan is on the new application form
- **WHEN** he enters "600000" as the amount and submits
- **THEN** the amount field shows "Amount must be between ₱20,000.00 and ₱500,000.00." and the other values he entered are kept

#### Scenario: Duplicate shown in the form
- **GIVEN** Joel Reyes has an open application APP-1002
- **WHEN** Paolo Tan submits a new application for Joel Reyes in the form
- **THEN** the form shows "Joel Reyes already has an open Personal loan application (APP-1002)." with a link to APP-1002

#### Scenario: Other roles do not get the form
- **GIVEN** Rina Aquino is signed in to the staff console
- **WHEN** she opens the new application page
- **THEN** she sees the "not allowed" view naming her role and no form

#### Scenario: Form at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Paolo Tan opens the new application form
- **THEN** every field, the three consents and "Submit application" are usable without horizontal scrolling

#### Scenario: The form says what happens next
- **GIVEN** Paolo Tan is on the new application form
- **WHEN** it is shown
- **THEN** the applicant field says "Seeded synthetic applicants only.", the verified income field says "Optional. Used to check the declared figure.", and an "After you submit" panel lists the three steps and notes that the bureau and KYC/AML answers are simulated

#### Scenario: The applicant is chosen from a styled list
- **GIVEN** Paolo Tan is on the new application form
- **WHEN** he opens the Applicant field with the mouse or the keyboard
- **THEN** a list opens with one option per seeded applicant, each reading "Name (SYN-nnnn)", the arrow keys move through it, Enter chooses one, and Escape closes it without changing the choice
- **AND** the chosen applicant is shown in the field, the field keeps its label, its error message and its required state, and submitting sends the chosen applicant

#### Scenario: Back to the case list
- **GIVEN** Paolo Tan is on the new application form, with some values entered
- **WHEN** he chooses "Back to cases"
- **THEN** the case list opens and no application is created

#### Scenario: Cancel leaves without submitting
- **GIVEN** Paolo Tan is on the new application form, with some values entered
- **WHEN** he chooses "Cancel"
- **THEN** the case list opens and no application is created

#### Scenario: Way back at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Paolo Tan opens the new application form
- **THEN** "Back to cases" and "Cancel" are each at least 44 px tall

### Requirement: The case page shows the whole case clearly
The case page SHALL show the reference, the applicant (name, customer reference, age), the product version, amount and tenor in pesos to the centavo, declared and verified income, the status label, the consents, the decision summary and the history. Approved, referred and declined outcomes SHALL each read clearly. The page SHALL work at 360 px and 1280 px wide.

#### Scenario: Referred case page
- **GIVEN** Joel Reyes's application is REFERRED
- **WHEN** Paolo Tan opens its case page
- **THEN** he sees "Referred for review", "₱200,000.00 over 24 months", the reasons for the referral and the history

#### Scenario: Case page at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** a case page is opened
- **THEN** the outcome, amounts, reasons and history are readable without horizontal scrolling

#### Scenario: Landing page leads to the cases
- **WHEN** a signed-in staff user opens the staff console's root address, which opens the case list
- **THEN** "Case list" is a working link, and for the loan officer "New application" is a working link as well
