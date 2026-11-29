# decision-recheck Specification

## Purpose
Lets a loan officer re-check the one simulated service (credit bureau or KYC/AML) that was unavailable when a case was referred, once it is back, appending a new immutable decision record so the case can be reviewed on evidence instead of only declined.

## Requirements

### Requirement: A loan officer re-checks the service that was unavailable
On a REFERRED case whose current decision recorded the credit bureau or KYC/AML as unavailable, a loan officer SHALL be able to re-check that service. Only the named service SHALL be called. A successful re-check SHALL append one decision record of kind re-check, leave the case REFERRED, raise its version by one, and answer 200 with the case.

#### Scenario: Bureau back, Maria Santos re-checked
- **GIVEN** Maria Santos's F1 application was submitted while the simulated credit bureau was in outage, so the case is REFERRED with `REF_BUREAU_UNAVAILABLE`, no score and no grade, at version 3
- **AND** the credit bureau has been set back to normal
- **WHEN** Paolo Tan re-checks the credit bureau on her case from version 3
- **THEN** the response is 200 and the case is still REFERRED, at version 4
- **AND** its newest decision record is a re-check of the credit bureau by Paolo Tan, Loan officer, with score 742, grade A, outcome AUTO_APPROVED, no reason codes and recommended terms "150000.00" over 24 months
- **AND** its earlier decision record is unchanged: REFERRED with `REF_BUREAU_UNAVAILABLE`, no score and no grade

#### Scenario: KYC/AML back
- **GIVEN** Maria Santos's case was REFERRED with `REF_KYC_AML_UNAVAILABLE`, score 742 and grade A, because the simulated KYC/AML service was in outage
- **AND** KYC/AML has been set back to normal
- **WHEN** Paolo Tan re-checks KYC/AML on her case
- **THEN** the newest decision record is a re-check of KYC/AML with identity verified, no sanctions match, score 742, grade A and outcome AUTO_APPROVED
- **AND** its credit bureau result is the one stored in the earlier record, with the same time, because the bureau was not called again

#### Scenario: Joel Reyes's re-check keeps his referral reasons
- **GIVEN** Joel Reyes's F2 application was REFERRED with `REF_BUREAU_UNAVAILABLE` because the credit bureau was in outage, and the bureau is back
- **WHEN** Paolo Tan re-checks the credit bureau
- **THEN** the newest decision record has score 612, grade C, outcome REFERRED, the reason codes `REF_THIN_FILE` and `REF_SCORE_BAND`, and recommended terms "160000.00" over 24 months

#### Scenario: KYC/AML re-check finds the identity not verified
- **GIVEN** a case referred with `REF_KYC_AML_UNAVAILABLE`, score 742 and grade A, and the simulated KYC/AML service now answers that the applicant's identity is not verified and there is no sanctions match
- **WHEN** Paolo Tan re-checks KYC/AML
- **THEN** the newest decision record has outcome REFERRED with `REF_IDENTITY_NOT_VERIFIED`
- **AND** a recommendation to approve is refused with 409 `NOT_APPROVABLE` saying the identity was not verified

#### Scenario: Referred after a bureau timeout
- **GIVEN** Maria Santos's case was REFERRED with `REF_BUREAU_UNAVAILABLE`, recorded as a timeout, and the credit bureau is back in normal mode
- **WHEN** Paolo Tan re-checks the credit bureau
- **THEN** the newest decision record has score 742 and grade A

### Requirement: A re-check changes only the re-checked service's result
A re-check SHALL decide again from the inputs, decision date and the other service's result stored in the record it re-checks, with that record's product, rule set, scorecard and engine versions. Only the re-checked service's result SHALL be new.

#### Scenario: Versions of the record it re-checks
- **GIVEN** Maria Santos's case was referred on a bureau outage with scorecard v1
- **AND** a scorecard v2 with different points has since been added for personal loan v1
- **WHEN** Paolo Tan re-checks the credit bureau
- **THEN** the re-check record names "personal loan v1", "rule set v1" and "scorecard v1" and has score 742

#### Scenario: Inputs and decision date are carried over
- **GIVEN** a case referred on a bureau outage on one day
- **WHEN** it is re-checked on a later day
- **THEN** the re-check record's amount, tenor, incomes, age and decision date equal those of the record it re-checks, and its own recorded time is the time of the re-check

### Requirement: When both services were unavailable, each is re-checked on its own
When the current decision recorded both services as unavailable, each re-check SHALL name one service and SHALL carry the other's stored failure, so the case stays not approvable until both have been re-checked.

#### Scenario: Both down, then each comes back
- **GIVEN** Maria Santos's case was REFERRED with `REF_BUREAU_UNAVAILABLE` and `REF_KYC_AML_UNAVAILABLE` because both services were in outage
- **AND** only the credit bureau is back
- **WHEN** Paolo Tan re-checks the credit bureau
- **THEN** the newest decision record has score 742, grade A, outcome REFERRED and `REF_KYC_AML_UNAVAILABLE`, with KYC/AML still recorded as unavailable
- **AND** a recommendation to approve is refused with 409 `NOT_APPROVABLE` saying the sanctions screening did not run
- **AND WHEN** KYC/AML is back and Paolo Tan re-checks KYC/AML
- **THEN** the newest decision record has outcome AUTO_APPROVED, and it names the bureau re-check record as the record it re-checks

### Requirement: The newest decision record is the case's current decision
A case's current decision SHALL be its newest decision record. The case's score, grade, reasons and recommended terms, whether it can be recommended for approval, the grade an approval carries and the grade an offer is priced at SHALL all come from the current decision.

#### Scenario: Re-checked case is recommended, approved and offered
- **GIVEN** Maria Santos's bureau-outage case was re-checked to score 742 and grade A, with recommended terms "150000.00" over 24 months
- **WHEN** Paolo Tan recommends approval of the recommended terms
- **THEN** the case is RECOMMENDED with "Approve ₱150,000.00 over 24 months", marked as matching the automated recommendation
- **AND WHEN** Rina Aquino approves it
- **THEN** the case is APPROVED at grade A with the authority applied "up to ₱1,000,000.00 for grades A, B, C"
- **AND WHEN** Paolo Tan prepares the offer
- **THEN** the offer is quoted at grade A's monthly rate

#### Scenario: Database checks an approval against the current decision
- **GIVEN** a case whose automated decision has no grade and whose re-check record has grade A
- **WHEN** an approval of it recorded at grade A is inserted directly in the database, with a valid recommendation and authority
- **THEN** the database accepts it
- **AND** the same approval recorded with no grade or with grade B is refused

#### Scenario: Database checks an offer against the current decision
- **GIVEN** a case whose re-check record has grade A and that was approved at grade A
- **WHEN** an offer for it at grade B is inserted directly in the database
- **THEN** the database refuses it

### Requirement: A re-check that finds a decline leaves the case decline-only
When the current decision is a re-check whose outcome is AUTO_DECLINED, the case SHALL stay REFERRED and SHALL NOT be recommended for approval or a counter-offer. The refusal SHALL be 409 `NOT_APPROVABLE` with the detail "The re-check found a reason to decline this case, so it can't be approved. Recommend a decline." A decline SHALL still be accepted.

#### Scenario: KYC/AML re-check finds a sanctions match
- **GIVEN** Ramon Cruz's application was REFERRED with `REF_KYC_AML_UNAVAILABLE` because KYC/AML was in outage
- **AND** KYC/AML is back
- **WHEN** Paolo Tan re-checks KYC/AML
- **THEN** the case is still REFERRED and its newest decision record has outcome AUTO_DECLINED with `KO_SANCTIONS`, no score and no grade
- **AND** a recommendation to approve, or a counter-offer, is refused with 409 `NOT_APPROVABLE` and the detail "The re-check found a reason to decline this case, so it can't be approved. Recommend a decline."
- **AND** a recommendation to decline with a reason code and note is accepted

#### Scenario: Bureau re-check scores in the decline band
- **GIVEN** a case referred on a bureau outage whose applicant's simulated bureau report gives a score of 577
- **WHEN** Paolo Tan re-checks the credit bureau
- **THEN** the newest decision record has outcome AUTO_DECLINED with `DECLINE_SCORE_BAND` and grade D
- **AND** a recommendation to approve is refused with 409 `NOT_APPROVABLE`

### Requirement: A re-check while the service is still down changes nothing
When the re-checked service is still unavailable (outage, or no answer within the service timeout), the re-check SHALL be refused with 503 `DEPENDENCY_UNAVAILABLE`, with a detail naming the simulated service and the cause and saying to try again. It SHALL store nothing and leave the version unchanged.

#### Scenario: Bureau still in outage
- **GIVEN** Maria Santos's case is REFERRED with `REF_BUREAU_UNAVAILABLE` at version 3, and the credit bureau is still in outage
- **WHEN** Paolo Tan re-checks the credit bureau
- **THEN** the response is 503 with code `DEPENDENCY_UNAVAILABLE` and the detail "Credit bureau (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back."
- **AND** the case is REFERRED at version 3 with one decision record

#### Scenario: Bureau still timing out
- **GIVEN** the credit bureau is in timeout mode with a service timeout of 2 seconds
- **WHEN** Paolo Tan re-checks the credit bureau on an outage-referred case
- **THEN** the response arrives after about 2 seconds with 503 `DEPENDENCY_UNAVAILABLE` naming the cause "timeout", and nothing is stored

#### Scenario: Same key works once the service is back
- **GIVEN** a re-check with key K was refused with 503 because the bureau was still in outage
- **WHEN** the bureau is back and the same request with key K is sent
- **THEN** the response is 200 and one re-check record is stored

### Requirement: Only a loan officer re-checks, only an outage referral, from the current version
The system SHALL refuse a re-check from any role but loan officer with 403 `ROLE_NOT_ALLOWED`, and on a case that is not REFERRED, or whose current decision did not record the named service as unavailable, with 409 `RECHECK_NOT_AVAILABLE`. A stale version SHALL get 409 `CONCURRENT_UPDATE`. A refused re-check SHALL call no service and store nothing.

#### Scenario: Other roles cannot re-check
- **GIVEN** Maria Santos's case is REFERRED with `REF_BUREAU_UNAVAILABLE`
- **WHEN** Rina Aquino (approver), Marco Bautista (loan operations) and Ella Reyes (loan operations supervisor) each re-check the credit bureau
- **THEN** each response is 403 with code `ROLE_NOT_ALLOWED`, and the case has one decision record

#### Scenario: Case not referred
- **GIVEN** Maria Santos's case is AUTO_APPROVED
- **WHEN** Paolo Tan re-checks the credit bureau on it
- **THEN** the response is 409 with code `RECHECK_NOT_AVAILABLE` and the detail "A re-check is only for a referred case whose decision recorded this simulated service as unavailable."

#### Scenario: Referred, but the service answered
- **GIVEN** Joel Reyes's case is REFERRED with `REF_THIN_FILE` and `REF_SCORE_BAND`, decided with both services answering
- **WHEN** Paolo Tan re-checks the credit bureau
- **THEN** the response is 409 with code `RECHECK_NOT_AVAILABLE` and nothing is stored

#### Scenario: Already re-checked
- **GIVEN** Maria Santos's bureau-outage case was re-checked successfully
- **WHEN** Paolo Tan re-checks the credit bureau again with a new key
- **THEN** the response is 409 with code `RECHECK_NOT_AVAILABLE`, and the case has two decision records

#### Scenario: Case recommended for a decline
- **GIVEN** Maria Santos's bureau-outage case is RECOMMENDED with a recommendation to decline
- **WHEN** Paolo Tan re-checks the credit bureau
- **THEN** the response is 409 with code `RECHECK_NOT_AVAILABLE`

#### Scenario: Re-checking from a stale page
- **GIVEN** Maria Santos's bureau-outage case is at version 4
- **WHEN** Paolo Tan re-checks the credit bureau starting from version 3
- **THEN** the response is 409 with code `CONCURRENT_UPDATE` telling him to reload the case, and nothing is stored

#### Scenario: Invalid re-check request
- **WHEN** a re-check names the service "payroll", names no service, has no version, or carries an extra field "score"
- **THEN** each response is 422 `VALIDATION_FAILED` naming the field, and nothing is stored

### Requirement: Re-checking is idempotent and one at a time
Every re-check SHALL carry an `Idempotency-Key` header holding a UUID, or be refused with 422. A repeat with the same key, body and user SHALL return the original result with 200 and `Idempotent-Replayed: true`, storing nothing new. The same key with a different body or user SHALL get 409 `IDEMPOTENCY_KEY_REUSED`. Of two re-checks from one version, exactly one SHALL be stored.

#### Scenario: Same re-check sent twice
- **GIVEN** Paolo Tan re-checked the credit bureau on Maria Santos's case with key K
- **WHEN** the same request with key K is sent again
- **THEN** the response is 200 with the header `Idempotent-Replayed: true`, and the case has exactly one re-check record

#### Scenario: Same key, different service
- **GIVEN** a re-check of the credit bureau was made with key K
- **WHEN** a re-check of KYC/AML with key K is sent
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED` and nothing changes

#### Scenario: Missing idempotency key
- **WHEN** a re-check is sent without an `Idempotency-Key` header
- **THEN** the response is 422 with a field error for "Idempotency-Key"

#### Scenario: Two re-checks at the same time
- **GIVEN** Maria Santos's bureau-outage case is at version 3 and the bureau is back
- **WHEN** two re-checks of the credit bureau with different keys, both from version 3, are sent at the same moment
- **THEN** exactly one re-check record is stored and the case is at version 4
- **AND** the other is refused with 409 and code `CONCURRENT_UPDATE`

### Requirement: The database keeps re-check records in one line per case
The database SHALL refuse a re-check record that does not follow the case's newest record, that re-checks a record already re-checked, whose inputs, other service's result or versions differ from the record it re-checks, that re-runs a service the re-checked record had as available, or whose case is not REFERRED. Re-check records SHALL be append-only like every decision record.

#### Scenario: Second re-check of the same record is refused
- **GIVEN** a case's automated decision has been re-checked once
- **WHEN** another re-check record of that same automated decision is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Re-check record with other versions or inputs is refused
- **WHEN** a re-check record whose scorecard, or whose amount, differs from the record it re-checks is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Re-check of a service that answered is refused
- **GIVEN** a decision record whose credit bureau result is available
- **WHEN** a re-check record of the credit bureau for it is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Re-check record on a case that is not referred
- **GIVEN** a case whose decision recorded the bureau as unavailable and that is now RECOMMENDED
- **WHEN** a re-check record for it is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Editing a re-check record is refused
- **GIVEN** a stored re-check record
- **WHEN** an update of its grade, or a delete of it, is attempted with the API's database login
- **THEN** each attempt is refused and the record is unchanged

### Requirement: The case data shows every decision record and its labels
The case's API data SHALL give the automated decision and the current decision separately, and SHALL list all decision records newest first. Each record SHALL show its kind (automated decision or re-check), its time, and for a re-check the service re-checked and who asked, with their role. Every service result in every record SHALL be labelled simulated with the service's name.

#### Scenario: Records listed after a re-check
- **GIVEN** Maria Santos's bureau-outage case was re-checked by Paolo Tan
- **WHEN** her case is read from the API
- **THEN** it lists two decision records, newest first: a re-check of the credit bureau by Paolo Tan, Loan officer, and the automated decision
- **AND** its automated decision is REFERRED with `REF_BUREAU_UNAVAILABLE`, and its current decision is the re-check with score 742 and grade A
- **AND** each service result in both records is marked simulated with its service's name

#### Scenario: A case never re-checked
- **WHEN** Joel Reyes's F2 case is read from the API
- **THEN** its automated decision and its current decision are the same record, and it lists one decision record

### Requirement: The case list shows the current decision
The case list SHALL show each case's grade and first reason from its current decision, and its status from the case.

#### Scenario: Case list after a re-check
- **GIVEN** Maria Santos's bureau-outage case was re-checked to grade A with no referral reasons
- **WHEN** Paolo Tan opens the case list
- **THEN** her case shows status "Referred for review", grade A and no reason

#### Scenario: Case list after a re-check that keeps reasons
- **GIVEN** Joel Reyes's bureau-outage case was re-checked to grade C with `REF_THIN_FILE` and `REF_SCORE_BAND`
- **WHEN** Paolo Tan opens the case list
- **THEN** his case shows grade C and the reason "Thin credit bureau file: 1 trade line."

### Requirement: The case page offers the re-check to a loan officer
For a loan officer on a REFERRED case whose current decision recorded a service as unavailable, the case page SHALL offer "Re-check credit bureau" or "Re-check KYC/AML", one per such service. It SHALL ask for confirmation first, say what happened afterwards, and work at 360 px and 1280 px wide. No other role or case SHALL get the action.

#### Scenario: Re-check from the case page
- **GIVEN** Paolo Tan opens Maria Santos's REFERRED case with `REF_BUREAU_UNAVAILABLE`, and the bureau is back
- **WHEN** he presses "Re-check credit bureau" and confirms
- **THEN** the page says the credit bureau was re-checked, with score 742 and grade A, and that he can now recommend on the case
- **AND** the decision section shows the re-check, by Paolo Tan with its time and a "Simulated" label on the credit bureau result, and lists the earlier record as the automated decision

#### Scenario: Re-check results read plainly
- **WHEN** a re-check's outcome is shown on the case page
- **THEN** AUTO_APPROVED reads "<service> re-checked: no referral reasons remain", REFERRED reads "<service> re-checked: still referred" followed by its reasons, and AUTO_DECLINED reads "<service> re-checked: found a reason to decline" followed by its reasons, where <service> is "Credit bureau" or "KYC/AML"
- **AND** none of them reads as a status: the case's status stays "Referred for review"

#### Scenario: Cancelling the confirmation sends nothing
- **WHEN** Paolo Tan presses "Re-check credit bureau" and then "Cancel" in the confirmation
- **THEN** nothing is sent and the case is unchanged

#### Scenario: Service still down, shown on the page
- **GIVEN** the credit bureau is still in outage
- **WHEN** Paolo Tan confirms "Re-check credit bureau"
- **THEN** the page says the simulated credit bureau is still unavailable, nothing was changed, and to try again when it is back

#### Scenario: Re-check found a decline, shown on the page
- **GIVEN** Ramon Cruz's case was re-checked and the re-check found `KO_SANCTIONS`
- **WHEN** Paolo Tan views the case
- **THEN** the page shows the re-check's reason and says the case can only be recommended for a decline

#### Scenario: No re-check action for others
- **WHEN** Rina Aquino opens Maria Santos's bureau-outage case, or Paolo Tan opens Joel Reyes's case referred with both services answering
- **THEN** no re-check action is shown

#### Scenario: Re-check at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Paolo Tan opens Maria Santos's bureau-outage case
- **THEN** the "Re-check credit bureau" action and its confirmation are usable without horizontal scrolling
