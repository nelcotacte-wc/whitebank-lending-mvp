# Proposal: AIM-29 Correct the approver in "Grades inside sentences stay text"

## Why

The `console-ux` scenario "Grades inside sentences stay text" names Rina Aquino, but gives her authority line as "up to ₱250,000.00". That is Ben Castro's authority. Rina's is ₱1,000,000.00 (seed-data, credit-approval), and the AIM-10 browser journeys assert ₱1,000,000.00 for her against the running app. The proposal-verifier flagged the error during AIM-10 part 2. It reached the main spec when `aim-28-29-ui-ux-hardening` was archived (PR #18).

## What Changes

- The scenario's approver becomes Ben Castro. His authority, up to ₱250,000.00 for grades A, B, C, covers Joel Reyes's ₱120,000.00 grade C counter-offer, so the confirmation and the authority line the scenario quotes stay true, and match the seed data.
- The requirement's behaviour is unchanged. Grades inside sentences stay text.
- No code or test changes. The backoffice unit test for this scenario (`grade-badge.scenarios.test.tsx`) already asserts ₱250,000.00. Its fixture is named `RINA`, as is one in `notices.scenarios.test.tsx`. That's a naming slip in test code, left for the frontend lane.

## Architecture

**Implements:** no section; this corrects a scenario's data. **Gaps:** none opened or closed. **Departure:** none.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `console-ux`: "Grades show as a badge", where the scenario "Grades inside sentences stay text" names Ben Castro instead of Rina Aquino.

## Impact

| Module | Change and why |
|---|---|
| `openspec/specs/console-ux/spec.md` (by archive) | The scenario's approver corrected |
| Code, tests | None |
