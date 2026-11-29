# simulated-service-modes Specification

## Purpose
Lets the tenant administrator see and switch each simulated service's fault mode while the API runs, within a per-administrator limit, and keeps an append-only record of every change, tied to the tenant, including the reset a restart makes. The modes and what each one does to a service are specified in `simulated-services`, `simulated-core-banking`, `simulated-disbursement` and `simulated-e-signature`.

## Requirements

### Requirement: The tenant administrator sees each simulated service's mode
The system SHALL let the tenant administrator read, for each of the five simulated services (credit bureau, KYC/AML, core banking, disbursement, e-signature), its current fault mode, its start-up mode, the modes it allows and its most recent mode change, if any. Each service SHALL be labelled as simulated, with its name. Core banking SHALL allow `normal`, `outage`, `timeout` and `timeout_after_commit`; the other four SHALL allow `normal`, `outage` and `timeout`.

#### Scenario: Leo reads the modes after a default start
- **GIVEN** the API started with no fault mode configured
- **AND** Leo Santiago has an admin console session
- **WHEN** he reads the simulated services
- **THEN** the response is 200 and lists the five services, each marked simulated, with its name, current mode `normal` and start-up mode `normal`
- **AND** core banking allows `normal`, `outage`, `timeout` and `timeout_after_commit`, and each other service allows `normal`, `outage` and `timeout`

#### Scenario: Start-up mode differs from the default
- **GIVEN** the API started with core banking configured as `timeout`
- **WHEN** Leo Santiago reads the simulated services
- **THEN** core banking's current mode and start-up mode are both `timeout`

### Requirement: The tenant administrator changes a service's mode while the API runs
The system SHALL let the tenant administrator set one simulated service to one of its allowed modes. The new mode SHALL apply to every call to that service that starts after the change is answered, with no restart. It SHALL NOT change any other service's mode. The response SHALL return the service with its new current mode.

#### Scenario: Bureau switched to outage, then an application is submitted
- **GIVEN** the credit bureau is in mode `normal`
- **WHEN** Leo Santiago sets the credit bureau to `outage`, and Paolo Tan then submits a new application for an applicant with no open application
- **THEN** the change is answered 200 with the credit bureau in mode `outage`
- **AND** the case is Referred, with the bureau call recorded as unavailable with cause "outage" and labelled simulated in its decision record
- **AND** the KYC/AML call is answered normally

#### Scenario: Bureau switched back to normal
- **GIVEN** Leo Santiago set the credit bureau to `outage`
- **WHEN** he sets it back to `normal`, and Paolo Tan then submits a new application for an applicant with no open application
- **THEN** the bureau call is answered normally and is not recorded as unavailable

#### Scenario: Core banking switched to timeout after commit
- **GIVEN** core banking is in mode `normal`
- **WHEN** Leo Santiago sets core banking to `timeout_after_commit`
- **THEN** the change is answered 200, and core banking's current mode is `timeout_after_commit`
- **AND** the other four services keep their modes

#### Scenario: A call already running keeps its mode
- **GIVEN** KYC/AML is in mode `timeout`, and a KYC/AML call has started and not yet been answered
- **WHEN** Leo Santiago sets KYC/AML to `normal` before that call's deadline passes
- **THEN** the running call still fails at its deadline as unavailable with cause "timeout"
- **AND** the next KYC/AML call is answered normally

#### Scenario: Setting the mode a service already has
- **GIVEN** e-signature is in mode `normal`
- **WHEN** Leo Santiago sets e-signature to `normal`
- **THEN** the response is 200 with e-signature in mode `normal`, and no mode change is recorded

### Requirement: Only a service's allowed modes are accepted
The system SHALL refuse to change a mode when the request names a mode the service does not allow, names no mode, or carries fields the endpoint does not accept. It SHALL answer 422 `VALIDATION_FAILED`, with `mode` (or the unknown field) in the `errors` list. A service the system does not have SHALL get 404 `NOT_FOUND`. A refused request SHALL change no mode and record nothing.

#### Scenario: Unknown mode
- **WHEN** Leo Santiago sets the credit bureau to `broken`
- **THEN** the response is 422 `VALIDATION_FAILED` naming `mode`
- **AND** the credit bureau's mode is unchanged, and no mode change is recorded

#### Scenario: Timeout after commit is only for core banking
- **WHEN** Leo Santiago sets the credit bureau, KYC/AML, disbursement or e-signature to `timeout_after_commit`
- **THEN** each response is 422 `VALIDATION_FAILED` naming `mode`, and no mode changes

#### Scenario: Missing mode and an extra field
- **WHEN** Leo Santiago sends a change for core banking with no mode, and then one with a mode of `outage` and an extra field `reason`
- **THEN** both responses are 422 `VALIDATION_FAILED`, and core banking's mode is unchanged

#### Scenario: Unknown service
- **WHEN** Leo Santiago sets a service named `payroll` to `outage`
- **THEN** the response is 404 `NOT_FOUND` as a problem detail, and no mode changes

### Requirement: Only the tenant administrator reads or changes simulated service modes
The system SHALL allow reading the modes, changing a mode and reading the mode changes only for the tenant administrator, on an admin console session. Every staff role SHALL get 403 `ROLE_NOT_ALLOWED`. A request without a valid session SHALL get 401. A refused request SHALL return no mode data, change no mode and record nothing.

#### Scenario: Staff roles cannot change a mode
- **GIVEN** staff console sessions for Paolo Tan (loan officer), Rina Aquino (approver), Marco Bautista (loan operations) and Ella Reyes (loan operations supervisor)
- **WHEN** each sets the credit bureau to `outage`
- **THEN** each response is 403 `ROLE_NOT_ALLOWED`, the credit bureau stays in mode `normal`, and no mode change is recorded

#### Scenario: Staff roles cannot read modes or changes
- **GIVEN** the same four staff console sessions
- **WHEN** each reads the simulated services and the mode changes
- **THEN** each response is 403 `ROLE_NOT_ALLOWED` and contains no mode data

#### Scenario: No session
- **WHEN** a request without a session sets core banking to `outage`
- **THEN** the response is 401, and core banking's mode is unchanged

### Requirement: Mode changes are rate-limited per administrator
The system SHALL allow at most 10 mode-change requests per administrator within 60 seconds, counting every change request that passes the role check, including refused and no-op ones. The limit SHALL be checked before the request body is validated. Further requests in that window SHALL get 429 `TOO_MANY_MODE_CHANGES` as a problem detail with a `Retry-After` header, SHALL change no mode and SHALL record nothing. Reading the modes and the mode changes SHALL NOT be limited.

#### Scenario: Eleventh change within a minute
- **GIVEN** Leo Santiago has sent 10 mode-change requests in the last 60 seconds
- **WHEN** he sets the credit bureau to `outage`
- **THEN** the response is 429 `TOO_MANY_MODE_CHANGES` with a `Retry-After` header
- **AND** the credit bureau's mode is unchanged, and no mode change is recorded

#### Scenario: The limit resets after the window
- **GIVEN** Leo Santiago reached the limit
- **WHEN** 60 seconds pass and he sets the credit bureau to `outage`
- **THEN** the response is 200 and the change is recorded

#### Scenario: Over the limit with an invalid mode
- **GIVEN** Leo Santiago reached the limit
- **WHEN** he sets the credit bureau to `broken`
- **THEN** the response is 429 `TOO_MANY_MODE_CHANGES`, not 422, and nothing is recorded

#### Scenario: Reads are not limited
- **GIVEN** Leo Santiago reached the limit
- **WHEN** he reads the simulated services and the mode changes
- **THEN** both responses are 200

#### Scenario: The admin console says to wait
- **GIVEN** Leo Santiago reached the limit
- **WHEN** he confirms another switch on the admin console
- **THEN** the card says the change was not made and to wait before trying again, and the mode is unchanged

### Requirement: Every mode change is recorded
The system SHALL record each change of a service's mode with the tenant, the service, from, to, when, and its source: a tenant administrator (with user and role) or the start-up configuration (with no user). A change takes effect at once and needs no second approver. An entry SHALL be written only when the mode actually changes and the change is applied. Its "from" SHALL be the mode the service had immediately before, even when two changes to one service arrive together.

#### Scenario: Leo's change is recorded
- **GIVEN** the credit bureau is in mode `normal`
- **WHEN** Leo Santiago sets it to `outage`
- **THEN** the newest mode change reads: WhiteBank tenant, credit bureau, from `normal`, to `outage`, by Leo Santiago as tenant administrator, at the time of the change

#### Scenario: Two changes arrive together
- **GIVEN** core banking is in mode `normal`
- **WHEN** two requests from Leo Santiago set core banking to `outage` and to `timeout` at the same moment
- **THEN** both are answered 200, two entries are recorded, the first entry's "from" is `normal`, the second entry's "from" is the first entry's "to", and core banking's current mode is the second entry's "to"

### Requirement: The mode-change record is append-only and readable by the tenant administrator
No mode-change entry SHALL ever be updated or deleted, by the API or by its database login. The database SHALL refuse an entry whose administrator does not belong to the entry's tenant. The tenant administrator SHALL be able to read their own tenant's entries, newest first, at most 50.

#### Scenario: An entry's administrator must belong to its tenant
- **GIVEN** a second tenant and a staff user of that tenant
- **WHEN** the database login tries to insert an entry for the WhiteBank tenant naming that other tenant's user
- **THEN** the database refuses it, and nothing is stored

#### Scenario: The record cannot be altered
- **GIVEN** a recorded mode change
- **WHEN** the API's database login tries to update or delete it
- **THEN** the database refuses, and the entry is unchanged

#### Scenario: Leo reads the mode changes
- **GIVEN** Leo Santiago changed the bureau to `outage` and then back to `normal`
- **WHEN** he reads the mode changes
- **THEN** the response is 200 with the two entries, newest first, each naming the service, from, to, when, source and actor

### Requirement: A restart returns every service to its start-up mode
The configured start-up mode SHALL stay each service's default. When the API starts, every service SHALL take its start-up mode, whatever mode it had before the restart. If a service's most recent recorded mode change ends in a mode other than its start-up mode, the API SHALL record, for each tenant, a change from that mode to the start-up mode, with the start-up configuration as its source and no user.

#### Scenario: Restart after an outage was left on
- **GIVEN** the API started with no fault mode configured, and Leo Santiago set the credit bureau to `outage`
- **WHEN** the API restarts
- **THEN** the credit bureau is in mode `normal`
- **AND** the WhiteBank tenant's newest mode change reads: credit bureau, from `outage`, to `normal`, source start-up configuration, with no user

#### Scenario: Restart with nothing to reset
- **GIVEN** every service's most recent recorded mode change ends in its start-up mode, or none has been recorded
- **WHEN** the API restarts
- **THEN** no mode change is recorded

### Requirement: The admin console shows each simulated service's mode
The admin console SHALL show each simulated service with a visible "Simulated" label, its name, its current mode in words (a non-normal mode shown as a warning) and its start-up mode. Whenever any service is not in mode `normal`, the top of the page SHALL warn, naming each such service. The page SHALL list the recent mode changes with service, from, to, when and who (or "API start-up"), and SHALL work at phone and desktop width.

#### Scenario: Leo sees a service left in outage
- **GIVEN** the credit bureau is in mode `outage` and every other service is `normal`
- **WHEN** Leo Santiago opens the admin console
- **THEN** the credit bureau shows mode "Outage" as a warning with its "Simulated" label, and the top of the page warns that the simulated credit bureau is in outage

#### Scenario: Phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Leo Santiago opens the admin console
- **THEN** every service, its mode, its control and the recent changes are readable without scrolling sideways

### Requirement: The admin console switches a mode after confirmation
The admin console SHALL offer each service only its allowed modes. It SHALL ask for confirmation before switching a service to any mode other than `normal`, saying what calls to that service will do. Switching to `normal` SHALL need no confirmation. The page SHALL show what the API answered, in words that say what happened and what to do; an ended session SHALL take the user to sign in, as on every console page.

#### Scenario: Leo switches the bureau to outage
- **GIVEN** Leo Santiago is on the admin console with every service in mode `normal`
- **WHEN** he chooses `outage` for the credit bureau
- **THEN** a confirmation says that calls to the simulated credit bureau will fail at once and new applications will be referred
- **AND WHEN** he confirms
- **THEN** the credit bureau shows mode "Outage" as a warning, the top of the page warns that the simulated credit bureau is in outage, and the change is listed first in the recent mode changes

#### Scenario: Leo cancels the confirmation
- **WHEN** Leo Santiago chooses `timeout_after_commit` for core banking and cancels the confirmation
- **THEN** core banking's mode is unchanged and nothing is recorded

#### Scenario: Switching back to normal needs no confirmation
- **GIVEN** the credit bureau is in mode `outage`
- **WHEN** Leo Santiago chooses `normal` for it
- **THEN** the credit bureau shows mode "Normal", and the warning at the top of the page no longer names it

#### Scenario: Only allowed modes are offered
- **WHEN** Leo Santiago opens the mode choices for the credit bureau and for core banking
- **THEN** the credit bureau offers Normal, Outage and Timeout, and core banking also offers Timeout after commit

#### Scenario: The session ended before the switch
- **GIVEN** Leo Santiago opened the admin console and his session has since ended
- **WHEN** he confirms a switch of the credit bureau to `outage`
- **THEN** he is taken to the sign-in page with the message "Your session ended. Sign in again.", and the credit bureau's mode is unchanged

#### Scenario: The API is unreachable
- **GIVEN** the API is not answering
- **WHEN** Leo Santiago confirms a switch of core banking to `outage`
- **THEN** the page says the change could not be made and to try again, and shows no new mode

### Requirement: A core timeout after commit, switched from the admin console, ends in a safe retry
After slice 4b is on this branch, switching core banking to `timeout_after_commit` from the admin console SHALL drive the booking failure and safe retry that the loan-booking capability defines, with no restart.

#### Scenario: Failure demo through the admin switch
- **GIVEN** a case in BOOKING_PENDING_CHECK submitted by Marco Bautista, and Leo Santiago has set core banking to `timeout_after_commit`
- **WHEN** Ella Reyes checks the booking
- **THEN** the case moves to BOOKING_FAILED with cause unavailable (timeout) and appears in the booking exceptions list
- **AND WHEN** Leo Santiago sets core banking back to `normal` and Marco Bautista retries the booking
- **THEN** the case moves from BOOKING_FAILED to BOOKED with the account the core stored during the timed-out check, and then to DISBURSED in the same request (loan-disbursement capability)
- **AND** exactly one loan account exists for the case

### Requirement: One setting switches the simulation controls off
The system SHALL serve the mode endpoints and the admin console's controls only while the simulation controls are on; the rest of this capability and the role-access rows for these endpoints apply then. While off, the three endpoints SHALL answer 404 `NOT_FOUND` for every caller and the console SHALL say the controls are off. The simulated services SHALL keep their start-up modes and labels either way.

#### Scenario: Controls off, endpoints not served
- **GIVEN** the API started with the simulation controls off
- **WHEN** Leo Santiago reads the simulated services, reads the mode changes, and sets the credit bureau to `outage`
- **THEN** each response is 404 `NOT_FOUND` as a problem detail, and no mode changes

#### Scenario: Controls off, staff get the same answer
- **GIVEN** the API started with the simulation controls off
- **WHEN** Paolo Tan sets the credit bureau to `outage`
- **THEN** the response is 404 `NOT_FOUND`, the same as for an unknown path

#### Scenario: Controls off, the admin console says so
- **GIVEN** the simulation controls are off
- **WHEN** Leo Santiago opens the admin console
- **THEN** the page says "Simulation controls are off in this environment." where the simulated services would be, with no service cards, no warning at the top and no recent changes
- **AND** it says that each simulated service still runs in the mode it was started with, so a fault set at start-up is not shown here

#### Scenario: Controls off, the services still run with their start-up modes
- **GIVEN** the API started with the simulation controls off and the credit bureau configured as `outage`
- **WHEN** Paolo Tan submits a new application for an applicant with no open application
- **THEN** the bureau call is recorded as unavailable with cause "outage" and labelled simulated

#### Scenario: Controls on, nothing changes
- **GIVEN** the API started with the simulation controls on
- **WHEN** Leo Santiago reads the simulated services
- **THEN** the response is 200 with the five services, as the other requirements of this capability define

### Requirement: The simulation controls setting is checked when the API starts
In addition to the checks in local-stack's "Configuration is checked when the API starts", the API SHALL read whether the simulation controls are on from a setting that accepts only `true` or `false`. When unset, the controls SHALL be on outside production and off in production. The API SHALL refuse to start when the setting turns the controls on in production, or holds any other value; the error SHALL name the setting and SHALL NOT print its value.

#### Scenario: Unset outside production
- **GIVEN** the environment is development and the setting is unset
- **WHEN** the API starts
- **THEN** it starts with the simulation controls on

#### Scenario: Unset in production
- **GIVEN** the environment is production and the setting is unset
- **WHEN** the API starts
- **THEN** it starts with the simulation controls off

#### Scenario: Turned on in production
- **GIVEN** the environment is production and the setting is `true`
- **WHEN** the API starts
- **THEN** it exits with an error that names the simulation controls setting

#### Scenario: Turned off outside production
- **GIVEN** the environment is development and the setting is `false`
- **WHEN** the API starts
- **THEN** it starts with the simulation controls off

#### Scenario: Unknown value
- **GIVEN** the setting is configured as `yes`
- **WHEN** the API starts
- **THEN** it exits with an error that names the simulation controls setting and does not print "yes"
