# staff-sign-in Specification

## Purpose

Lets seeded staff prove who they are with an email and password, and gives them a short-lived session for one console (the staff console or the admin console), so every later action is tied to a known user and role.

## Requirements

### Requirement: Staff sign in to a console with email and password
The system SHALL accept a sign-in with an email, a password and the console being signed into (staff console or admin console). On valid credentials for an active user whose role may use that console, it SHALL start a session for that console and return the user's id, display name and role, plus the session's expiry time.

#### Scenario: Loan officer signs in to the staff console
- **GIVEN** the seeded loan officer Paolo Tan is active
- **WHEN** he signs in to the staff console with his email and the seeded password
- **THEN** the sign-in succeeds with status 200
- **AND** the response names Paolo Tan, the role "loan officer" and an expiry time no more than 60 minutes ahead

#### Scenario: Every seeded staff role can sign in to its console
- **GIVEN** the seeded users Paolo Tan, Rina Aquino, Ben Castro, Marco Bautista, Ella Reyes and Leo Santiago
- **WHEN** each signs in with the seeded password: the first five to the staff console, Leo Santiago to the admin console
- **THEN** each sign-in succeeds and returns that user's role: loan officer, approver, approver, loan operations, loan operations supervisor, tenant administrator

#### Scenario: Successful sign-in in the console shows no error
- **GIVEN** the staff console sign-in page
- **WHEN** Paolo Tan submits his correct email and password
- **THEN** he is taken to the landing page and no error message is shown at any point

#### Scenario: Email is matched without regard to letter case
- **GIVEN** the seeded user paolo.tan@whitebank.test
- **WHEN** he signs in as "Paolo.Tan@WhiteBank.test" with the correct password
- **THEN** the sign-in succeeds as Paolo Tan

### Requirement: Failed sign-in does not reveal which part was wrong
The system SHALL reject a wrong password, an unknown email or an inactive user with the same 401 response and code `INVALID_CREDENTIALS`. It SHALL NOT start a session in any of these cases.

#### Scenario: Wrong password
- **GIVEN** the seeded user Paolo Tan
- **WHEN** he signs in to the staff console with a wrong password
- **THEN** the response is 401 with code `INVALID_CREDENTIALS` and a message saying the email or password is incorrect
- **AND** no session is started

#### Scenario: Unknown email gets the same answer as a wrong password
- **GIVEN** no user has the email nobody@whitebank.test
- **WHEN** someone signs in with that email
- **THEN** the response is 401 with code `INVALID_CREDENTIALS`, with the same title and message as for a wrong password

#### Scenario: Inactive user cannot sign in
- **GIVEN** a staff user who has been deactivated
- **WHEN** that user signs in with the correct password
- **THEN** the response is 401 with code `INVALID_CREDENTIALS`

### Requirement: A user can sign in only to the console their role uses
The system SHALL refuse a sign-in with 403 and code `CONSOLE_NOT_ALLOWED` when the credentials are valid but the user's role may not use the requested console. The message SHALL name the console the user should use instead. The staff console is for: loan officer, approver, loan operations and loan operations supervisor. The admin console is for: tenant administrator.

#### Scenario: Loan officer tries the admin console
- **GIVEN** the seeded loan officer Paolo Tan
- **WHEN** he signs in to the admin console with correct credentials
- **THEN** the response is 403 with code `CONSOLE_NOT_ALLOWED` and a message pointing him to the staff console
- **AND** no session is started

#### Scenario: Tenant administrator tries the staff console
- **GIVEN** the seeded tenant administrator Leo Santiago
- **WHEN** he signs in to the staff console with correct credentials
- **THEN** the response is 403 with code `CONSOLE_NOT_ALLOWED` and a message pointing him to the admin console

### Requirement: Sign-in input is validated
The system SHALL reject a sign-in request with 422 and code `VALIDATION_FAILED` when the email is missing or not an email address, the password is missing, empty or longer than 72 bytes, the console is missing or unknown, or the request has fields it does not accept. The response SHALL list each invalid field.

#### Scenario: Missing password and malformed email
- **WHEN** a sign-in request has email "paolo" and no password
- **THEN** the response is 422 with code `VALIDATION_FAILED`
- **AND** it lists the fields "email" and "password" with a message for each

#### Scenario: Password too long
- **WHEN** a sign-in request has a password of 73 bytes
- **THEN** the response is 422 with code `VALIDATION_FAILED`, listing the field "password"

#### Scenario: Unknown console
- **WHEN** a sign-in request names the console "superuser"
- **THEN** the response is 422 with code `VALIDATION_FAILED`, listing the field "console"

### Requirement: Sign-in attempts are rate limited per account
The system SHALL allow at most 5 sign-in attempts for one email address within 60 seconds. Further attempts in that window SHALL get 429 with code `TOO_MANY_SIGN_IN_ATTEMPTS` and a `Retry-After` header, whether or not the password is correct. Attempts for other email addresses SHALL not be affected.

#### Scenario: Sixth attempt in a minute is refused
- **GIVEN** 5 sign-in attempts for paolo.tan@whitebank.test in the last 60 seconds
- **WHEN** a sixth attempt is made with the correct password
- **THEN** the response is 429 with code `TOO_MANY_SIGN_IN_ATTEMPTS` and a `Retry-After` header giving the seconds to wait
- **AND** no session is started

#### Scenario: Another account is not blocked
- **GIVEN** paolo.tan@whitebank.test has reached the limit
- **WHEN** rina.aquino@whitebank.test signs in with the correct password
- **THEN** the sign-in succeeds

#### Scenario: Sign-in responses do not publish the limit
- **WHEN** any sign-in attempt is answered, allowed or refused
- **THEN** the response carries no `X-RateLimit-Limit`, `X-RateLimit-Remaining` or `X-RateLimit-Reset` header
- **AND** only a refused attempt carries `Retry-After`

#### Scenario: The limit lifts after the window
- **GIVEN** paolo.tan@whitebank.test reached the limit
- **WHEN** 60 seconds have passed and he signs in with the correct password
- **THEN** the sign-in succeeds

### Requirement: Sign-in attempts from one address are limited
The system SHALL allow at most 60 sign-in attempts from one network address within 60 seconds, across all email addresses. Further attempts in that window SHALL get 429 with code `TOO_MANY_SIGN_IN_ATTEMPTS` and a `Retry-After` header. This bounds the work an attacker can force by trying many different emails.

#### Scenario: Many different emails from one address
- **GIVEN** 60 sign-in attempts from one address in the last 60 seconds, each for a different email
- **WHEN** a 61st attempt is made from that address for yet another email
- **THEN** the response is 429 with code `TOO_MANY_SIGN_IN_ATTEMPTS` and a `Retry-After` header
- **AND** the password is not checked

### Requirement: Sessions expire
The system SHALL end a session at its expiry time. The lifetime is configurable, defaults to 30 minutes and SHALL NOT exceed 60 minutes. A request with an expired session SHALL get 401 with code `SESSION_EXPIRED`. The console SHALL then send the user to its sign-in page with a message that the session expired.

#### Scenario: Expired session is refused by the API
- **GIVEN** a session issued to Paolo Tan whose expiry time has passed
- **WHEN** it is used to request the staff console's landing data
- **THEN** the response is 401 with code `SESSION_EXPIRED`

#### Scenario: Session without a valid lifetime is refused
- **GIVEN** a session token signed with the API's key but with no expiry time, or with an expiry more than 60 minutes after it was issued
- **WHEN** it is used to request the staff console's landing data
- **THEN** the response is 401 with code `SESSION_INVALID`

#### Scenario: Console asks the user to sign in again
- **GIVEN** Paolo Tan's session in the staff console has expired
- **WHEN** he opens the staff console landing page
- **THEN** he is taken to the staff console sign-in page with the message "Your session expired. Sign in again."

### Requirement: Staff can sign out
The system SHALL let a signed-in user sign out of a console. After sign-out, that browser SHALL no longer reach the console's pages without signing in again.

#### Scenario: Sign out of the staff console
- **GIVEN** Paolo Tan is signed in to the staff console
- **WHEN** he chooses "Sign out"
- **THEN** he is taken to the staff console sign-in page
- **AND** opening the landing page again takes him back to the sign-in page

### Requirement: Credentials and session tokens are never exposed
The system SHALL store passwords only as one-way hashes. It SHALL NOT return a password or password hash in any response. Session tokens SHALL NOT be readable by browser scripts. Passwords and tokens SHALL NOT appear in logs or error messages.

#### Scenario: No password material in responses
- **WHEN** any seeded user signs in successfully
- **THEN** the response contains no password and no password hash

#### Scenario: Session token not readable by page scripts
- **GIVEN** Paolo Tan signed in to the staff console in a browser
- **WHEN** a script on the page reads the document's cookies or local storage
- **THEN** it cannot read the session token

#### Scenario: Sign-in failure is logged without secrets
- **WHEN** a sign-in fails for any reason
- **THEN** the API log entry for that request contains neither the submitted password nor any token

### Requirement: The wrong-console message links to the right console
When a sign-in is refused with `CONSOLE_NOT_ALLOWED`, the sign-in page SHALL show the API's message unchanged. The address it names SHALL be a link to that address. Only an `http` or `https` address SHALL become a link. Any other text SHALL stay plain.

#### Scenario: Tenant administrator at the staff console
- **GIVEN** the staff console sign-in page
- **WHEN** Leo Santiago signs in with the demo password
- **THEN** the page shows "This account uses the admin console at <admin console address>."
- **AND** "<admin console address>" is a link that opens the admin console sign-in page

#### Scenario: Loan officer at the admin console
- **GIVEN** the admin console sign-in page
- **WHEN** Paolo Tan signs in with the demo password
- **THEN** the page shows the message pointing him to the staff console, with the staff console address as a link

#### Scenario: A non-web address is not linked
- **GIVEN** a `CONSOLE_NOT_ALLOWED` message whose address is not `http` or `https`
- **WHEN** the sign-in page shows it
- **THEN** the message is shown as plain text with no link

### Requirement: A rate-limited sign-in says how long to wait
When a sign-in is refused with `TOO_MANY_SIGN_IN_ATTEMPTS` and the response has a `Retry-After` header with a number of seconds, the sign-in page SHALL show the API's message followed by "Try again in <n> seconds." (or "Try again in 1 second."). Without a usable `Retry-After`, the page SHALL show the API's message alone.

#### Scenario: Wait time given
- **GIVEN** paolo.tan@whitebank.test has reached the sign-in limit
- **WHEN** another attempt is refused with `Retry-After: 42`
- **THEN** the page shows "Too many sign-in attempts. Wait before trying again." and "Try again in 42 seconds."

#### Scenario: No usable wait time
- **GIVEN** a refusal with `TOO_MANY_SIGN_IN_ATTEMPTS` and no `Retry-After`, a value that is not a whole number of seconds, or a value of 0
- **WHEN** the sign-in page shows it
- **THEN** it shows "Too many sign-in attempts. Wait before trying again." with no wait time
