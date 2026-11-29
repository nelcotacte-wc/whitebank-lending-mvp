# Spec Delta: credit-approval

## ADDED Requirements

### Requirement: The case header shows the decision a person made
Once a person has decided a referred case, the case header SHALL show it under the status, apart from the automated outcome banner. A RECOMMENDED case shows the current recommendation: who made it, the terms or a decline, and whether it is a counter-offer. A case an approver approved or declined shows that decision with the approver's name, the terms or the reason, and whether the terms are a counter-offer. It stays shown through every later status.

#### Scenario: Recommended case
- **GIVEN** Paolo Tan recommended a counter-offer of "120000.00" over 36 months on Joel Reyes's case
- **WHEN** the case page is shown
- **THEN** the header shows "Recommended by Paolo Tan: ₱120,000.00 over 36 months, a counter-offer. An approver decides next."

#### Scenario: Recommended decline
- **GIVEN** Paolo Tan recommended a decline on a referred case
- **WHEN** the case page is shown while it is RECOMMENDED
- **THEN** the header shows "Recommended by Paolo Tan: a decline. An approver decides next."

#### Scenario: Approved counter-offer, carried to disbursement
- **GIVEN** Rina Aquino approved Joel Reyes's counter-offer of "120000.00" over 36 months, and the case was later disbursed
- **WHEN** the case page is shown
- **THEN** the header shows "Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer."
- **AND** the outcome banner still reads "Referred for review", labelled as the automated decision

#### Scenario: Approved on the recommended terms
- **GIVEN** an approver approved a recommendation made on the automated recommended terms
- **WHEN** the case page is shown
- **THEN** the header shows "Approved by <approver>: <amount> over <n> months." with no counter-offer wording

#### Scenario: Approver declined
- **GIVEN** Ben Castro declined a RECOMMENDED case with the reason "Affordability"
- **WHEN** the case page is shown
- **THEN** the header shows "Declined by Ben Castro: Affordability."

#### Scenario: Automated outcomes show no person's decision
- **GIVEN** Maria Santos's case was auto-approved and no person has decided it
- **WHEN** the case page is shown
- **THEN** the header shows no "Approved by" or "Recommended by" line

### Requirement: An approver outside their authority is told what happens next
When Approve is unavailable only because the approver's authority (amount, grade or none recorded) does not cover the case, the panel SHALL show the API's reason unchanged, then "Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer." The sentence SHALL not appear when the case can't be approved by anyone (a recommended decline, or a not-approvable case). The console SHALL never work out authority again.

#### Scenario: Amount above authority
- **GIVEN** Rafael Gomez's case is RECOMMENDED for "480000.00"
- **WHEN** Ben Castro opens it
- **THEN** under the unavailable "Approve" the panel shows "₱480,000.00 is above your approval authority of ₱250,000.00." unchanged
- **AND** after it, "Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer."
- **AND** "Decline" and "Return to loan officer" are available

#### Scenario: Grade outside authority
- **GIVEN** a RECOMMENDED case whose grade is outside the approver's approval grades
- **WHEN** that approver opens it
- **THEN** under the unavailable "Approve" the panel shows the API's grade reason unchanged, then the same next-step sentence

#### Scenario: Recommended decline shows no next-step sentence
- **GIVEN** Nico Villareal's case is RECOMMENDED with a recommendation to decline
- **WHEN** an approver opens it
- **THEN** under the unavailable "Approve" the panel shows "The loan officer recommended a decline. Return the case to change the recommendation, or decline it."
- **AND** it does not say that another approver must decide

#### Scenario: Case that can't be approved shows no next-step sentence
- **GIVEN** a RECOMMENDED case referred with `REF_BUREAU_UNAVAILABLE`, so it has no grade
- **WHEN** an approver opens it
- **THEN** under the unavailable "Approve" the panel shows the API's not-approvable reason unchanged
- **AND** it does not say that another approver must decide

#### Scenario: Authority covers the case
- **GIVEN** Joel Reyes's RECOMMENDED counter-offer of "120000.00", grade C
- **WHEN** Ben Castro, whose authority covers it, opens it
- **THEN** no next-step sentence is shown, and "Approve" is available
