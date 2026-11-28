# ADR-001: Exact money and rounding

Status: Accepted (2026-11-27); amended 2026-11-28

## Context
The engineering standards require exact money: an exact representation of monetary
values, a repayment schedule whose total reconciles to principal plus interest, and a
documented rounding rule. The PRD gives the loan account and schedule to core banking,
which is simulated in this MVP. The reference prototype prices personal loans with an
add-on rate per month by risk grade and a 2% processing fee, but computes with
floating point: for ₱120,000 over 36 months at grade C it shows ₱5,253.33 a month and a
total of ₱189,120.00, while 36 × ₱5,253.33 is ₱189,119.88.

## Decision
- R1: Amounts are stored as PostgreSQL `numeric(15,2)` (pesos and centavos); rates as `numeric(7,4)` percent. No `real`, `double precision` or JavaScript `number` holds money.
- R2: All money arithmetic uses decimal.js through one shared money helper in packages/core. A TypeORM transformer maps `numeric` columns to and from that type.
- R3: API requests and responses carry amounts and rates as decimal strings, for example `"120000.00"`.
- R4: Interest is add-on: principal × monthly rate for the grade × tenor in months, kept exact. Total of payments = principal + interest.
- R5: Each instalment is total ÷ tenor, rounded half-up to the centavo, for instalments 1 to n−1. The last instalment is total minus the sum of the others. The principal part of each instalment follows the same rule; the interest part is the instalment minus its principal part.
- R6: A schedule is rejected at creation unless the sum of instalments equals the total, the sum of principal parts equals the principal, and the sum of interest parts equals the interest, to the centavo.
- R7: The schedule is computed by the simulated core banking service, not by the lending modules.
- R8: The processing fee is 2% of principal, rounded half-up to the centavo.

Worked example, ₱120,000 over 36 months at grade C (1.6% a month):

| Item | Amount |
|---|---|
| Interest (R4) | ₱69,120.00 |
| Total of payments | ₱189,120.00 |
| Instalments 1–35 (R5) | ₱5,253.33 |
| Instalment 36 (R5) | ₱5,253.45 |
| Principal parts | 35 × ₱3,333.33 + ₱3,333.45 = ₱120,000.00 |
| Interest parts | 36 × ₱1,920.00 = ₱69,120.00 |
| Processing fee (R8) | ₱2,400.00 |

## Consequences
Every total can be recomputed from stored components, and the reconciliation in R6 is a
test as well as a runtime check. The last instalment differs from the others by a few
centavos, which the loan account screen and the disclosure statement must show rather
than hide. Changing the pricing method later (for example to a declining balance)
changes the core simulator only.

## Amendments

### 2026-11-28: interest rounding (R4)
R4 gains this rule: "When the exact interest is not a whole number of centavos, it is
rounded half-up to the centavo before the total of payments is formed." The product owner
chose it. R1 stores amounts as `numeric(15,2)`, and add-on interest can have more decimals
even on a whole-peso principal: ₱120,001.00 × 1.6% × 36 is ₱69,120.576, which cannot be
stored. Half-up matches R5 and R8.

Example, ₱20,001.25 over 6 months at grade B (1.4% a month): exact interest ₱1,680.105,
rounded interest ₱1,680.11, total of payments ₱21,681.36.

### 2026-11-28: processing fee rate (R8)
The core takes the processing fee rate from the caller on each call, as
`processingFeeRatePercent` (a decimal string from 0 to 100, at most four decimal places).
The 2% in R8 is personal loan v1's rate, which the lending side passes. The rounding in R8
is unchanged: half-up to the centavo. This came with the approved 4a proposal
(`aim-7-8-simulated-core-and-disbursement`): it keeps the fee rate as product data
(architecture P1), so a product with another rate needs no change to the core.
