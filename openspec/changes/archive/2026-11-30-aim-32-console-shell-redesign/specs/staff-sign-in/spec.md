# Spec Delta

## MODIFIED Requirements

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
- **THEN** he is taken to the console's first page, the case list, and no error message is shown at any point

#### Scenario: Email is matched without regard to letter case
- **GIVEN** the seeded user paolo.tan@whitebank.test
- **WHEN** he signs in as "Paolo.Tan@WhiteBank.test" with the correct password
- **THEN** the sign-in succeeds as Paolo Tan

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
- **WHEN** he opens the staff console's root address, or any other staff console page
- **THEN** he is taken to the staff console sign-in page with the message "Your session expired. Sign in again."

### Requirement: Staff can sign out
The system SHALL let a signed-in user sign out of a console. After sign-out, that browser SHALL no longer reach the console's pages without signing in again.

#### Scenario: Sign out of the staff console
- **GIVEN** Paolo Tan is signed in to the staff console
- **WHEN** he chooses "Sign out" and confirms
- **THEN** he is taken to the staff console sign-in page
- **AND** opening the console's root address again takes him back to the sign-in page

## ADDED Requirements

### Requirement: The sign-in pages say the services are simulated
The staff console and admin console sign-in pages SHALL each say, in the present tense, that the credit bureau, KYC/AML, core banking, e-signature and disbursement services are simulated and that nothing connects to a real provider. The sign-in pages have no shell, so this is where the full statement is shown before sign-in. This requirement goes with assumption (c) and is dropped if the product owner rejects (c).

#### Scenario: Staff sign-in page states the simulation
- **GIVEN** a browser with no session
- **WHEN** the staff console sign-in page is shown
- **THEN** it says that the credit bureau, KYC/AML, core banking, e-signature and disbursement services are simulated and that nothing connects to a real provider, in the present tense

#### Scenario: Admin sign-in page states the simulation
- **GIVEN** a browser with no session
- **WHEN** the admin console sign-in page is shown
- **THEN** it says that the credit bureau, KYC/AML, core banking, e-signature and disbursement services are simulated and that nothing connects to a real provider, in the present tense

#### Scenario: The statement is not an alert
- **GIVEN** either sign-in page
- **WHEN** it is shown, before or after a refused sign-in
- **THEN** the statement is plain text, not in a `role="alert"` element

### Requirement: A signed-in user is sent away from the sign-in page, and Back does not return to it
A browser opening a console's sign-in page with a session the API accepts SHALL be sent to the console's first page. Otherwise (no cookie, or a session the API refuses or cannot be asked about) it SHALL see the form, never a redirect loop, and with no cookie the console SHALL make no check. After sign-in, Back SHALL NOT return to the form; after sign-out, Back SHALL NOT show a signed-in page.

#### Scenario: Signed-in staff user opens the sign-in page
- **GIVEN** Paolo Tan is signed in to the staff console
- **WHEN** he opens the staff console's sign-in address
- **THEN** he is taken to the case list and does not see the sign-in form

#### Scenario: Signed-in administrator opens the sign-in page
- **GIVEN** Leo Santiago is signed in to the admin console
- **WHEN** he opens the admin console's sign-in address
- **THEN** he is taken to the Simulated services page

#### Scenario: Expired session shows the form, not a loop
- **GIVEN** a browser that still holds a session cookie the API refuses as expired or invalid
- **WHEN** it opens the sign-in address
- **THEN** the sign-in form is shown, and the browser is not redirected back and forth

#### Scenario: No cookie, no check
- **GIVEN** a browser with no session cookie
- **WHEN** it opens the sign-in address
- **THEN** the sign-in form is shown and the console makes no request to the API for it

#### Scenario: An unreachable API shows the form
- **GIVEN** a browser holding a session cookie and an API that does not answer
- **WHEN** it opens the sign-in address
- **THEN** the sign-in form is shown, not an error page and not a redirect

#### Scenario: A session for the other console shows the form
- **GIVEN** Paolo Tan is signed in to the staff console
- **WHEN** his browser opens the admin console's sign-in address
- **THEN** the admin sign-in form is shown, as before

#### Scenario: Back after sign-in does not show the form
- **GIVEN** a browser that opened the staff console's sign-in page and signed in as Paolo Tan
- **WHEN** he presses the browser's Back button
- **THEN** he does not see the sign-in form

#### Scenario: Back after sign-out does not show a signed-in page
- **GIVEN** Paolo Tan is signed in and chooses "Sign out" and confirms
- **WHEN** he presses the browser's Back button
- **THEN** he is shown the sign-in page, and no page of the console with his name or cases is shown

