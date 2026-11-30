# case-page-layout Specification

## Purpose
How the case page is laid out for every role: its four tabs and their addresses, what each tab holds, the progress row, and the "Next step" panel with its waiting and closed cards. It changes presentation only; the actions, rules and refusals stay as their own capabilities define them.

## Requirements

### Requirement: The case page has four tabs, each at its own address
Below the case header the page SHALL show a tab bar with Overview, Decision, Decision record and History. Each tab SHALL be a link in a navigation named "Case sections" to `/cases/<id>?tab=overview`, `?tab=decision`, `?tab=record` or `?tab=history`, marked with `aria-current="page"` when open. The address `/cases/<id>` and any unknown tab value SHALL open Overview. A tab's content SHALL be on the page when it loads, with no control needed to reveal it.

#### Scenario: Default tab
- **GIVEN** Paolo Tan opens a case by its plain address
- **WHEN** the page loads
- **THEN** the Overview tab is open and marked as the current tab, and the tab bar lists Overview, Decision, Decision record and History

#### Scenario: A tab opens by its address
- **GIVEN** a case page
- **WHEN** the user opens `?tab=history`
- **THEN** the History tab is open and shows the case history, and the other tabs' content is not on the page

#### Scenario: Unknown tab opens Overview
- **GIVEN** a case page
- **WHEN** the user opens `?tab=nonsense`
- **THEN** the Overview tab is open

#### Scenario: Header and tabs on every tab
- **GIVEN** any of the four tabs is open
- **WHEN** the page is shown
- **THEN** the case reference heading, the status pill and the tab bar are shown above the tab's content

#### Scenario: Tab bar at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** any tab is open
- **THEN** all four tabs can be reached without the page scrolling sideways, each at least 44 px tall

### Requirement: The Overview shows the progress, the outcome and the next step
The Overview SHALL show a progress row (Decision, Review when the case was referred, Offer, Booking, Payout), the outcome banner, the information panels (request and income, consents, offer, loan account and records agree, as the case has them) and the signed-in role's "Next step" panel. On desktop the Next step panel SHALL sit beside the information panels; on a phone it SHALL come directly after the outcome banner.

#### Scenario: Overview content for a referred case
- **GIVEN** Joel Reyes's REFERRED case and Paolo Tan, a loan officer
- **WHEN** the Overview opens
- **THEN** it shows "Referred for review" in the outcome banner, the progress row, "Request and income", "Consents" and the "Next step · Loan officer" panel

#### Scenario: Next step placement on a phone
- **GIVEN** a 360 px wide screen and a case with a next step for the user
- **WHEN** the Overview opens
- **THEN** the "Next step" panel comes after the outcome banner and before the information panels

#### Scenario: Notices stay on the Overview
- **GIVEN** a user has just confirmed an action and the case page shows its status notice
- **WHEN** the result is shown
- **THEN** the notice appears on the Overview, and opening another tab does not show it

### Requirement: The progress row shows where the case is
The progress row, part of the case header and not a panel, SHALL list the steps Decision, Review (only for a referred case), Offer, Booking and Payout, marking each done, current, stopped or not yet reached, in words as well as colour. An auto-declined case SHALL show only Decision, stopped.

#### Scenario: Auto-approved case waiting for the offer
- **GIVEN** an AUTO_APPROVED case with no offer yet
- **WHEN** the Overview opens
- **THEN** the steps are Decision, Offer, Booking and Payout, with Decision done and Offer current

#### Scenario: Referred case waiting for an approver
- **GIVEN** a RECOMMENDED case
- **WHEN** the Overview opens
- **THEN** the steps include Review, with Decision done and Review current

#### Scenario: Booking failed
- **GIVEN** a BOOKING_FAILED case
- **WHEN** the Overview opens
- **THEN** Booking is marked stopped and Payout is not yet reached

#### Scenario: Disbursed case
- **GIVEN** a DISBURSED case
- **WHEN** the Overview opens
- **THEN** every step is done and none is current

#### Scenario: Auto-declined case
- **GIVEN** an AUTO_DECLINED case
- **WHEN** the Overview opens
- **THEN** only Decision is shown, marked stopped

### Requirement: The Next step panel shows only what the role may do
The "Next step · <role label>" panel SHALL hold the role's existing action panel for the case's status, with its actions, confirmations, refusals and strings unchanged. A role with no action on an open case SHALL see a waiting card saying what the case waits for. A closed case SHALL show a "Closed" card, with no action, for every role.

#### Scenario: Loan officer prepares the offer
- **GIVEN** Paolo Tan opens an APPROVED case with no offer
- **WHEN** the Overview opens
- **THEN** the "Next step · Loan officer" panel holds the offer panel with "Prepare offer"

#### Scenario: Approver within authority
- **GIVEN** Rina Aquino opens a RECOMMENDED case within her authority
- **WHEN** the Overview opens
- **THEN** the "Next step · Approver" panel holds "Your decision" with Approve, Decline and "Return to loan officer"

#### Scenario: Maker cannot check their own booking
- **GIVEN** Ella Reyes opens a BOOKING_PENDING_CHECK case she prepared
- **WHEN** the Overview opens
- **THEN** the panel shows the existing message that a different user must check it, and no "Check, book and disburse" action

#### Scenario: Waiting card for a role with nothing to do
- **GIVEN** Paolo Tan opens a RECOMMENDED case
- **WHEN** the Overview opens
- **THEN** the "Next step" area shows a waiting card, "Waiting for an approver", and no action

#### Scenario: Closed case
- **GIVEN** any role opens a DECLINED case
- **WHEN** the Overview opens
- **THEN** a "Closed" card says no further action is needed, and no action is shown

#### Scenario: A refused action still shows its refusal in the panel
- **GIVEN** the API refuses an approval with `CONCURRENT_UPDATE`
- **WHEN** the approver confirms
- **THEN** the panel shows the existing refusal and its "Reload" control, and no status notice

### Requirement: The Decision tab holds the decision summary
The Decision tab SHALL show the reasons, the rule results, the score breakdown, the recommended terms, the versions used, the service results and the earlier records of the case, each under the headings the browser journeys already use. The rule results SHALL list every rule, with Fail and Warning rows before Pass rows.

#### Scenario: Decision tab for a referred case
- **GIVEN** Joel Reyes's referred case
- **WHEN** the Decision tab opens
- **THEN** it shows "Reasons", "Rule results" with all 12 rules, "Score breakdown" and "Versions used"

#### Scenario: Failing rules first, all rules shown
- **GIVEN** the Decision tab of Joel Reyes's referred case, with Warning and Pass rules
- **WHEN** the rule results are shown
- **THEN** every Warning row comes before every Pass row
- **AND** all 12 rules are shown with no control needed to see them

### Requirement: The Decision record tab holds the stored record and the replay check
The Decision record tab SHALL show the stored decision record and the "Run replay check" link, which opens `?tab=record&replay=1`. The older address `?replay=1` SHALL open the same tab with the replay. The replay result SHALL show on that tab only.

#### Scenario: Replay from the record tab
- **GIVEN** the Decision record tab of a scored case
- **WHEN** the user follows "Run replay check"
- **THEN** the address is `?tab=record&replay=1`, the Decision record tab stays open and shows "Replay matches the stored decision"

#### Scenario: The older replay address
- **GIVEN** a scored case
- **WHEN** the user opens `/cases/<id>?replay=1`
- **THEN** the Decision record tab is open and shows the replay result

#### Scenario: The replay result is in view and focused
- **GIVEN** the Decision record tab of a scored case
- **WHEN** the user follows "Run replay check" and the result loads
- **THEN** the replay result is within the visible part of the page and keyboard focus is on it, so a screen reader reads it

### Requirement: The History tab holds the case history
The History tab SHALL show every history entry, newest first, with who, role, when, from, to and reason.

#### Scenario: History for a disbursed case
- **GIVEN** a DISBURSED case
- **WHEN** the History tab opens
- **THEN** each state change appears newest first with the user, role, time, from and to statuses and reason

### Requirement: The loan account schedule sits in a scrollable area
The loan account panel's repayment schedule SHALL sit in an area that scrolls on its own and that a keyboard can reach, with every line present and an accessible name.

#### Scenario: Schedule in a scrollable area
- **GIVEN** a disbursed case with a 36-month schedule, at 360 px or 1280 px wide
- **WHEN** the Overview shows the loan account
- **THEN** all 36 schedule lines are present, inside an area that scrolls on its own and can be scrolled from the keyboard, with an accessible name
- **AND** at desktop width the table's header row stays visible while it scrolls; at phone width every line is labelled without a header row

### Requirement: Headings the journeys use stay, each on its tab
Each tab SHALL keep the headings the browser journeys read: on the Overview "Decision outcome", "Request and income" and "Consents", and, where the case has them, "Offer", "Booking", "Loan account", "Schedule lines" and "Records agree"; on the Decision tab "Decision summary", "Reasons", "Rule results", "Score breakdown", "Recommended terms", "Versions used" and "Service results"; on the Decision record tab "Decision record" and the replay result; on the History tab "History".

#### Scenario: Headings on their tabs
- **GIVEN** a disbursed case
- **WHEN** each tab is opened in turn
- **THEN** each of the headings above appears on its own tab and on no other

### Requirement: Cross-references name the tab they point to
A sentence on one tab that points to content on another SHALL name that tab, never "above" or "below". A pointer to content on the same tab MAY say "below".

#### Scenario: Review note
- **GIVEN** a case with a review recommendation
- **WHEN** its review fields are shown on the Overview
- **THEN** they say "Based on simulated services — see Service results on the Decision tab."

#### Scenario: Record note
- **GIVEN** the Decision record tab
- **WHEN** it explains the stored record
- **THEN** it says the record holds the inputs below and the service results on the Decision tab

### Requirement: Every confirmation keeps its wording
Each consequential action's confirmation SHALL keep the title, text and confirm label that an existing scenario or test names, with Cancel first and focused. Text that none names MAY follow the redesign's wording, as listed in design.md.

#### Scenario: Wording the scenarios name is unchanged
- **GIVEN** the approver, recommendation, offer, booking, booking check, retry and re-check confirmations
- **WHEN** each opens
- **THEN** its title, text and confirm label are the ones the existing scenarios name, and Cancel is first and focused
