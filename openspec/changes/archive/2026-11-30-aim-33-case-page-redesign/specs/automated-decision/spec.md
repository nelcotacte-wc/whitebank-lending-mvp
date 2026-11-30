# Spec Delta

## MODIFIED Requirements

### Requirement: The case page explains the decision
The case page SHALL show, on the Overview, the outcome as a banner ("Auto-approved", "Referred for review" or "Auto-declined"), the score and grade or "Not scored" and the reasons, before any panel; the progress row belongs to the header and is not a panel. The Decision tab SHALL show each rule's result, the score breakdown, the recommended terms, the versions used and a "Simulated" label on every service result. The Decision record tab SHALL show the replay check's result. When the case has been re-checked, the banner SHALL stay the automated decision's. Everything else SHALL come from the current decision, shown with the re-check's result in words. Each earlier record SHALL be listed with its kind and time.

#### Scenario: Auto-declined case page
- **WHEN** Paolo Tan opens Ramon Cruz's case
- **THEN** the Overview shows an "Auto-declined" banner, "Not scored" and the reason "Possible match on the simulated sanctions list."
- **AND** the Decision tab shows the KYC/AML result labelled "Simulated"

#### Scenario: Replay result on the case page
- **WHEN** Paolo Tan opens Joel Reyes's Decision record tab and runs the replay check
- **THEN** the page shows "Replay matches the stored decision" with the versions it used

#### Scenario: Re-checked case page
- **GIVEN** Maria Santos's bureau-outage case was re-checked to score 742 and grade A
- **WHEN** Paolo Tan opens her case
- **THEN** the Overview banner still reads "Referred for review", labelled as the automated decision
- **AND** the Decision tab shows the re-check result "Credit bureau re-checked: no referral reasons remain", score 742, grade A and the credit bureau result labelled "Simulated" from the re-check
- **AND** the Decision tab lists the earlier record as the automated decision, with the reason "Credit bureau unavailable (simulated outage): routed to manual review."
