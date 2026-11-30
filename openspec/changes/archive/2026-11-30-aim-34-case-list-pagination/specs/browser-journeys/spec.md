# Spec Delta

## ADDED Requirements

### Requirement: Browser journeys count cases across pages
The browser journeys SHALL read the case list across all its pages, following "Show older cases" until it is gone, so that counting cases or looking for a case does not depend on how many cases the stack holds.

#### Scenario: A count that spans pages
- **GIVEN** the e2e stack holds more than 20 cases
- **WHEN** a journey counts the cases of an applicant before and after it submits a new application
- **THEN** the count rises by exactly one

#### Scenario: Older cases in the browser
- **GIVEN** the e2e stack holds more than 20 cases and Paolo Tan is signed in at 1280 px
- **WHEN** he opens the case list and chooses "Show older cases", then "Back to newest"
- **THEN** the older cases are shown and then the newest 20 again
