# loan-applications Specification

## Purpose
Lets a loan officer capture and submit a personal loan application for a seeded applicant, with validated input, recorded consents, idempotent submission and no duplicate open applications, and lets each staff role find and open only the cases it may see.

## Requirements

### Requirement: A loan officer submits an application for a seeded applicant
The system SHALL let a loan officer submit an application for a seeded applicant against the current personal loan version, giving an amount, a tenor in months, declared monthly income, verified monthly income and the three consents. A valid submission SHALL create the case with a reference of the form "APP-" plus digits, run the automated decision, and answer 201 with the case. The case SHALL be kept, so it reads the same after a page reload or an API restart.

#### Scenario: Maria Santos's application is submitted
- **GIVEN** Paolo Tan is signed in to the staff console
- **WHEN** he submits an application for Maria Santos for "150000.00" over 24 months, declared monthly income "85000.00", verified monthly income "85000.00", with all three consents and a new idempotency key
- **THEN** the response is 201 with a case reference starting "APP-", status AUTO_APPROVED, and the amounts as the decimal strings he sent

#### Scenario: Case survives a reload
- **GIVEN** Maria Santos's application has been submitted
- **WHEN** Paolo Tan reloads its case page, and again after the API restarts
- **THEN** the page shows the same reference, amounts, status, decision and history each time

#### Scenario: The case pins the versions it was decided with
- **WHEN** any application is submitted
- **THEN** the case names the product version (personal loan v1), the rule set version (v1) and the scorecard version (v1) it was decided with

#### Scenario: Only a loan officer can submit
- **GIVEN** Rina Aquino (approver), Marco Bautista (loan operations) and Ella Reyes (loan operations supervisor) each have a staff console session
- **WHEN** each submits a valid application
- **THEN** each gets 403 with code `ROLE_NOT_ALLOWED` and no application is created

### Requirement: Amount and tenor must be within the product's limits
The system SHALL refuse a submission whose amount or tenor falls outside the limits of the product version it is made against, with 422 `VALIDATION_FAILED` and a field error, and SHALL create nothing. Limits come from the stored product version, not from the console. Amounts SHALL be decimal strings with at most two decimal places.

#### Scenario: Amount below the minimum
- **WHEN** an application for "19999.99" is submitted
- **THEN** the response is 422 with code `VALIDATION_FAILED` and a field error for "amount" reading "Amount must be between ₱20,000.00 and ₱500,000.00."
- **AND** no application is created

#### Scenario: Amount above the maximum
- **WHEN** an application for "500000.01" is submitted
- **THEN** the response is 422 with a field error for "amount"

#### Scenario: Amounts on the limits are accepted
- **WHEN** applications for "20000.00" and for "500000.00" are submitted for two different applicants with otherwise valid input
- **THEN** neither is refused for its amount

#### Scenario: Tenor outside 6 to 36 months
- **WHEN** an application with a tenor of 5 months, or of 37 months, is submitted
- **THEN** the response is 422 with a field error for "tenorMonths" reading "Tenor must be 6 to 36 months."

#### Scenario: Amount sent as a number or with three decimals
- **WHEN** an application's amount is sent as the JSON number 150000, or as "150000.005"
- **THEN** the response is 422 with a field error for "amount"

### Requirement: Incomplete or unexpected input is refused
The system SHALL refuse a submission that is missing the applicant, amount, tenor, declared monthly income or verified monthly income, names an applicant that does not exist for the tenant, gives an income that is not a positive decimal string of at most ₱10,000,000.00, or contains a field the endpoint does not accept. It SHALL answer 422 `VALIDATION_FAILED` with one field error per problem and create nothing.

#### Scenario: Missing declared income
- **WHEN** an application without declared monthly income is submitted
- **THEN** the response is 422 with a field error for "declaredMonthlyIncome" reading "Enter declared monthly income."

#### Scenario: Unknown applicant
- **WHEN** an application names an applicant id that is not a seeded applicant
- **THEN** the response is 422 with a field error for "applicantId"

#### Scenario: Zero verified income
- **WHEN** an application gives verified monthly income "0.00"
- **THEN** the response is 422 with a field error for "verifiedMonthlyIncome"

#### Scenario: Client tries to set the status
- **WHEN** an application includes an extra field "status" with value "AUTO_APPROVED"
- **THEN** the response is 422 with a field error for "status" and no application is created

### Requirement: Three consents are required and recorded
The system SHALL refuse a submission unless all three consents (credit bureau check, data processing under the Data Privacy Act, and terms and conditions) are given, with 422 `VALIDATION_FAILED`. For an accepted submission it SHALL record each consent with its consent text version, the time, the channel "branch-assisted" and the loan officer who recorded it on the applicant's behalf.

#### Scenario: One consent missing
- **WHEN** an application is submitted with the data processing consent not given
- **THEN** the response is 422 with a field error for "consents" reading "All three consents are required before submitting."
- **AND** no application is created

#### Scenario: Consents are recorded
- **WHEN** Maria Santos's application is submitted with all three consents
- **THEN** her case shows three consents, each with its text version, the time, channel "branch-assisted" and "Recorded by Paolo Tan"

### Requirement: Submitting is idempotent
Every submission SHALL carry an `Idempotency-Key` header holding a UUID, or be refused with 422 `VALIDATION_FAILED`. A repeat with the same key and the same body SHALL return the original case with 200 and create nothing. A repeat with the same key and a different body, or from a different user, SHALL be refused with 409 `IDEMPOTENCY_KEY_REUSED`. The database SHALL hold at most one application per key.

#### Scenario: Missing idempotency key
- **WHEN** a valid application is submitted without an `Idempotency-Key` header, or with a value that is not a UUID
- **THEN** the response is 422 with a field error for "Idempotency-Key" and no application is created

#### Scenario: Same request sent twice
- **GIVEN** Maria Santos's application was submitted with key K and created case APP-1001
- **WHEN** the same request with key K is sent again
- **THEN** the response is 200 with case APP-1001 and the same decision
- **AND** there is still exactly one application, one decision record and three history entries for it

#### Scenario: Same key, different request
- **GIVEN** an application was submitted with key K for "150000.00"
- **WHEN** a request with key K for "160000.00" is sent
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED` and nothing changes

#### Scenario: Same key sent twice at the same time
- **WHEN** two identical submissions with the same new key arrive at the same time
- **THEN** exactly one application is created, and both responses name the same case

#### Scenario: Double-click on Submit
- **GIVEN** Paolo Tan has filled in the application form
- **WHEN** he presses "Submit application" twice quickly
- **THEN** exactly one case is created and he lands on its case page

### Requirement: An applicant cannot have two open applications for the same product
The system SHALL refuse a new application for an applicant who already has an open application for the same product, with 409 `DUPLICATE_OPEN_APPLICATION` and a detail naming the applicant and the open case's reference. An application is open unless it is AUTO_DECLINED, DECLINED, BOOKED or DISBURSED. The database SHALL enforce this as well, so concurrent submissions cannot both succeed.

#### Scenario: Second application while one is open
- **GIVEN** Joel Reyes has a REFERRED personal loan application APP-1002
- **WHEN** Paolo Tan submits another personal loan application for Joel Reyes with a new key
- **THEN** the response is 409 with code `DUPLICATE_OPEN_APPLICATION` and the detail "Joel Reyes already has an open Personal loan application (APP-1002)."
- **AND** no application is created

#### Scenario: New application after an auto-decline
- **GIVEN** Ramon Cruz's only personal loan application is AUTO_DECLINED
- **WHEN** Paolo Tan submits a new one for him
- **THEN** it is accepted and decided

#### Scenario: Two applications for one applicant at the same time
- **WHEN** two valid applications for Nico Villareal with different keys arrive at the same time
- **THEN** exactly one is created and the other gets 409 with code `DUPLICATE_OPEN_APPLICATION`

### Requirement: The loan officer gets the form's choices from the API
The system SHALL give the loan officer the seeded applicants (name and customer reference) and the current personal loan version's amount and tenor limits for the application form. Other roles SHALL be refused with 403 `ROLE_NOT_ALLOWED`.

#### Scenario: Form choices for the loan officer
- **WHEN** Paolo Tan requests the application form's choices
- **THEN** he gets the six seeded applicants with their "SYN-" references, and personal loan v1 with minimum "20000.00", maximum "500000.00", tenor 6 to 36 months

#### Scenario: Approver cannot load the form's choices
- **WHEN** Rina Aquino requests the application form's choices
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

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

### Requirement: Each role sees only the cases its role may see
The case list and case page SHALL show a user only the applications whose status is in their role's view, enforced by the API for the list and for each case. In this release the views are: loan officer, every status; approver, RECOMMENDED, APPROVED, DECLINED; loan operations and loan operations supervisor, OFFER_ACCEPTED, BOOKING_PENDING_CHECK, BOOKING_FAILED, BOOKED, DISBURSED.

#### Scenario: Loan officer's case list
- **GIVEN** applications for Maria Santos (AUTO_APPROVED), Joel Reyes (REFERRED) and Ramon Cruz (AUTO_DECLINED)
- **WHEN** Paolo Tan opens the case list
- **THEN** all three are listed, newest first, each with reference, applicant, amount and tenor, status label, grade and the first reason

#### Scenario: Approver's case list has nothing to act on yet
- **GIVEN** the same three applications
- **WHEN** Rina Aquino opens the case list
- **THEN** the list is empty and explains that cases reach approvers once a loan officer recommends them

#### Scenario: Approver opens a case outside her view
- **GIVEN** Joel Reyes's application is REFERRED
- **WHEN** Rina Aquino requests that case
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED` and contains none of the case's data
- **AND** in the console she sees the "not allowed" view naming her role

#### Scenario: Unknown or malformed case id
- **WHEN** Paolo Tan requests a case with a well-formed id that does not exist
- **THEN** the response is 404 with code `NOT_FOUND`
- **AND** a request with an id that is not a UUID gets 422 with code `VALIDATION_FAILED`

#### Scenario: Tenant administrator cannot list cases
- **WHEN** Leo Santiago, with an admin console session, requests the case list
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

### Requirement: The case page shows the whole case clearly
The case page SHALL show the reference, the applicant (name, customer reference, age), the product version, amount and tenor in pesos to the centavo, declared and verified income, the status label, the consents, the decision summary and the history, across its four tabs. Approved, referred and declined outcomes SHALL each read clearly. The page SHALL work at 360 px and 1280 px wide.

#### Scenario: Referred case page
- **GIVEN** Joel Reyes's application is REFERRED
- **WHEN** Paolo Tan opens its case page
- **THEN** the Overview shows "Referred for review" and "₱200,000.00 over 24 months"
- **AND** the Decision tab shows the reasons for the referral and the History tab shows the history

#### Scenario: Case page at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** a case page is opened and each of its tabs is opened in turn
- **THEN** the outcome, amounts, reasons and history are readable without horizontal scrolling

#### Scenario: Landing page leads to the cases
- **WHEN** a signed-in staff user opens the staff console's root address, which opens the case list
- **THEN** "Case list" is a working link, and for the loan officer "New application" is a working link as well

### Requirement: The case list is read a page at a time
`GET /api/v1/applications` SHALL accept the optional inputs `limit` (1 to 100) and `cursor` (a case id), and SHALL keep returning the same array of summaries, newest first. With `limit` it SHALL return at most that many cases and, when older cases remain, a `Link` header with `rel="next"` naming the same request with the cursor of the last case returned. With neither input it SHALL return up to 200 cases as before, with no `Link` header.

#### Scenario: First page
- **GIVEN** a tenant with 25 cases visible to Paolo Tan
- **WHEN** he requests the case list with `limit` 20
- **THEN** the 20 newest cases are returned, newest first
- **AND** the `Link` header has `rel="next"` and a `cursor` equal to the id of the 20th case

#### Scenario: Next and last page
- **GIVEN** the first page above
- **WHEN** the `Link` target is requested
- **THEN** the 5 remaining cases are returned and no `Link` header is sent

#### Scenario: A last page that is exactly full
- **GIVEN** exactly 20 cases visible to Paolo Tan
- **WHEN** he requests the list with `limit` 20
- **THEN** all 20 are returned and no `Link` header is sent

#### Scenario: Neither input behaves as before
- **GIVEN** 25 cases visible to Paolo Tan
- **WHEN** he requests the list with no `limit` and no `cursor`
- **THEN** all 25 are returned, newest first, with no `Link` header

#### Scenario: Pages stay stable while cases arrive
- **GIVEN** Paolo Tan has read the first page with `limit` 20
- **WHEN** a new case is created and he then follows the `Link` target
- **THEN** the second page repeats none of the first page's cases and skips none of the older ones

#### Scenario: Cases created in the same millisecond are not skipped
- **GIVEN** 25 cases of which several share one `created_at`, or fall within one millisecond of each other
- **WHEN** the list is read with `limit` 7, following every `Link`
- **THEN** every case appears exactly once, in the same order as a single read with no limit

#### Scenario: A case that leaves the view between pages
- **GIVEN** an approver has read a first page and the last case on it then leaves the approver's view
- **WHEN** the approver follows the `Link` target
- **THEN** the second page continues from the position of that case, with no case repeated and none skipped

### Requirement: A page cursor and limit are checked
A `cursor` SHALL be the id of a case in the caller's tenant. A cursor that is malformed, unknown or from another tenant, and a `limit` that is not an integer from 1 to 100, SHALL answer 422 `VALIDATION_FAILED` naming the field. An unknown id and another tenant's id SHALL get the same answer.

#### Scenario: Unknown cursor
- **WHEN** Paolo Tan requests the list with a well-formed `cursor` that matches no case
- **THEN** the answer is 422 `VALIDATION_FAILED` and names `cursor`

#### Scenario: Another tenant's case as cursor
- **GIVEN** a case that belongs to another tenant
- **WHEN** Paolo Tan uses its id as `cursor`
- **THEN** the answer is the same 422 as for an unknown cursor, and nothing about that case is revealed

#### Scenario: Repeated cursor
- **WHEN** Paolo Tan requests the list with two `cursor` parameters
- **THEN** the answer is 422 `VALIDATION_FAILED` and names `cursor`

#### Scenario: Malformed cursor
- **WHEN** Paolo Tan requests the list with `cursor` "not-an-id"
- **THEN** the answer is 422 `VALIDATION_FAILED` and names `cursor`

#### Scenario: Limit out of range
- **WHEN** Paolo Tan requests the list with `limit` 0, 101 or "many"
- **THEN** each answer is 422 `VALIDATION_FAILED` and names `limit`

#### Scenario: A cursor outside the caller's view still continues the list
- **GIVEN** a case in the caller's tenant that is not in the approver's view
- **WHEN** the approver uses its id as `cursor`
- **THEN** the answer is 200 with the approver's cases older than that case, and no field of that case is returned

#### Scenario: Tenant administrator still cannot list
- **WHEN** Leo Santiago requests the list with any `limit` or `cursor`
- **THEN** the answer is 403 `ROLE_NOT_ALLOWED`

### Requirement: The consoles show the case list 20 at a time, newest first
The staff console's case list SHALL ask for 20 cases, show them as a table and as phone cards, and say that the list is newest first. When the API names a next page it SHALL show a "Show older cases" link to it, and on any page after the first it SHALL show a "Back to newest" link. It SHALL show no total count.

#### Scenario: First page of a long list
- **GIVEN** 25 cases visible to Paolo Tan
- **WHEN** he opens the case list
- **THEN** 20 cases are shown, the page says they are newest first, and "Show older cases" is shown
- **AND** "Back to newest" is not shown

#### Scenario: Older cases
- **GIVEN** Paolo Tan is on the first page of 25 cases
- **WHEN** he chooses "Show older cases"
- **THEN** the 5 older cases are shown, "Back to newest" is shown, and "Show older cases" is not

#### Scenario: Back to newest
- **GIVEN** Paolo Tan is on the second page
- **WHEN** he chooses "Back to newest"
- **THEN** the first page is shown again

#### Scenario: Phone cards page the same way
- **GIVEN** a 360 px wide screen and 25 cases
- **WHEN** Paolo Tan opens the list and then chooses "Show older cases"
- **THEN** each page shows its cases as cards, and both links are at least 44 px tall

#### Scenario: A page that is no longer available
- **GIVEN** a console address whose `cursor` the API refuses
- **WHEN** Paolo Tan opens it
- **THEN** the page says that page of cases is not available and offers "Back to newest"
