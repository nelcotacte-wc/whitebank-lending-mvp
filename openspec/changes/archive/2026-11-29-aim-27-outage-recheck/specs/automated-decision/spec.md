# Spec Delta

## MODIFIED Requirements

### Requirement: Each decision is stored as an immutable decision record
Each decision SHALL be stored as one decision record in the same transaction as the move out of SUBMITTED. It SHALL hold the raw inputs, each service's result or failure (labelled simulated), the derived values, every rule's result, the score breakdown, score, grade, outcome, reason codes, recommended terms, the product, rule set, scorecard and engine versions, and the time. The database SHALL refuse to update or delete it, and SHALL hold at most one automated decision per application. Later records of kind re-check follow the decision-recheck capability.

#### Scenario: Decision record content
- **WHEN** Paolo Tan opens the decision record of Joel Reyes's case
- **THEN** it shows the amount, tenor and incomes submitted; the bureau and KYC/AML results, each labelled "Simulated"; debt-to-income 30%; every rule with pass, fail, warn or not evaluated and its value; the score breakdown, score 612 and grade C; outcome REFERRED and its reasons; the recommended terms; "personal loan v1", "rule set v1", "scorecard v1" and the engine version; and the time it was recorded

#### Scenario: Editing a decision record is refused
- **GIVEN** a decision record exists
- **WHEN** an update of its outcome is attempted directly in the database
- **THEN** the database refuses it and the record is unchanged

#### Scenario: The API's database login cannot change decision records
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate decision records
- **THEN** each attempt is refused with a permission error

#### Scenario: Second decision record for one application is refused
- **GIVEN** an application has an automated decision record
- **WHEN** a second automated decision record for it is inserted directly in the database
- **THEN** the database refuses it

### Requirement: A replay check reproduces the stored decision
The system SHALL offer, to any role that may see the case, a replay check that recomputes the case's current decision (its newest decision record) from the record's stored inputs and service results using the stored rule set and scorecard versions, without calling any service. It SHALL report whether the outcome, score, grade, reason codes and recommended terms match the stored ones, and list each difference.

#### Scenario: Replay matches the stored decision
- **GIVEN** Joel Reyes's case has been decided
- **WHEN** Paolo Tan runs the replay check
- **THEN** it reports a match, with the replayed outcome REFERRED, score 612, grade C and the same reasons and recommended terms

#### Scenario: Replay uses the versions the decision used
- **GIVEN** Maria Santos's case was decided with scorecard v1
- **AND** a scorecard v2 with different points has since been added for personal loan v1
- **WHEN** the replay check runs on Maria Santos's case
- **THEN** it uses scorecard v1 and reports a match
- **AND** a new application submitted afterwards is decided with scorecard v2

#### Scenario: Replay of an outage decision
- **GIVEN** Maria Santos's case was referred because the bureau was in outage
- **AND** the bureau now works normally
- **WHEN** the replay check runs
- **THEN** it reports a match with REFERRED and `REF_BUREAU_UNAVAILABLE`, because it replays the stored failure and calls no service

#### Scenario: Replay of a re-checked decision
- **GIVEN** Maria Santos's bureau-outage case was re-checked to score 742 and grade A
- **AND** the credit bureau has since been set to outage again
- **WHEN** the replay check runs
- **THEN** it replays the re-check record and reports a match with outcome AUTO_APPROVED, score 742 and grade A, calling no service

#### Scenario: Replay reports differences
- **GIVEN** a decision whose stored outcome differs from what its stored inputs and versions produce
- **WHEN** the replay check runs
- **THEN** it reports no match and lists each field that differs with the stored and replayed values

#### Scenario: Replay is refused to a role that cannot see the case
- **GIVEN** Joel Reyes's case is REFERRED
- **WHEN** Rina Aquino requests its replay check
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

### Requirement: The case page explains the decision
The case page SHALL show the outcome as a banner ("Auto-approved", "Referred for review" or "Auto-declined"), the score and grade or "Not scored", the reasons, each rule's result, the score breakdown, the recommended terms, the versions used, a "Simulated" label on every service result, and the replay check's result. When the case has been re-checked, the banner SHALL stay the automated decision's. Everything else SHALL come from the current decision, shown with the re-check's result in words. Each earlier record SHALL be listed with its kind and time.

#### Scenario: Auto-declined case page
- **WHEN** Paolo Tan opens Ramon Cruz's case
- **THEN** he sees an "Auto-declined" banner, "Not scored", the reason "Possible match on the simulated sanctions list." and the KYC/AML result labelled "Simulated"

#### Scenario: Replay result on the case page
- **WHEN** Paolo Tan opens Joel Reyes's decision record and runs the replay check
- **THEN** the page shows "Replay matches the stored decision" with the versions it used

#### Scenario: Re-checked case page
- **GIVEN** Maria Santos's bureau-outage case was re-checked to score 742 and grade A
- **WHEN** Paolo Tan opens her case
- **THEN** the banner still reads "Referred for review", labelled as the automated decision
- **AND** the page shows the re-check result "Credit bureau re-checked: no referral reasons remain", score 742, grade A and the credit bureau result labelled "Simulated" from the re-check
- **AND** it lists the earlier record as the automated decision, with the reason "Credit bureau unavailable (simulated outage): routed to manual review."
