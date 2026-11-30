# Spec Delta

## MODIFIED Requirements

### Requirement: The case page shows the whole case clearly
The case page SHALL show the reference, the applicant (name, customer reference, age), the product version, amount and tenor in pesos to the centavo, declared and verified income, the status label, the consents, the decision summary and the history, across its four tabs. Approved, referred and declined outcomes SHALL each read clearly. The page SHALL work at 360 px and 1280 px wide.

#### Scenario: Referred case page
- **GIVEN** Joel Reyes's application is REFERRED
- **WHEN** Paolo Tan opens its case page
- **THEN** the Overview shows "Referred for review" and "₱200,000.00 over 24 months"
- **AND** the Decision tab shows the reasons for the referral and the History tab shows the history

#### Scenario: Case page at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** a case page is opened and each of its tabs is opened in turn
- **THEN** the outcome, amounts, reasons and history are readable without horizontal scrolling

#### Scenario: Landing page leads to the cases
- **WHEN** a signed-in staff user opens the staff console's root address, which opens the case list
- **THEN** "Case list" is a working link, and for the loan officer "New application" is a working link as well
