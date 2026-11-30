# admin-read-only-views Specification

## Purpose
The admin console's read-only views of who can sign in and what each role may do, and which credit policy versions decisions use, so the tenant administrator can see the settings behind the decisions without any way to change them here.

## Requirements

### Requirement: The admin console lists users and roles, read only
The admin console SHALL have a "Users and roles" page, labelled "Read only", listing each staff user of the tenant with name, email, role and active status, grouped under "Staff console" and "Admin console" headings with a count each, and, for each approver, the authority limit and the grades the approver may approve. The page SHALL never show a password, a password hash, a session, a token or a tenant id.

#### Scenario: Leo opens Users and roles
- **GIVEN** the seeded tenant and Leo Santiago signed in to the admin console
- **WHEN** he opens "Users and roles"
- **THEN** six users are listed under the headings "Staff console" (count 5) and "Admin console" (count 1), including "Paolo Tan", "paolo.tan@whitebank.test", "Loan officer" and "Active"
- **AND** "Leo Santiago" is listed under "Admin console" with "Tenant administrator"
- **AND** there is no separate Console column

#### Scenario: Approvers show their authority
- **GIVEN** the seeded approvers
- **WHEN** Leo Santiago views the list
- **THEN** "Rina Aquino" shows "Up to ₱1,000,000.00" for grades A, B and C, and "Ben Castro" shows "Up to ₱250,000.00" for grades A, B and C
- **AND** users who are not approvers show no authority

#### Scenario: An inactive user reads as inactive
- **GIVEN** a staff user whose active status is off
- **WHEN** Leo Santiago views the list
- **THEN** that user's status reads "Inactive", in words as well as colour

#### Scenario: No secrets on the page
- **WHEN** the page is shown
- **THEN** it contains no password, hash, session, token or tenant id, and says "Read only"

#### Scenario: Users and roles at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Leo Santiago opens the page
- **THEN** each user shows as a card with every field, and the page does not scroll sideways

### Requirement: The admin console shows the credit policy in force, read only
The admin console SHALL have a "Credit policy" page, labelled "Read only", showing the versions in force by name: the product (amount and tenor limits, auto-approval limit, processing fee and the monthly rate for each grade), the rule set (knockouts, referral triggers and decision bands) and the scorecard (points and grade bands). It SHALL say that every decision records these versions and can be replayed. Money SHALL come from exact strings and be shown to the centavo.

#### Scenario: The product in force
- **GIVEN** the seeded personal loan product, version 1
- **WHEN** Leo Santiago opens "Credit policy"
- **THEN** it shows amounts from "₱20,000.00" to "₱500,000.00", tenors from 6 to 36 months, an auto-approval limit of "₱300,000.00" and a processing fee of 2%
- **AND** it lists the monthly rate for grades A to E, from 1.2% for A to 2.0% for E

#### Scenario: The rule set in force
- **GIVEN** rule set version 1
- **WHEN** Leo Santiago opens the page
- **THEN** it lists the knockouts (age, sanctions match and an existing default), the referral triggers and the decision bands, approve from score 700 and refer from 600

#### Scenario: The scorecard in force
- **GIVEN** scorecard version 1
- **WHEN** Leo Santiago opens the page
- **THEN** it shows the base points, the points for each factor and the lowest score for each grade (A 740, B 700, C 600, D 560, E 0)

#### Scenario: Versions are named and the replay line is shown
- **WHEN** Leo Santiago opens the page
- **THEN** the product, the rule set and the scorecard are each named with their version
- **AND** a line says each decision records these versions and can be replayed

#### Scenario: Credit policy at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Leo Santiago opens the page
- **THEN** every section is readable without sideways scrolling

### Requirement: Both pages are labelled and open with the shell header
Each of the two pages SHALL show "Read only" next to its heading and open with the shell's page header (a context line with the role and name, a level-one heading), SHALL offer no control that edits anything, and SHALL be listed in the admin navigation.

#### Scenario: Header and label
- **GIVEN** Leo Santiago on "Users and roles" or "Credit policy"
- **WHEN** the page is shown
- **THEN** the context line reads "Tenant administrator · Leo Santiago", the heading is the page's name, and "Read only" is shown next to it

#### Scenario: Nothing to edit
- **WHEN** either page is shown
- **THEN** it has no form, no input and no button that changes data, and "Editing users" and "Editing credit policy" appear only in the shell's "Not in this release" group

### Requirement: The two admin endpoints return only the fields the pages show
`GET /api/v1/admin/users` SHALL return, for each staff user of the caller's tenant, only the id, display name, email, role, console, active status and, for an approver, the authority amount (an exact decimal string) and grades. `GET /api/v1/admin/credit-policy` SHALL return the product, rule set and scorecard in force, with money and rates as exact decimal strings. Neither SHALL return a password hash, session, token or tenant id.

#### Scenario: Users response fields
- **WHEN** Leo Santiago requests `/api/v1/admin/users`
- **THEN** each element has exactly the keys id, displayName, email, role, console, isActive and authority (null for a user who is not an approver)
- **AND** no element has a key or value that is a password hash, a session, a token or a tenant id

#### Scenario: Only the caller's tenant
- **GIVEN** a staff user who belongs to another tenant
- **WHEN** Leo Santiago requests the list
- **THEN** that user is not in the response

#### Scenario: Credit policy response
- **WHEN** Leo Santiago requests `/api/v1/admin/credit-policy`
- **THEN** the response names the product, rule set and scorecard versions in force, gives every amount and rate as a decimal string, and exposes no key that the page does not show

#### Scenario: Swagger documents both
- **WHEN** the API's Swagger document is read
- **THEN** both paths are listed under the admin console with the 401 and 403 answers
