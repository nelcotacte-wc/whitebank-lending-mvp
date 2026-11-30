# Spec Delta

## ADDED Requirements

### Requirement: The booking exceptions list pages the same way
`GET /api/v1/applications?view=booking-exceptions` SHALL accept `limit` and `cursor` and answer as the case list does, with the same checks. Because a booked case whose payout succeeded is not an exception, a page MAY hold fewer than `limit` exceptions while older ones follow: the `Link` header with `rel="next"` SHALL be sent whenever older cases may still hold exceptions. The Booking exceptions tab SHALL show 20 per page with "Show older cases" and "Back to newest".

#### Scenario: Exceptions in pages
- **GIVEN** 30 booking failures visible to Marco Bautista
- **WHEN** he requests the exceptions with `limit` 20 and then follows the `Link` target
- **THEN** the first page holds 20 exceptions and has a `Link`, and the second holds 10 and has none

#### Scenario: A short page that still has a next page
- **GIVEN** older booked cases whose payouts succeeded sit between failed bookings
- **WHEN** the exceptions are requested with `limit` 2
- **THEN** the page holds only exceptions, possibly fewer than 2 when the scan stops, and a `Link` is sent while older cases remain to be scanned
- **AND** following the `Link` targets until none is sent returns every exception once

#### Scenario: An empty page that still has a next page
- **GIVEN** Ella Reyes opens the Booking exceptions tab and a page holds no exception but older cases remain to be scanned
- **WHEN** the page is shown
- **THEN** it says there are no booking exceptions on this page yet and offers "Show older cases"

#### Scenario: Approver and administrator
- **WHEN** Rina Aquino requests the exceptions with `limit` 20
- **THEN** the list is empty with no `Link`
- **AND** Leo Santiago still gets 403 `ROLE_NOT_ALLOWED`

#### Scenario: The Booking exceptions tab pages
- **GIVEN** 25 booking exceptions visible to Ella Reyes
- **WHEN** she opens the Booking exceptions tab and chooses "Show older cases"
- **THEN** the older exceptions are shown with "Back to newest", and the tab stays the Booking exceptions tab
