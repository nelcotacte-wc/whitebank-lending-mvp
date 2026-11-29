# Spec Delta: staff-sign-in

## ADDED Requirements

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
