# Spec Delta: console-ux

## MODIFIED Requirements

### Requirement: Grades show as a badge
Where a risk grade is shown as its own labelled value, it SHALL be a badge with the letter A to E and the accessible name "Grade <letter>". A grade inside a sentence SHALL stay text: the outcome's score line, the approval confirmation, the authority line and the refusal messages SHALL not change.

#### Scenario: Grade badge in the decision summary
- **GIVEN** Joel Reyes's referred case, grade C
- **WHEN** the decision summary is shown
- **THEN** its "Grade" value is a badge "C" named "Grade C"
- **AND** the outcome banner still reads "Score 612, grade C"

#### Scenario: Grades inside sentences stay text
- **GIVEN** Ben Castro is on Joel Reyes's RECOMMENDED case
- **WHEN** he presses "Approve"
- **THEN** the confirmation still reads "Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?"
- **AND** his authority line still reads "Your authority: up to ₱250,000.00 for grades A, B, C"
