# Spec Delta: automated-decision

## ADDED Requirements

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
