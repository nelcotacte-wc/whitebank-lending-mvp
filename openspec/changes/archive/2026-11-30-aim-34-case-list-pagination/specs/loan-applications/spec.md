# Spec Delta

## ADDED Requirements

### Requirement: The case list is read a page at a time
`GET /api/v1/applications` SHALL accept the optional inputs `limit` (1 to 100) and `cursor` (a case id), and SHALL keep returning the same array of summaries, newest first. With `limit` it SHALL return at most that many cases and, when older cases remain, a `Link` header with `rel="next"` naming the same request with the cursor of the last case returned. With neither input it SHALL return up to 200 cases as before, with no `Link` header.

#### Scenario: First page
- **GIVEN** a tenant with 25 cases visible to Paolo Tan
- **WHEN** he requests the case list with `limit` 20
- **THEN** the 20 newest cases are returned, newest first
- **AND** the `Link` header has `rel="next"` and a `cursor` equal to the id of the 20th case

#### Scenario: Next and last page
- **GIVEN** the first page above
- **WHEN** the `Link` target is requested
- **THEN** the 5 remaining cases are returned and no `Link` header is sent

#### Scenario: A last page that is exactly full
- **GIVEN** exactly 20 cases visible to Paolo Tan
- **WHEN** he requests the list with `limit` 20
- **THEN** all 20 are returned and no `Link` header is sent

#### Scenario: Neither input behaves as before
- **GIVEN** 25 cases visible to Paolo Tan
- **WHEN** he requests the list with no `limit` and no `cursor`
- **THEN** all 25 are returned, newest first, with no `Link` header

#### Scenario: Pages stay stable while cases arrive
- **GIVEN** Paolo Tan has read the first page with `limit` 20
- **WHEN** a new case is created and he then follows the `Link` target
- **THEN** the second page repeats none of the first page's cases and skips none of the older ones

#### Scenario: Cases created in the same millisecond are not skipped
- **GIVEN** 25 cases of which several share one `created_at`, or fall within one millisecond of each other
- **WHEN** the list is read with `limit` 7, following every `Link`
- **THEN** every case appears exactly once, in the same order as a single read with no limit

#### Scenario: A case that leaves the view between pages
- **GIVEN** an approver has read a first page and the last case on it then leaves the approver's view
- **WHEN** the approver follows the `Link` target
- **THEN** the second page continues from the position of that case, with no case repeated and none skipped

### Requirement: A page cursor and limit are checked
A `cursor` SHALL be the id of a case in the caller's tenant. A cursor that is malformed, unknown or from another tenant, and a `limit` that is not an integer from 1 to 100, SHALL answer 422 `VALIDATION_FAILED` naming the field. An unknown id and another tenant's id SHALL get the same answer.

#### Scenario: Unknown cursor
- **WHEN** Paolo Tan requests the list with a well-formed `cursor` that matches no case
- **THEN** the answer is 422 `VALIDATION_FAILED` and names `cursor`

#### Scenario: Another tenant's case as cursor
- **GIVEN** a case that belongs to another tenant
- **WHEN** Paolo Tan uses its id as `cursor`
- **THEN** the answer is the same 422 as for an unknown cursor, and nothing about that case is revealed

#### Scenario: Repeated cursor
- **WHEN** Paolo Tan requests the list with two `cursor` parameters
- **THEN** the answer is 422 `VALIDATION_FAILED` and names `cursor`

#### Scenario: Malformed cursor
- **WHEN** Paolo Tan requests the list with `cursor` "not-an-id"
- **THEN** the answer is 422 `VALIDATION_FAILED` and names `cursor`

#### Scenario: Limit out of range
- **WHEN** Paolo Tan requests the list with `limit` 0, 101 or "many"
- **THEN** each answer is 422 `VALIDATION_FAILED` and names `limit`

#### Scenario: A cursor outside the caller's view still continues the list
- **GIVEN** a case in the caller's tenant that is not in the approver's view
- **WHEN** the approver uses its id as `cursor`
- **THEN** the answer is 200 with the approver's cases older than that case, and no field of that case is returned

#### Scenario: Tenant administrator still cannot list
- **WHEN** Leo Santiago requests the list with any `limit` or `cursor`
- **THEN** the answer is 403 `ROLE_NOT_ALLOWED`

### Requirement: The consoles show the case list 20 at a time, newest first
The staff console's case list SHALL ask for 20 cases, show them as a table and as phone cards, and say that the list is newest first. When the API names a next page it SHALL show a "Show older cases" link to it, and on any page after the first it SHALL show a "Back to newest" link. It SHALL show no total count.

#### Scenario: First page of a long list
- **GIVEN** 25 cases visible to Paolo Tan
- **WHEN** he opens the case list
- **THEN** 20 cases are shown, the page says they are newest first, and "Show older cases" is shown
- **AND** "Back to newest" is not shown

#### Scenario: Older cases
- **GIVEN** Paolo Tan is on the first page of 25 cases
- **WHEN** he chooses "Show older cases"
- **THEN** the 5 older cases are shown, "Back to newest" is shown, and "Show older cases" is not

#### Scenario: Back to newest
- **GIVEN** Paolo Tan is on the second page
- **WHEN** he chooses "Back to newest"
- **THEN** the first page is shown again

#### Scenario: Phone cards page the same way
- **GIVEN** a 360 px wide screen and 25 cases
- **WHEN** Paolo Tan opens the list and then chooses "Show older cases"
- **THEN** each page shows its cases as cards, and both links are at least 44 px tall

#### Scenario: A page that is no longer available
- **GIVEN** a console address whose `cursor` the API refuses
- **WHEN** Paolo Tan opens it
- **THEN** the page says that page of cases is not available and offers "Back to newest"
