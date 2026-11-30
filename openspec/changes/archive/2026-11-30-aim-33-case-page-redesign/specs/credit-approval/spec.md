# Spec Delta

## MODIFIED Requirements

### Requirement: The case page gives the approver what they need to decide
For an approver on a RECOMMENDED case, the Overview's "Next step" panel SHALL show the recommendation (terms, recommender, whether it differs from the automated recommendation, reason and note), the approver's own authority and whether it covers this case, and a link to the decision summary on the Decision tab. Approve SHALL be unavailable, with the reason, when it does not. Approve and decline SHALL each ask for confirmation showing the terms, grade and monthly rate. The panel SHALL work at 360 px and 1280 px wide.

#### Scenario: Approver within authority
- **GIVEN** Joel Reyes's case is RECOMMENDED with a counter-offer of "120000.00" over 36 months, grade C
- **WHEN** Ben Castro opens it on the Overview
- **THEN** he sees "Your authority: up to ₱250,000.00 for grades A, B, C" and "This case is within your authority"
- **AND** the counter-offer shows "Differs from the automated recommendation (₱160,000.00 over 24 months)" with Paolo Tan's reason and note
- **AND** the panel links to the decision summary on the Decision tab

#### Scenario: Approver outside authority
- **GIVEN** Rafael Gomez's case is RECOMMENDED for "480000.00"
- **WHEN** Ben Castro opens it
- **THEN** "Approve" is unavailable with the message "₱480,000.00 is above your approval authority of ₱250,000.00."
- **AND** "Decline" and "Return to loan officer" are still available

#### Scenario: Approval confirmation
- **GIVEN** Rina Aquino is on Joel Reyes's RECOMMENDED case
- **WHEN** she presses "Approve"
- **THEN** a confirmation shows "Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?" and nothing is sent until she confirms

#### Scenario: Refusal shown on the page
- **GIVEN** the API refuses an approval with `CONCURRENT_UPDATE`
- **WHEN** the approver's confirmation is sent
- **THEN** the page shows "This case was changed by someone else. Reload the case to see its current state." with a "Reload" control

#### Scenario: Approver panel at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** an approver opens a RECOMMENDED case
- **THEN** the recommendation, the authority and the three actions are usable without horizontal scrolling
