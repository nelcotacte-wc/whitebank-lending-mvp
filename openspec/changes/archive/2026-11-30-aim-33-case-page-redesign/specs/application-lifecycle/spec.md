# Spec Delta

## MODIFIED Requirements

### Requirement: Staff can read a case's history on the case page
The case page's History tab SHALL show the application's history newest first. Each entry SHALL show who, their role, when, from, to and the reason. The history SHALL be readable at phone width (360 px) without horizontal scrolling.

#### Scenario: History on the case page
- **GIVEN** Maria Santos's application has been auto-approved
- **WHEN** Paolo Tan opens its case page's History tab
- **THEN** the history shows "Submitted → Auto-approved" by "System (automated decision)" first, then "Draft → Submitted" and the creation entry by "Paolo Tan, Loan officer", each with its time and reason

#### Scenario: History at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** the History tab of a case page with history is opened
- **THEN** every history entry's actor, time, statuses and reason are visible without horizontal scrolling
