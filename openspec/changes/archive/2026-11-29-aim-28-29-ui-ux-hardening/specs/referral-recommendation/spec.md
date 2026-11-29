# Spec Delta: referral-recommendation

## ADDED Requirements

### Requirement: A missing override reason or note is named on its own field
When the recommendation form is sent for a counter-offer or a decline without a reason code or a note, the form SHALL show "Choose a reason." on the reason field and "Enter a note." on the note field, each only when that field is missing. It SHALL not repeat the same sentence on both fields or in a banner. The explanation that the recommendation differs from the automated recommendation SHALL appear once. The API's own refusal is unchanged.

#### Scenario: Counter-offer with no reason and no note
- **GIVEN** Paolo Tan chose "Counter-offer" on Joel Reyes's REFERRED case and entered terms
- **WHEN** he presses "Send recommendation" with no reason code and no note
- **THEN** the reason field shows "Choose a reason." and the note field shows "Enter a note."
- **AND** "Give a reason and a note when the recommendation differs from the automated recommendation." appears at most once on the form
- **AND** nothing is sent, and his entries are kept

#### Scenario: Only the note is missing
- **GIVEN** Paolo Tan chose "Decline" and picked a reason code
- **WHEN** he presses "Send recommendation" with no note
- **THEN** only the note field shows "Enter a note."
