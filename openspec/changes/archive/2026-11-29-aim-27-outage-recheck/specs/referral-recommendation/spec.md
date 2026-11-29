# Spec Delta

## MODIFIED Requirements

### Requirement: Only a priced and screened case can be recommended for approval
The system SHALL refuse a recommendation to approve, or a counter-offer, on a case whose current decision (decision-recheck capability) has no risk grade, an unverified identity, a sanctions screening that did not complete, or is a re-check that found a decline, with 409 `NOT_APPROVABLE` and a detail saying why and what to do next. A decline SHALL still be accepted. Approving SHALL also be refused with 422 when the current decision has no recommended terms.

#### Scenario: Case referred because the bureau was unavailable
- **GIVEN** Maria Santos's case was REFERRED with `REF_BUREAU_UNAVAILABLE` and has no score or grade
- **WHEN** Paolo Tan recommends approval, or a counter-offer
- **THEN** the response is 409 with code `NOT_APPROVABLE` and the detail "This case has no risk grade because the credit bureau was unavailable, so it can't be priced or approved yet. Re-check the credit bureau once it is back, or recommend a decline."
- **AND** a recommendation to decline with a reason code and note is accepted

#### Scenario: Case referred because KYC/AML was unavailable
- **GIVEN** Maria Santos's case was REFERRED with `REF_KYC_AML_UNAVAILABLE`, score 742 and grade A
- **WHEN** Paolo Tan recommends approval
- **THEN** the response is 409 with code `NOT_APPROVABLE` and the detail "The sanctions screening did not run because the KYC/AML service was unavailable, so this case can't be approved yet. Re-check KYC/AML once it is back, or recommend a decline."

#### Scenario: Case whose identity was not verified
- **GIVEN** a case REFERRED with `REF_IDENTITY_NOT_VERIFIED`
- **WHEN** Paolo Tan recommends a counter-offer
- **THEN** the response is 409 with code `NOT_APPROVABLE` and a detail saying the identity was not verified

#### Scenario: Re-checked case becomes approvable
- **GIVEN** Maria Santos's case was REFERRED with `REF_BUREAU_UNAVAILABLE` and has since been re-checked to score 742 and grade A
- **WHEN** Paolo Tan recommends approval
- **THEN** the response is 200 and the case is RECOMMENDED

#### Scenario: No recommended terms to approve
- **GIVEN** a REFERRED case whose decision recommended no amount because verified income supports less than the product minimum
- **WHEN** Paolo Tan recommends approval
- **THEN** the response is 422 with a field error for "decision" reading "There are no recommended terms to approve. Make a counter-offer or recommend a decline."
