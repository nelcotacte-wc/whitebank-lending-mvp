# automated-decision Specification

## Purpose
Decides each submitted personal loan application automatically (knockouts, then a scorecard on simulated bureau data, then bands and referral triggers), explains every decline and referral with reason codes, and keeps an immutable decision record that can be replayed to the same outcome.

## Requirements

### Requirement: Every submitted application is decided in the same request
When an application is submitted, the system SHALL decide it before answering, moving it from SUBMITTED to AUTO_APPROVED, REFERRED or AUTO_DECLINED. It SHALL use the newest rule set and scorecard versions of the application's product version at that moment.

#### Scenario: F1, Maria Santos is auto-approved
- **GIVEN** the simulated services are working normally
- **WHEN** Paolo Tan submits Maria Santos's application for "150000.00" over 24 months, declared and verified monthly income "85000.00"
- **THEN** the case is AUTO_APPROVED with score 742, grade A and no reason codes

#### Scenario: F2, Joel Reyes is referred
- **GIVEN** the simulated services are working normally
- **WHEN** Paolo Tan submits Joel Reyes's application for "200000.00" over 24 months, declared and verified monthly income "40000.00"
- **THEN** the case is REFERRED with score 612, grade C and the reason codes `REF_THIN_FILE` and `REF_SCORE_BAND`

#### Scenario: Outcome for each seeded applicant
- **GIVEN** the simulated services are working normally
- **WHEN** each seeded applicant's application is submitted with these inputs
- **THEN** each is decided as shown:

| Applicant | Amount / tenor | Declared / verified income | Outcome | Score | Grade | Reason codes |
|---|---|---|---|---|---|---|
| Maria Santos | 150000.00 / 24 | 85000.00 / 85000.00 | AUTO_APPROVED | 742 | A | none |
| Joel Reyes | 200000.00 / 24 | 40000.00 / 40000.00 | REFERRED | 612 | C | REF_THIN_FILE, REF_SCORE_BAND |
| Ramon Cruz | 100000.00 / 12 | 70000.00 / 70000.00 | AUTO_DECLINED | not scored | none | KO_SANCTIONS |
| Liza Navarro | 180000.00 / 24 | 60000.00 / 50000.00 | REFERRED | 732 | B | REF_INCOME_MISMATCH |
| Nico Villareal | 150000.00 / 24 | 50000.00 / 50000.00 | REFERRED | 707 | B | REF_DTI |
| Rafael Gomez | 500000.00 / 36 | 120000.00 / 120000.00 | REFERRED | 722 | B | REF_ABOVE_AUTO_LIMIT |

### Requirement: Knockouts run before any score
The system SHALL evaluate the knockouts of the rule set (age 21 to 65 on the decision date, no sanctions match, no existing default) before scoring. If any knockout fails, the application SHALL be AUTO_DECLINED with one reason code per failed knockout, and SHALL NOT be scored or graded.

#### Scenario: Sanctions match declines without a score
- **WHEN** Ramon Cruz's application is submitted
- **THEN** it is AUTO_DECLINED with reason code `KO_SANCTIONS`
- **AND** the decision has no score and no grade, and the case page shows "Not scored"

#### Scenario: Age outside 21 to 65
- **GIVEN** an applicant who is 20 years old on the decision date
- **WHEN** their application is decided
- **THEN** it is AUTO_DECLINED with reason code `KO_AGE` and is not scored

#### Scenario: Existing default on the bureau report
- **GIVEN** an applicant whose simulated bureau report shows an existing default
- **WHEN** their application is decided
- **THEN** it is AUTO_DECLINED with reason code `KO_EXISTING_DEFAULT` and is not scored

#### Scenario: Several knockouts fail
- **GIVEN** an applicant aged 66 with a sanctions match
- **WHEN** their application is decided
- **THEN** it is AUTO_DECLINED with both `KO_AGE` and `KO_SANCTIONS`

### Requirement: The score comes from the scorecard version in force
The system SHALL score an application that passes every knockout as the scorecard's base points plus the points for each characteristic (credit history years, bureau file depth, debt-to-income, employment type, recent missed payment). It SHALL keep the points for each characteristic, and SHALL assign the grade from the rule set's cut-offs. Debt-to-income SHALL be the bureau-reported monthly obligations divided by verified monthly income, computed exactly.

#### Scenario: Maria Santos's score breakdown
- **WHEN** Maria Santos's application from the F1 scenario is decided
- **THEN** the score breakdown reads: base 552, credit history 7 years +70, full bureau file +45, debt-to-income 14.1% +45, employed +30, no recent missed payment 0, total 742

#### Scenario: Grade cut-offs
- **WHEN** applications score 742, 707, 612 and 577
- **THEN** their grades are A, B, C and D respectively

### Requirement: A score in the decline band declines the application
For a scored application, the system SHALL decline a score below the rule set's refer band minimum (600 in v1) with `DECLINE_SCORE_BAND`, whatever the triggers. A score at or above the approve band minimum (700 in v1) with no trigger SHALL be approved.

#### Scenario: Score in the decline band
- **GIVEN** an applicant whose inputs give a score of 577
- **WHEN** their application is decided
- **THEN** it is AUTO_DECLINED with reason code `DECLINE_SCORE_BAND` and grade D

#### Scenario: Band boundaries
- **WHEN** the bands of rule set v1 are applied to scores 599, 600, 699 and 700 with no other trigger
- **THEN** 599 declines, 600 and 699 refer with `REF_SCORE_BAND`, and 700 approves

### Requirement: Referral triggers refer a scored application
A scored application outside the decline band SHALL be referred when any trigger applies, with one reason code per trigger, and approved when none does. Triggers: debt-to-income above 40% (`REF_DTI`); declared and verified income differing by more than 15% of verified income (`REF_INCOME_MISMATCH`); a thin bureau file (`REF_THIN_FILE`); an amount above the auto-approval limit (`REF_ABOVE_AUTO_LIMIT`); a score of 600 to 699 (`REF_SCORE_BAND`).

#### Scenario: Debt-to-income above 40%
- **WHEN** Nico Villareal's application from the outcome table is decided
- **THEN** it is REFERRED with `REF_DTI` and the reason reads "Debt-to-income 43% is above 40%."

#### Scenario: Debt-to-income of exactly 40% is not a trigger
- **GIVEN** an applicant with bureau monthly obligations "20000.00" and verified monthly income "50000.00"
- **WHEN** their application is decided
- **THEN** `REF_DTI` is not among its reasons

#### Scenario: Income difference of exactly 15% is not a trigger
- **WHEN** Liza Navarro's application is submitted with declared income "57500.00" and verified income "50000.00", otherwise as in the outcome table
- **THEN** it is AUTO_APPROVED with no `REF_INCOME_MISMATCH`

#### Scenario: Amount on the auto-approval limit
- **WHEN** Maria Santos's application is submitted for "300000.00" over 24 months, otherwise as in F1
- **THEN** it is AUTO_APPROVED
- **AND** for "300000.01" it is REFERRED with `REF_ABOVE_AUTO_LIMIT`

### Requirement: An unverified identity refers the application
When the KYC/AML service answers but reports the applicant's identity as not verified, the system SHALL NOT approve the application. A scored application outside the decline band SHALL be referred with `REF_IDENTITY_NOT_VERIFIED`, plus any other trigger that applies. Knockouts and the decline band still decline.

#### Scenario: Unverified identity blocks approval
- **GIVEN** the simulated KYC/AML result for an applicant with Maria Santos's F1 inputs says identity not verified and no sanctions match
- **WHEN** the application is decided
- **THEN** it is REFERRED with `REF_IDENTITY_NOT_VERIFIED`, score 742 and grade A
- **AND** the reason reads "Identity not verified by the simulated KYC/AML screening."

#### Scenario: Unverified identity does not stop a decline
- **GIVEN** an applicant with a sanctions match whose identity is not verified
- **WHEN** the application is decided
- **THEN** it is AUTO_DECLINED with `KO_SANCTIONS` and is not scored

### Requirement: Every decline and referral carries readable reason codes
Every AUTO_DECLINED or REFERRED decision SHALL carry at least one reason code from a fixed list, each with plain staff wording that includes the values that triggered it. An AUTO_APPROVED decision SHALL carry none. The list is: `KO_AGE`, `KO_SANCTIONS`, `KO_EXISTING_DEFAULT`, `DECLINE_SCORE_BAND`, `REF_DTI`, `REF_INCOME_MISMATCH`, `REF_THIN_FILE`, `REF_ABOVE_AUTO_LIMIT`, `REF_SCORE_BAND`, `REF_IDENTITY_NOT_VERIFIED`, `REF_BUREAU_UNAVAILABLE`, `REF_KYC_AML_UNAVAILABLE`.

#### Scenario: Joel Reyes's reasons read plainly
- **WHEN** Paolo Tan opens Joel Reyes's referred case
- **THEN** the reasons read "Thin credit bureau file: 1 trade line." and "Score 612 is in the referral band (600–699)."

#### Scenario: No decline or referral without a reason
- **WHEN** any application ends AUTO_DECLINED or REFERRED
- **THEN** its decision has at least one reason code from the fixed list

### Requirement: Approved and referred decisions recommend terms
For an AUTO_APPROVED or REFERRED decision, the system SHALL record recommended terms. The amount SHALL be the lower of the requested amount and verified monthly income times the scorecard's income multiple (4 in v1), rounded down to the nearest ₱10,000.00, and the tenor SHALL be the requested tenor. If that amount is below the product minimum, no amount SHALL be recommended and the decision SHALL say so. AUTO_DECLINED decisions SHALL have no recommended terms.

#### Scenario: Joel Reyes's recommended terms
- **WHEN** Joel Reyes's F2 application is decided
- **THEN** the recommended terms are "160000.00" over 24 months

#### Scenario: Requested amount is lower than the income allows
- **WHEN** Maria Santos's F1 application is decided
- **THEN** the recommended terms are "150000.00" over 24 months

#### Scenario: Income too low for the product minimum
- **GIVEN** verified monthly income "4000.00"
- **WHEN** a referred application is decided
- **THEN** no amount is recommended and the decision reads "Verified income supports less than the product minimum."

### Requirement: A service outage never approves and never invents a score
When the credit bureau or KYC/AML service is unavailable (outage or timeout), the system SHALL still decide the application without approving it. It SHALL decline only on knockouts it could evaluate from the data it has. If bureau data is missing it SHALL NOT score. Otherwise it SHALL refer with `REF_BUREAU_UNAVAILABLE` or `REF_KYC_AML_UNAVAILABLE` and any other triggers that apply, recording which service failed and how.

#### Scenario: Bureau outage refers a clean applicant
- **GIVEN** the simulated credit bureau is set to outage
- **WHEN** Maria Santos's F1 application is submitted
- **THEN** it is REFERRED with `REF_BUREAU_UNAVAILABLE`, no score and no grade
- **AND** the reason reads "Credit bureau unavailable (simulated outage): routed to manual review."

#### Scenario: Bureau timeout behaves like an outage
- **GIVEN** the simulated credit bureau is set to timeout
- **WHEN** Maria Santos's F1 application is submitted
- **THEN** the response arrives after the service timeout and the case is REFERRED with `REF_BUREAU_UNAVAILABLE`, recorded as a timeout

#### Scenario: Bureau outage still declines a sanctions match
- **GIVEN** the simulated credit bureau is set to outage
- **WHEN** Ramon Cruz's application is submitted
- **THEN** it is AUTO_DECLINED with `KO_SANCTIONS` and is not scored

#### Scenario: KYC/AML outage blocks approval
- **GIVEN** the simulated KYC/AML service is set to outage
- **WHEN** Maria Santos's F1 application is submitted
- **THEN** it is REFERRED with `REF_KYC_AML_UNAVAILABLE`, with score 742 and grade A from the bureau data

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

### Requirement: The outcome banner shows its reasons
For a REFERRED or AUTO_DECLINED decision, the outcome banner SHALL list each reason in staff wording with its code, inside the banner or directly below it, before any other panel. The banner SHALL not point the reader elsewhere for the reasons. The "Reasons" list in the decision summary SHALL stay. An AUTO_APPROVED banner SHALL show no reasons list.

#### Scenario: Referred case shows its reasons with the outcome
- **GIVEN** Joel Reyes's application was referred
- **WHEN** Paolo Tan opens the case page
- **THEN** the "Decision outcome" banner, headed "Referred for review", lists "Thin credit bureau file: 1 trade line." with `REF_THIN_FILE` and "Score 612 is in the referral band (600–699)." with `REF_SCORE_BAND`
- **AND** the banner does not say "See the reasons below"
- **AND** the decision summary's "Reasons" list still shows both reasons

#### Scenario: Declined case shows its reason with the outcome
- **GIVEN** Ramon Cruz's application was auto-declined
- **WHEN** Paolo Tan opens the case page
- **THEN** the "Decision outcome" banner, headed "Auto-declined", lists "Possible match on the simulated sanctions list." with its code

#### Scenario: Approved case has no reasons list in the banner
- **GIVEN** Maria Santos's application was auto-approved
- **WHEN** Paolo Tan opens the case page
- **THEN** the banner, headed "Auto-approved", shows the score line and no reasons list

### Requirement: The outcome banner is labelled as the automated decision
The outcome banner SHALL carry the label "Automated decision", outside its heading, so a later decision by a person is not confused with it. The banner's heading SHALL stay "Auto-approved", "Referred for review" or "Auto-declined", and its score line and simulated-results note SHALL stay.

#### Scenario: Finished F2 case
- **GIVEN** Joel Reyes's case was referred, then recommended, approved and disbursed
- **WHEN** the case page is shown
- **THEN** the "Decision outcome" banner shows the label "Automated decision" and the heading "Referred for review"
- **AND** the banner still shows "Score 612, grade C" and "Decided using simulated bureau and screening results."

### Requirement: The replay result shows reasons in staff wording
The replay check's result SHALL show each replayed reason code with the staff wording of the stored reason that has the same code, as the case page's reason list does. A replayed code with no stored reason SHALL show its code alone.

#### Scenario: Matching replay
- **GIVEN** Joel Reyes's decision record
- **WHEN** Paolo Tan runs the replay check and it matches
- **THEN** the replay result lists "Thin credit bureau file: 1 trade line." with `REF_THIN_FILE` and "Score 612 is in the referral band (600–699)." with `REF_SCORE_BAND`, rather than a comma-separated list of codes

#### Scenario: Replayed code that was not stored
- **GIVEN** a replay that reports a reason code the stored decision does not have
- **WHEN** the replay result is shown
- **THEN** that code is listed on its own, and the difference is still reported
