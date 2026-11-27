# Spec Delta

## ADDED Requirements

### Requirement: The seed creates scorecard v1 for the personal loan
The seed SHALL create scorecard version "v1" for personal loan version 1. Its content: base 552 points; credit history 10 points per year, counting at most 8 years; bureau file full +45, thin +5, none −10; debt-to-income below 25% +45, 25% to below 35% +25, 35% to below 45% 0, 45% or above −35; employed +30, self-employed 0; recent missed payment −40, none 0; recommended amount 4 times verified monthly income, rounded down to ₱10,000.00.

#### Scenario: Scorecard v1 content
- **WHEN** the seed has run
- **THEN** scorecard "v1" exists for personal loan version 1 with exactly the points, debt-to-income bands, income multiple and rounding step above
- **AND** its ratio boundaries, income multiple and rounding step are stored as exact decimal strings ("0.25", "0.35", "0.45", "4", "10000.00")

## MODIFIED Requirements

### Requirement: Every seeded record carries the tenant id
Every record the seed creates SHALL carry the WhiteBank tenant id, and the database SHALL refuse such records without a tenant id.

#### Scenario: Tenant id on every record
- **WHEN** the seed has run
- **THEN** every staff user, approval authority, applicant, product, product rate, rule set and scorecard record has the WhiteBank tenant id

#### Scenario: Record without a tenant is refused
- **WHEN** an applicant record without a tenant id is inserted
- **THEN** the database refuses it

### Requirement: Published product versions and rule sets cannot be changed
The database SHALL refuse to update or delete a product version, its rates, a rule set or a scorecard once stored, so that a decision can always be reproduced against the exact version it used. A change SHALL be made by adding a new version.

#### Scenario: Editing rule set v1 is refused
- **GIVEN** rule set "v1" exists
- **WHEN** an update to its content is attempted directly in the database
- **THEN** the database refuses it and rule set "v1" is unchanged

#### Scenario: Editing scorecard v1 is refused
- **GIVEN** scorecard "v1" exists
- **WHEN** an update or delete of it is attempted directly in the database
- **THEN** the database refuses it and scorecard "v1" is unchanged

#### Scenario: The API's database login cannot change published versions
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate a product version, its rates, a rule set or a scorecard
- **THEN** each attempt is refused with a permission error and the rows are unchanged

#### Scenario: Deleting the product version is refused
- **GIVEN** personal loan version 1 exists
- **WHEN** deleting it is attempted directly in the database
- **THEN** the database refuses it
