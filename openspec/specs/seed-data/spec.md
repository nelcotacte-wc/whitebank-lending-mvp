# seed-data Specification

## Purpose

Defines the synthetic reference data the system starts with: the WhiteBank tenant, seeded staff and their approval authorities, applicants, the personal loan product and rule set v1. Loading it again never duplicates or alters what is already there.

## Requirements

### Requirement: The seed creates the WhiteBank tenant and its staff
The seed SHALL create one tenant, WhiteBank, and six active staff users: one per role the MVP needs, with two approvers. Their emails are on the reserved `.test` domain. Each user's password SHALL be the configured demo password.

#### Scenario: Seeded staff exist with their roles
- **GIVEN** an empty database with migrations applied
- **WHEN** the seed runs
- **THEN** exactly these six staff users exist, each active and with this email and role:

| Name | Email | Role |
|---|---|---|
| Paolo Tan | paolo.tan@whitebank.test | loan officer |
| Rina Aquino | rina.aquino@whitebank.test | approver |
| Ben Castro | ben.castro@whitebank.test | approver |
| Marco Bautista | marco.bautista@whitebank.test | loan operations |
| Ella Reyes | ella.reyes@whitebank.test | loan operations supervisor |
| Leo Santiago | leo.santiago@whitebank.test | tenant administrator |

#### Scenario: Seeded passwords are stored only as hashes
- **WHEN** the seed has run
- **THEN** no stored staff record contains the demo password as plain text
- **AND** each seeded user can sign in with the demo password

### Requirement: The seed creates approval authorities for the approvers
The seed SHALL record an approval authority for each approver: Rina Aquino up to ₱1,000,000.00 for grades A, B and C; Ben Castro up to ₱250,000.00 for grades A, B and C. Amounts SHALL be stored exactly to the centavo. No other user SHALL have an approval authority.

#### Scenario: Approver authorities
- **WHEN** the seed has run
- **THEN** Rina Aquino's authority reads exactly "1000000.00" for grades A, B, C
- **AND** Ben Castro's reads exactly "250000.00" for grades A, B, C
- **AND** no other user has an authority

### Requirement: The seed creates the synthetic applicants
The seed SHALL create these six synthetic applicants, each with a synthetic customer reference: Maria Santos, Joel Reyes, Ramon Cruz, Liza Navarro, Nico Villareal and Rafael Gomez. No applicant record SHALL contain a real person's identifiers.

#### Scenario: Applicants exist
- **WHEN** the seed has run
- **THEN** exactly these six applicants exist, each with a unique customer reference that starts with "SYN-"

### Requirement: The seed creates personal loan product version 1
The seed SHALL create the personal loan product, version 1, as follows:
- Amount ₱20,000.00 to ₱500,000.00; tenor 6 to 36 months.
- Auto-approval limit ₱300,000.00.
- Monthly add-on rates by grade: A 1.2%, B 1.4%, C 1.6%, D 1.8%, E 2.0%.
- Processing fee 2% of principal.

All amounts and rates SHALL be stored exactly, as ADR-001 requires.

#### Scenario: Product limits and pricing
- **WHEN** the seed has run
- **THEN** personal loan version 1 has minimum amount "20000.00", maximum amount "500000.00", minimum tenor 6, maximum tenor 36 and auto-approval limit "300000.00"
- **AND** its monthly add-on rates are A "1.2000", B "1.4000", C "1.6000", D "1.8000", E "2.0000" percent
- **AND** its processing fee is "2.0000" percent

### Requirement: The seed creates rule set v1 for the personal loan
The seed SHALL create rule set version "v1" for personal loan version 1, built from mvp-definition §3:
- Knockouts: age 21–65, sanctions match, existing default.
- Referral triggers: debt-to-income above 40%, declared vs verified income differing by more than 15%, thin bureau file, amount above the auto-approval limit, score 600–699.
- Bands: approve at 700 or above, refer 600–699, decline below 600.
- Grades: A at 740 or above, B 700–739, C 600–699, D 560–599, E below 560.

#### Scenario: Rule set v1 content
- **WHEN** the seed has run
- **THEN** rule set "v1" exists for personal loan version 1
- **AND** it lists the three knockouts, the five referral triggers, the bands and the grade cut-offs above

### Requirement: The seed creates scorecard v1 for the personal loan
The seed SHALL create scorecard version "v1" for personal loan version 1. Its content: base 552 points; credit history 10 points per year, counting at most 8 years; bureau file full +45, thin +5, none −10; debt-to-income below 25% +45, 25% to below 35% +25, 35% to below 45% 0, 45% or above −35; employed +30, self-employed 0; recent missed payment −40, none 0; recommended amount 4 times verified monthly income, rounded down to ₱10,000.00.

#### Scenario: Scorecard v1 content
- **WHEN** the seed has run
- **THEN** scorecard "v1" exists for personal loan version 1 with exactly the points, debt-to-income bands, income multiple and rounding step above
- **AND** its ratio boundaries, income multiple and rounding step are stored as exact decimal strings ("0.25", "0.35", "0.45", "4", "10000.00")

### Requirement: Every seeded record carries the tenant id
Every record the seed creates SHALL carry the WhiteBank tenant id, and the database SHALL refuse such records without a tenant id.

#### Scenario: Tenant id on every record
- **WHEN** the seed has run
- **THEN** every staff user, approval authority, applicant, product, product rate, rule set and scorecard record has the WhiteBank tenant id

#### Scenario: Record without a tenant is refused
- **WHEN** an applicant record without a tenant id is inserted
- **THEN** the database refuses it

### Requirement: The seed can run again without changing anything
Running the seed again on a database that already has the seed data SHALL create no duplicates and SHALL leave every existing record, including password hashes, unchanged.

#### Scenario: Second run is a no-op
- **GIVEN** the seed has run once
- **WHEN** the seed runs a second time
- **THEN** the count of records in every seeded table is the same as after the first run
- **AND** every seeded record is identical to its state after the first run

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

### Requirement: The seed does not run in production mode
The seed SHALL refuse to run when the environment is production. It SHALL exit with an error that says why and SHALL write nothing.

#### Scenario: Seed in production mode
- **GIVEN** the environment is set to production
- **WHEN** the seed is started
- **THEN** it exits with a non-zero status and the message that seeding is disabled in production
- **AND** no record is written
