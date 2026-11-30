# Spec Delta

## MODIFIED Requirements

### Requirement: The records of F1 and F2 are shown at the end of each journey
At the end of F1 and F2, the case page SHALL show the records the video ends on: the Decision tab's record with its simulated labels, the Overview's loan account and every schedule line, and the disbursement. It SHALL also show "Agrees" on all three "Records agree" comparisons on the Overview and the full case history on the History tab, newest first. The loan account and payout reference SHALL match the history and the status notice.

#### Scenario: F1 records at desktop width
- **GIVEN** Maria Santos's F1 case is DISBURSED
- **WHEN** its case page is opened and its Overview, Decision and History tabs are read
- **THEN** the Decision tab shows "Rule results", "Score breakdown", "Recommended terms", "Versions used" and "Service results", with the credit bureau and KYC/AML results each labelled "Simulated"
- **AND** the loan account shows the account number from the check's status notice, a value date and a maturity date, labelled "Simulated" with "Simulated core banking"
- **AND** the area "Schedule lines" holds 24 lines, each with a due date, instalment "₱8,050.00", principal part "₱6,250.00" and interest part "₱1,800.00"
- **AND** the disbursement shows a reference matching "SIM-DB-" and six digits, net amount "₱147,000.00", processing fee deducted "₱3,000.00" and destination "100200300401" labelled "Synthetic", labelled "Simulated" with "Simulated disbursement"
- **AND** "Records agree" reads "Agrees" for decision and offer, offer and loan account, and payout and loan account
- **AND** the History tab has exactly these entries, newest first, each with a time:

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
- **WHEN** its case page is opened and its Overview and History tabs are read
- **THEN** the Overview's "Decision outcome" banner shows the label "Automated decision", the heading "Referred for review", "Score 612, grade C" and "Decided using simulated bureau and screening results."
- **AND** the header shows "Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer."
- **AND** the area "Schedule lines" holds 36 lines: lines 1 to 35 with instalment "₱5,253.33", principal part "₱3,333.33" and interest part "₱1,920.00", and line 36 with instalment "₱5,253.45", principal part "₱3,333.45" and interest part "₱1,920.00"
- **AND** the disbursement shows net amount "₱117,600.00", processing fee deducted "₱2,400.00" and destination "100200300402" labelled "Synthetic"
- **AND** "Records agree" reads "Agrees" for all three comparisons
- **AND** the History tab has nine entries, newest first: "Booked → Disbursed" and "Booking pending check → Booked" by Ella Reyes, Loan operations supervisor; "Offer accepted → Booking pending check" by Marco Bautista, Loan operations, with "Booking submitted for check. Payout to synthetic account ending 0402."; "Approved → Offer accepted" by Paolo Tan; "Recommended → Approved" by Rina Aquino, Approver; "Referred for review → Recommended" by Paolo Tan, Loan officer; "Submitted → Referred for review" by System (automated decision); then "Draft → Submitted" and "New → Draft" by Paolo Tan

#### Scenario: Records at phone width
- **GIVEN** a 360 px wide browser, and the phone F1 and F2 cases DISBURSED
- **WHEN** each case page is opened and its Overview and History tabs are read
- **THEN** Rafael Gomez's "Schedule lines" holds 36 lines: lines 1 to 35 with "₱10,444.44", "₱6,944.44" and "₱3,500.00", and line 36 with "₱10,444.60", "₱6,944.60" and "₱3,500.00"; his disbursement shows "₱245,000.00" net of "₱5,000.00" to "100200300403"
- **AND** Liza Navarro's "Schedule lines" holds 24 lines with "₱8,350.00", "₱6,250.00" and "₱2,100.00"; her disbursement shows "₱147,000.00" net of "₱3,000.00" to "100200300404"
- **AND** each shows "Agrees" for all three comparisons on the Overview, its full history on the History tab, and no horizontal scrolling of the page

### Requirement: The decision record shows simulated results and replays in the browser
The case page's Decision tab SHALL show the rule results, the score breakdown, the recommended terms, the versions used, and each service result labelled "Simulated". The Overview outcome SHALL say it was decided using simulated results. The replay check SHALL report its result on the Decision record tab. The record SHALL be readable at phone width.

#### Scenario: Decision record with simulated labels
- **GIVEN** a scored case created in the browser (Maria Santos at desktop width, Rafael Gomez at phone width)
- **WHEN** Paolo Tan opens its case page's Overview and Decision tab
- **THEN** the Decision tab shows "Rule results", "Score breakdown", "Recommended terms", "Versions used" and "Service results"
- **AND** the credit bureau result and the KYC/AML result are each labelled "Simulated"
- **AND** the Overview outcome reads "Decided using simulated bureau and screening results."

#### Scenario: Replay check matches
- **GIVEN** a case created in the browser
- **WHEN** Paolo Tan chooses "Run replay check" on its Decision record tab
- **THEN** the Decision record tab shows "Replay matches the stored decision" with the versions the replay used

#### Scenario: Decision record at phone width
- **GIVEN** a 360 px wide browser and a scored case
- **WHEN** its case page is opened and each tab is read in turn
- **THEN** the outcome, amounts, reasons, decision record and history are readable and the page does not scroll horizontally

## ADDED Requirements

### Requirement: The case page tabs work in the browser
In the browser, a signed-in user SHALL open each of the four case page tabs by its link and by its address, and the journeys that read the decision record or the history SHALL open that tab first. The tab journey SHALL run at desktop and phone width.

#### Scenario: Each tab opens
- **GIVEN** Paolo Tan is signed in and opens a case created in the browser
- **WHEN** he follows Decision, Decision record and History in turn
- **THEN** each tab opens at its `?tab=` address, shows its content, is marked as the current tab, and the case reference and tab bar stay on screen

#### Scenario: Tab by address
- **GIVEN** a signed-in user
- **WHEN** they open `/cases/<id>?tab=history`
- **THEN** the History tab is open

#### Scenario: Tabs at phone width
- **GIVEN** a 360 px wide browser
- **WHEN** a user opens a case and each tab in turn
- **THEN** every tab is reachable and the page does not scroll horizontally

#### Scenario: The decision record is read on its tab
- **GIVEN** the F1 journey at the end of the automated decision
- **WHEN** the journey checks the decision record and runs the replay
- **THEN** it opens the Decision record tab first and sees "Replay matches the stored decision" there
