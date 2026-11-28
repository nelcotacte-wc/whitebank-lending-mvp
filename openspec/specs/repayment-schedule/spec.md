# repayment-schedule Specification

## Purpose
Defines how a personal loan's interest, total of payments, instalments, principal and interest parts, processing fee and due dates are calculated and reconciled, exactly and to the centavo, as ADR-001 decides.

## Requirements

### Requirement: Interest is add-on and the total of payments is principal plus interest
The system SHALL calculate interest as principal × monthly add-on rate (percent ÷ 100) × tenor in months, in exact decimal arithmetic, rounded half-up to the centavo when it isn't a whole number of centavos (ADR-001 R4 and its 2026-11-28 amendment). The total of payments SHALL be principal plus that interest.

#### Scenario: ADR-001 worked example
- **GIVEN** principal 120000.00, monthly add-on rate 1.6000% (grade C) and 36 months
- **WHEN** the schedule is calculated
- **THEN** interest is 69120.00 and the total of payments is 189120.00

#### Scenario: Interest that is not a whole number of centavos rounds half-up
- **GIVEN** principal 20001.25, monthly add-on rate 1.4000% and 6 months
- **WHEN** the schedule is calculated
- **THEN** interest is 1680.11 (from 1680.105) and the total of payments is 21681.36

### Requirement: Instalments are rounded half-up with the remainder on the last
Instalments 1 to n−1 SHALL each be the total of payments ÷ tenor, rounded half-up to the centavo. The last instalment SHALL be the total of payments minus the sum of the others.

#### Scenario: ADR-001 worked example instalments
- **GIVEN** principal 120000.00, monthly add-on rate 1.6000% and 36 months
- **WHEN** the schedule is calculated
- **THEN** instalments 1 to 35 are 5253.33 and instalment 36 is 5253.45

#### Scenario: Rounding up makes the last instalment smaller
- **GIVEN** principal 20000.03, monthly add-on rate 1.2000% and 6 months
- **WHEN** the schedule is calculated
- **THEN** interest is 1440.00, instalments 1 to 5 are 3573.34 and instalment 6 is 3573.33

### Requirement: Principal and interest parts of each instalment
Principal parts 1 to n−1 SHALL each be principal ÷ tenor, rounded half-up to the centavo, and the last SHALL be the principal minus the sum of the others. Each instalment's interest part SHALL be the instalment minus its principal part.

#### Scenario: ADR-001 worked example parts
- **GIVEN** principal 120000.00, monthly add-on rate 1.6000% and 36 months
- **WHEN** the schedule is calculated
- **THEN** principal parts 1 to 35 are 3333.33, principal part 36 is 3333.45, and every interest part is 1920.00

#### Scenario: Parts when the last instalment is smaller
- **GIVEN** principal 20000.03, monthly add-on rate 1.2000% and 6 months
- **WHEN** the schedule is calculated
- **THEN** principal parts 1 to 5 are 3333.34, principal part 6 is 3333.33, and every interest part is 240.00

### Requirement: The processing fee is the product's fee rate of principal, rounded half-up
The system SHALL calculate the processing fee as principal × the product's processing fee rate (percent ÷ 100), rounded half-up to the centavo. For personal loan v1 the rate is 2.0000%.

#### Scenario: ADR-001 worked example fee
- **GIVEN** principal 120000.00 and processing fee rate 2.0000%
- **WHEN** the fee is calculated
- **THEN** the processing fee is 2400.00

#### Scenario: Fee on a half centavo rounds up
- **GIVEN** principal 20000.25 and processing fee rate 2.0000%
- **WHEN** the fee is calculated
- **THEN** the processing fee is 400.01 (from 400.005)

### Requirement: A schedule that does not reconcile is refused
The system SHALL refuse a schedule unless, to the centavo, the instalments sum to the total of payments, the principal parts sum to the principal, and the interest parts sum to the interest. It SHALL also refuse one with a negative principal or interest part. A refused schedule SHALL never be stored.

#### Scenario: Calculated schedules reconcile
- **GIVEN** the inputs of every other scenario in this spec
- **WHEN** each schedule is calculated and checked
- **THEN** each one reconciles and is accepted

#### Scenario: Instalments one centavo short
- **GIVEN** a schedule whose instalments sum to one centavo less than its total of payments
- **WHEN** it is checked
- **THEN** it is refused, naming the instalment sum as the part that does not reconcile

#### Scenario: Negative interest part
- **GIVEN** a schedule with an interest part of -0.01
- **WHEN** it is checked
- **THEN** it is refused, naming the negative interest part

### Requirement: Schedule inputs are exact and within range
The system SHALL accept only these inputs:
- a principal that is a decimal string greater than zero and at most 1000000000.00, with at most two decimal places;
- monthly add-on and processing fee rates that are decimal strings from 0 to 100 with at most four decimal places;
- a tenor that is a whole number of months from 1 to 360.

Anything else SHALL be refused, naming the input.

#### Scenario: Too many decimal places
- **GIVEN** principal "120000.001"
- **WHEN** a schedule is requested
- **THEN** it is refused, naming the principal

#### Scenario: Zero, negative or too large principal
- **GIVEN** principal "0.00", "-5.00" or "1000000000.01"
- **WHEN** a schedule is requested
- **THEN** it is refused, naming the principal

#### Scenario: Tenor that is not a whole number of months
- **GIVEN** a tenor of 0, 361 or 12.5 months
- **WHEN** a schedule is requested
- **THEN** it is refused, naming the tenor

### Requirement: Due dates are monthly from the value date
Instalment k's due date SHALL be the value date plus k calendar months, on the value date's day of the month. When that month has fewer days, the due date SHALL be the month's last day. The maturity date SHALL be the last instalment's due date.

#### Scenario: Value date mid-month
- **GIVEN** value date 2026-12-15 and 6 months
- **WHEN** the schedule is calculated
- **THEN** its due dates are 2027-01-15, 2027-02-15, 2027-03-15, 2027-04-15, 2027-05-15 and 2027-06-15, and maturity is 2027-06-15

#### Scenario: Value date at a month's end
- **GIVEN** value date 2027-01-31 and 6 months
- **WHEN** the schedule is calculated
- **THEN** its due dates are 2027-02-28, 2027-03-31, 2027-04-30, 2027-05-31, 2027-06-30 and 2027-07-31
