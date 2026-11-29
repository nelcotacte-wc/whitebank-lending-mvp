# Spec Delta: browser-journeys

## ADDED Requirements

### Requirement: The e2e stack runs with the simulation controls on and every simulated service normal
The e2e stack SHALL start with the simulation controls on and every simulated service in mode `normal`, whatever the developer's shell sets. Each journey that switches a mode SHALL set it back to `normal` before the suite moves on, whether that journey passes or fails. These journeys run at desktop width only, because the modes apply to the whole stack.

#### Scenario: Admin console on a fresh e2e stack
- **GIVEN** a 1280 px wide browser, and the e2e stack was started on an empty volume from its override, in a shell that sets `SIM_CONTROLS_ENABLED=false` and `SIM_CREDIT_BUREAU_MODE=outage`
- **WHEN** Leo Santiago opens the admin console
- **THEN** it lists the five simulated services, each with its "Simulated" label and the mode "Normal"
- **AND** the top of the page shows no warning that a simulated service is not working normally

#### Scenario: A failure journey leaves every service normal
- **GIVEN** a failure journey switched a simulated service to a mode other than `normal`
- **WHEN** that journey ends, whether it passed or failed
- **THEN** the admin console shows every simulated service in the mode "Normal"

### Requirement: F1 runs from the automated decision to disbursement in the browser
At desktop width, Maria Santos's auto-approved case from "Each outcome at desktop width" SHALL be carried through the console to DISBURSED. The loan officer prepares the offer and records the acceptance. Loan operations submits the booking, and a different supervisor checks it. Each step SHALL show the spec's wording and its status notice.

#### Scenario: F1 offer and acceptance at desktop width
- **GIVEN** Maria Santos's case is AUTO_APPROVED for 150000.00 over 24 months, grade A, with no offer
- **WHEN** Paolo Tan presses "Prepare offer"
- **THEN** the offer shows "₱150,000.00 over 24 months", 24 instalments of "₱8,050.00", total of payments "₱193,200.00" and processing fee "₱3,000.00", with "Quoted by core banking", a "Simulated" label and a quote reference starting "SIM-QT-", and no difference from the request
- **AND** the page shows the status notice "Offer prepared. Record the borrower's acceptance next."
- **AND WHEN** he presses "Record acceptance and e-signature"
- **THEN** the confirmation shows "₱150,000.00 over 24 months: 24 × ₱8,050.00. Total of payments ₱193,200.00. Processing fee ₱3,000.00. Simulated e-signature." and nothing is sent until he states that the borrower accepted and confirms
- **AND WHEN** he does
- **THEN** the case reads "Offer accepted", the acceptance shows "Accepted by Maria Santos, recorded by Paolo Tan" and a signature reference starting "SIM-ES-" labelled "Simulated e-signature"
- **AND** the page shows the status notice "Acceptance recorded. Loan operations books the loan next."

#### Scenario: F1 booking submitted at desktop width
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Marco Bautista opens it
- **THEN** he sees the checklist with all three items complete, the third naming the signature reference starting "SIM-ES-", and a destination field labelled "Synthetic"
- **AND WHEN** he enters "100200300401" and presses "Submit booking for check"
- **THEN** the confirmation shows "Submit booking for Maria Santos: ₱150,000.00 over 24 months, 24 × ₱8,050.00. Net proceeds ₱147,000.00 after the ₱3,000.00 processing fee, paid to synthetic account 100200300401. A loan operations supervisor must check it."
- **AND WHEN** he confirms
- **THEN** the case reads "Booking pending check" and the page shows the status notice "Booking submitted. A loan operations supervisor checks it next."

#### Scenario: The maker sees no check action
- **GIVEN** Marco Bautista submitted the booking of the F1 case, which is BOOKING_PENDING_CHECK
- **WHEN** he opens the case
- **THEN** he sees no check action and the line "You prepared this booking; a different user must check it."

#### Scenario: F1 checked, booked and disbursed at desktop width
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK with the booking Marco Bautista submitted to "100200300401"
- **WHEN** Ella Reyes opens it
- **THEN** she sees "Prepared by Marco Bautista", "₱150,000.00 over 24 months", "24 × ₱8,050.00", net proceeds "₱147,000.00" after the "₱3,000.00" processing fee, and the destination "100200300401" labelled "Synthetic"
- **AND WHEN** she presses the check action
- **THEN** the confirmation shows "Book and disburse? Core banking (simulated) opens the loan account for ₱150,000.00 over 24 months, and ₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300401 (Simulated disbursement). Prepared by Marco Bautista." and nothing is sent until she confirms
- **AND WHEN** she confirms
- **THEN** the case reads "Disbursed" and the page shows the status notice "Booked as " followed by a loan account number matching "SIM-LA-" and six digits, then " and paid out."

### Requirement: F1 runs to disbursement at phone width
At phone width, Rafael Gomez's auto-approved case from "Each outcome at phone width" SHALL take the same steps as F1 at desktop width. Each step's page SHALL fit without horizontal scrolling.

#### Scenario: F1 at phone width
- **GIVEN** a 360 px wide browser and Rafael Gomez's case AUTO_APPROVED for 250000.00 over 36 months, grade B
- **WHEN** Paolo Tan prepares the offer and records the acceptance, Marco Bautista submits the booking to "100200300403", and Ella Reyes checks it, each confirming
- **THEN** the offer shows "₱250,000.00 over 36 months", 35 instalments of "₱10,444.44" and a last of "₱10,444.60", total of payments "₱376,000.00" and processing fee "₱5,000.00", with no difference from the request
- **AND** Marco Bautista sees no check action and the line "You prepared this booking; a different user must check it." after submitting
- **AND** the check confirmation names net proceeds "₱245,000.00" and synthetic account "100200300403"
- **AND** the case reads "Disbursed", with each step's status notice as at desktop width
- **AND** no page in the journey scrolls horizontally

### Requirement: F2 runs from the referral to disbursement in the browser
At desktop width, Joel Reyes's referred case from "Each outcome at desktop width" SHALL be carried to DISBURSED. Paolo Tan recommends a counter-offer with a reason, and Rina Aquino approves it within her authority. The loan officer, loan operations and supervisor steps follow as in F1. Each step SHALL show the spec's wording and its status notice.

#### Scenario: F2 counter-offer recommended at desktop width
- **GIVEN** Joel Reyes's case is REFERRED with recommended terms 160000.00 over 24 months
- **WHEN** Paolo Tan chooses "Counter-offer", enters "120000" and 36 months, picks the reason "Affordability" and the note "Lower instalment fits his take-home pay.", presses "Send recommendation" and confirms
- **THEN** the case reads "Recommended" and the header shows "Recommended by Paolo Tan: ₱120,000.00 over 36 months, a counter-offer. An approver decides next."
- **AND** the page shows the status notice "Recommendation sent. An approver decides next."

#### Scenario: F2 approved within authority at desktop width
- **GIVEN** Joel Reyes's case is RECOMMENDED with Paolo Tan's counter-offer of 120000.00 over 36 months, grade C
- **WHEN** Rina Aquino opens it
- **THEN** she sees "Your authority: up to ₱1,000,000.00 for grades A, B, C" and "This case is within your authority"
- **AND** the counter-offer shows "Differs from the automated recommendation (₱160,000.00 over 24 months)" with the reason "Affordability: a lower instalment fits the applicant's income." and the note
- **AND WHEN** she presses "Approve"
- **THEN** the confirmation shows "Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?" and nothing is sent until she confirms
- **AND WHEN** she confirms
- **THEN** the case reads "Approved", the header shows "Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer." and the page shows the status notice "Approved ₱120,000.00 over 36 months. The loan officer prepares the offer next."

#### Scenario: F2 offer, acceptance, booking and check at desktop width
- **GIVEN** Joel Reyes's case is APPROVED for 120000.00 over 36 months
- **WHEN** Paolo Tan prepares the offer
- **THEN** it shows 35 instalments of "₱5,253.33" and a last of "₱5,253.45", total of payments "₱189,120.00" and processing fee "₱2,400.00", and "Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer."
- **AND WHEN** he presses "Record acceptance and e-signature"
- **THEN** the confirmation shows "₱120,000.00 over 36 months: 35 × ₱5,253.33, then ₱5,253.45. Total of payments ₱189,120.00. Processing fee ₱2,400.00. Simulated e-signature." and "Differs from the request (₱200,000.00 over 24 months)."
- **AND WHEN** he confirms, Marco Bautista submits the booking to "100200300402", and Ella Reyes checks it, each confirming
- **THEN** the case reads "Disbursed", with each step's status notice as in F1

### Requirement: F2 runs to disbursement at phone width
At phone width, Liza Navarro's referred case from "Each outcome at phone width" SHALL be carried to DISBURSED. Paolo Tan recommends a counter-offer for an income-evidence reason. Ben Castro approves it, because the amount is within his authority. Each step's page SHALL fit without horizontal scrolling.

#### Scenario: F2 at phone width
- **GIVEN** a 360 px wide browser and Liza Navarro's case REFERRED with recommended terms 180000.00 over 24 months, grade B
- **WHEN** Paolo Tan recommends a counter-offer of "150000" over 24 months with the reason "Income evidence" and the note "Verified income supports a smaller loan.", and confirms
- **THEN** the header shows "Recommended by Paolo Tan: ₱150,000.00 over 24 months, a counter-offer. An approver decides next."
- **AND WHEN** Ben Castro opens the case
- **THEN** he sees "Your authority: up to ₱250,000.00 for grades A, B, C" and "This case is within your authority", and the counter-offer shows "Differs from the automated recommendation (₱180,000.00 over 24 months)" with the reason "Income evidence: the verified income does not support the terms."
- **AND WHEN** he presses "Approve"
- **THEN** the confirmation shows "Approve ₱150,000.00 over 24 months, grade B, 1.4% a month?"
- **AND WHEN** he confirms, Paolo Tan prepares the offer and records the acceptance, Marco Bautista submits the booking to "100200300404", and Ella Reyes checks it, each confirming
- **THEN** the offer shows 24 instalments of "₱8,350.00", total of payments "₱200,400.00", processing fee "₱3,000.00" and "Offer differs from the request (₱180,000.00 over 24 months): approved as a counter-offer."
- **AND** the case reads "Disbursed", and the header shows "Approved by Ben Castro: ₱150,000.00 over 24 months, a counter-offer."
- **AND** no page in the journey scrolls horizontally

### Requirement: A stale page gets the conflict message in the browser
An approver who confirms a decision from a page that another approver's decision has since made stale SHALL see the conflict message and a "Reload" control. The case SHALL keep the other approver's decision, and the refused action SHALL add no status notice.

#### Scenario: Second approver confirms from a stale page
- **GIVEN** a 1280 px wide browser and Joel Reyes's case RECOMMENDED with a counter-offer of 120000.00 over 36 months, grade C
- **AND** Ben Castro opened the case page, whose "Approve" is available because the case is within his authority
- **AND** Rina Aquino then approved the case
- **WHEN** Ben Castro presses "Approve" on his open page and confirms
- **THEN** his page shows "This case was changed by someone else. Reload the case to see its current state." with a "Reload" control, and no status notice
- **AND WHEN** he chooses "Reload"
- **THEN** the case reads "Approved" with the header "Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer."

### Requirement: The records of F1 and F2 are shown at the end of each journey
At the end of F1 and F2, the case page SHALL show the records the video ends on: the decision record with its simulated labels, the loan account and every schedule line, and the disbursement. It SHALL also show "Agrees" on all three "Records agree" comparisons and the full case history, newest first. The loan account and payout reference SHALL match the history and the status notice.

#### Scenario: F1 records at desktop width
- **GIVEN** Maria Santos's F1 case is DISBURSED
- **WHEN** its case page is opened
- **THEN** the decision record shows "Rule results", "Score breakdown", "Recommended terms", "Versions used" and "Service results", with the credit bureau and KYC/AML results each labelled "Simulated"
- **AND** the loan account shows the account number from the check's status notice, a value date and a maturity date, labelled "Simulated" with "Simulated core banking"
- **AND** the area "Schedule lines" holds 24 lines, each with a due date, instalment "₱8,050.00", principal part "₱6,250.00" and interest part "₱1,800.00"
- **AND** the disbursement shows a reference matching "SIM-DB-" and six digits, net amount "₱147,000.00", processing fee deducted "₱3,000.00" and destination "100200300401" labelled "Synthetic", labelled "Simulated" with "Simulated disbursement"
- **AND** "Records agree" reads "Agrees" for decision and offer, offer and loan account, and payout and loan account
- **AND** the history has exactly these entries, newest first, each with a time:

| Move | Who | Role | Reason |
|---|---|---|---|
| Booked → Disbursed | Ella Reyes | Loan operations supervisor | "Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference " + the disbursement's reference + " (Simulated disbursement)." |
| Booking pending check → Booked | Ella Reyes | Loan operations supervisor | "Checked and booked. Loan account " + the loan account number + " (Simulated core banking)." |
| Offer accepted → Booking pending check | Marco Bautista | Loan operations | "Booking submitted for check. Payout to synthetic account ending 0401." |
| Auto-approved → Offer accepted | Paolo Tan | Loan officer | names the signature reference the acceptance shows |
| Submitted → Auto-approved | System (automated decision) | System | as part 1 asserts |
| Draft → Submitted | Paolo Tan | Loan officer | "Submitted by the loan officer with all three consents recorded." |
| New → Draft | Paolo Tan | Loan officer | "Application captured by the loan officer." |

#### Scenario: F2 records at desktop width
- **GIVEN** Joel Reyes's F2 case is DISBURSED
- **WHEN** its case page is opened
- **THEN** the "Decision outcome" banner shows the label "Automated decision", the heading "Referred for review", "Score 612, grade C" and "Decided using simulated bureau and screening results."
- **AND** the header shows "Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer."
- **AND** the area "Schedule lines" holds 36 lines: lines 1 to 35 with instalment "₱5,253.33", principal part "₱3,333.33" and interest part "₱1,920.00", and line 36 with instalment "₱5,253.45", principal part "₱3,333.45" and interest part "₱1,920.00"
- **AND** the disbursement shows net amount "₱117,600.00", processing fee deducted "₱2,400.00" and destination "100200300402" labelled "Synthetic"
- **AND** "Records agree" reads "Agrees" for all three comparisons
- **AND** the history has nine entries, newest first: "Booked → Disbursed" and "Booking pending check → Booked" by Ella Reyes, Loan operations supervisor; "Offer accepted → Booking pending check" by Marco Bautista, Loan operations, with "Booking submitted for check. Payout to synthetic account ending 0402."; "Approved → Offer accepted" by Paolo Tan; "Recommended → Approved" by Rina Aquino, Approver; "Referred for review → Recommended" by Paolo Tan, Loan officer; "Submitted → Referred for review" by System (automated decision); then "Draft → Submitted" and "New → Draft" by Paolo Tan

#### Scenario: Records at phone width
- **GIVEN** a 360 px wide browser, and the phone F1 and F2 cases DISBURSED
- **WHEN** each case page is opened
- **THEN** Rafael Gomez's "Schedule lines" holds 36 lines: lines 1 to 35 with "₱10,444.44", "₱6,944.44" and "₱3,500.00", and line 36 with "₱10,444.60", "₱6,944.60" and "₱3,500.00"; his disbursement shows "₱245,000.00" net of "₱5,000.00" to "100200300403"
- **AND** Liza Navarro's "Schedule lines" holds 24 lines with "₱8,350.00", "₱6,250.00" and "₱2,100.00"; her disbursement shows "₱147,000.00" net of "₱3,000.00" to "100200300404"
- **AND** each shows "Agrees" for all three comparisons, its full history, and no horizontal scrolling of the page

### Requirement: A core timeout after commit, switched in the admin console, ends in one safe retry in the browser
At desktop width, with core banking switched to "Timeout after commit" from the admin console, the supervisor's check SHALL land in "Booking failed" and in the booking exceptions. Once core banking is back to "Normal", loan operations' retry with the same key SHALL book the case with one loan account and disburse it.

#### Scenario: Booking timeout after commit, then a safe retry
- **GIVEN** a 1280 px wide browser, and Maria Santos has no open application because F1 disbursed her case
- **AND** Paolo Tan submitted a new application for her (150000.00 over 24 months, income 85000.00 / 85000.00), which was auto-approved, prepared its offer and recorded the acceptance
- **AND** Marco Bautista submitted its booking to "100200300405"
- **WHEN** Leo Santiago chooses "Timeout after commit" for core banking and confirms, and Ella Reyes checks the booking and confirms
- **THEN** the admin console's warning names the simulated core banking
- **AND** after about the service timeout the case reads "Booking failed" with "Booking not confirmed by core banking (simulated): it did not answer in time. The outcome is unknown. Retrying with the same key is safe and cannot create a second account."
- **AND** the page shows the status notice "The booking did not go through. See Booking failed."
- **AND** Marco Bautista's "Booking exceptions" lists the case as "Booking failed" with the cause "timeout", linking to its case page
- **AND WHEN** Leo Santiago chooses "Normal" for core banking, which asks for no confirmation, and Marco Bautista presses "Retry booking"
- **THEN** a confirmation says the booking is retried with the same key and cannot create a second account, and nothing is sent until he confirms
- **AND WHEN** he confirms
- **THEN** the case reads "Disbursed" and shows one loan account, whose number matches "SIM-LA-" and six digits
- **AND** the history has exactly one entry that moves the case into "Booked": "Booking failed → Booked" by Marco Bautista, Loan operations, with the reason "Booking retried with the same key; the earlier check stands. Loan account " + that number + " (Simulated core banking)."
- **AND** before it, "Booking pending check → Booking failed" by Ella Reyes, Loan operations supervisor, with the reason "Core banking (simulated) did not answer in time (timeout); the outcome is unknown. A retry with the same key is safe."
- **AND** after it, "Booked → Disbursed" by Marco Bautista, Loan operations
- **AND** "Records agree" reads "Agrees" for all three comparisons, and the case is no longer in "Booking exceptions"

### Requirement: A bureau outage refers a clean applicant in the browser
At desktop width, an application submitted while the credit bureau is switched to "Outage" in the admin console SHALL be referred for review, not scored and not declined. Switching the bureau back to "Normal" SHALL clear its warning.

#### Scenario: Bureau outage refers instead of declining
- **GIVEN** a 1280 px wide browser, and Maria Santos has no open application
- **WHEN** Leo Santiago chooses "Outage" for the credit bureau
- **THEN** a confirmation says that calls to the simulated credit bureau will fail at once and new applications will be referred
- **AND WHEN** he confirms, and Paolo Tan submits an application for Maria Santos (150000.00 over 24 months, income 85000.00 / 85000.00)
- **THEN** the "Decision outcome" banner reads "Referred for review" with "Not scored", and its reasons list "Credit bureau unavailable (simulated outage): routed to manual review."
- **AND** the credit bureau result is labelled "Simulated"
- **AND WHEN** Leo Santiago chooses "Normal" for the credit bureau
- **THEN** the credit bureau shows mode "Normal" and the top of the page no longer names it

### Requirement: The admin console's simulated services read at phone width in the browser
At phone width, the tenant administrator's simulated services page SHALL show each service, its mode, its control and the recent mode changes without horizontal scrolling.

#### Scenario: Simulated services at phone width
- **GIVEN** a 360 px wide browser
- **WHEN** Leo Santiago opens the admin console
- **THEN** each of the five simulated services, its mode, its mode control and the recent mode changes are on the page, and the page does not scroll horizontally

### Requirement: An approver outside their authority cannot approve in the browser
At phone width, an approver whose authority does not cover the amount being approved SHALL find "Approve" unavailable, with the spec's reason and the next-step sentence. "Decline" and "Return to loan officer" SHALL stay available, and the case SHALL stay RECOMMENDED.

#### Scenario: Ben Castro on a ₱480,000.00 recommendation
- **GIVEN** a 360 px wide browser, and Rafael Gomez has no open application because F1 at phone width disbursed his case
- **AND** Paolo Tan submitted an application for him of 500000.00 over 36 months, income 120000.00 / 120000.00, which was referred with recommended terms 480000.00 over 36 months
- **AND** Paolo Tan recommended approval of the recommended terms
- **WHEN** Ben Castro opens the case
- **THEN** "Approve" is unavailable, and the panel shows "₱480,000.00 is above your approval authority of ₱250,000.00." and "Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer."
- **AND** "Decline" and "Return to loan officer" are available
- **AND** the case reads "Recommended", and the page does not scroll horizontally

### Requirement: Approve is unavailable on a decline recommendation in the browser
At desktop width, when the loan officer recommended a decline, the approver SHALL find "Approve" unavailable, with the reason and no sentence about another approver.

#### Scenario: Rina Aquino on Nico Villareal's decline recommendation
- **GIVEN** a 1280 px wide browser, and Nico Villareal's case REFERRED from "Second application for an applicant with an open one"
- **AND** Paolo Tan chose "Decline", which shows the reason fields as required, picked the reason "Affordability" and a note, and confirmed
- **AND** the header shows "Recommended by Paolo Tan: a decline. An approver decides next."
- **WHEN** Rina Aquino opens the case
- **THEN** "Approve" is unavailable with "The loan officer recommended a decline. Return the case to change the recommendation, or decline it."
- **AND** the panel does not say that another approver must decide
- **AND** "Decline" and "Return to loan officer" are available

### Requirement: Key-step screenshots follow the video's order
When key-step screenshots are requested, each journey of F1, F2, the failure and the records SHALL name its screenshots so that, sorted by name, they follow the video's order: F1, then F2, then the failure or retry, then the records.

#### Scenario: Screenshots sort in the video's order
- **GIVEN** a full run that requested key-step screenshots
- **WHEN** the screenshots in the ignored evidence folder are sorted by name
- **THEN** every F1 step comes before every F2 step, every F2 step before every failure or retry step, and those before the records
- **AND** within each part, the steps are in the order the journey takes them

## MODIFIED Requirements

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
