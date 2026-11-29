# Proposal: Harden the console UX and apply the prototype design system (AIM-28, AIM-29)

## Why

Two audits of `main` show that the built product loses most on the 15-point "working application and user experience" criterion. The first is the design-reviewer's code audit at 2794c2d (findings 1 to 13). The second is the web-e2e walkthrough at 360 px and 1280 px (the W items). Every server rule holds, so the gaps are in presentation:
- no feedback after an action;
- reasons 1,400 to 1,900 px below the outcome they explain;
- no final decision on a finished case;
- a case page up to 12,000 px tall;
- dead-end error pages;
- three date formats on one case;
- a status pill that looks like the main button.

The product owner put this lane next on 2026-11-29 (`docs/product/decisions.md`, "UI and UX hardening is the next goal"), with the reference prototype's design system as the look. The approved brief is `docs/product/ui-ux-hardening-plan.md`.

## What Changes

**AIM-28: the prototype's design system** (plan groups 1, 2, 3 and 5)
- **Tokens.** New values for the existing semantic tokens in `packages/ui/src/styles.css`:
  - ink primary and a slate page;
  - new accent, success and warning tokens, each with soft pairs;
  - a gold focus ring with an offset;
  - 6, 10 and 14 px radii and one card shadow.
  
  Every text pair passes WCAG AA, and gold is never used for text or a focus ring on white.
- **Fonts.** Three open-licensed variable fonts, self-hosted from six files that the product owner approved on 2026-11-29: Manrope for the body, Bricolage Grotesque for display and JetBrains Mono for references. They are loaded with `next/font/local` and each has a system fallback. Nothing is fetched from a font service.
- **Primitives:**
  - Button variants `default`, `primary`, `accent`, `destructive` and `ghost`, plus a size `sm`. The existing `secondary` and `outline` map onto these.
  - Alert tones: success, warning, danger and info.
  - Card gets the shadow and the lg radius.
  - Input, Select and Textarea get the md radius and the new focus ring.
- **Components:**
  - status pills with a dot, an icon and a label in ok, warn, bad and neutral tones;
  - the outcome banner, rule rows and reason chips in the new tones, with reason codes at text-sm;
  - a grade badge A to E where a grade is its own labelled value; grades inside sentences stay text;
  - tabular figures for money, and mono for references and timestamps;
  - table headers, row hover and one empty state;
  - display-font page titles.
- **Shell: deferred (product owner, 2026-11-29).** The 248 px dark sidebar replaces the header links in both consoles, and becomes a drawer below 860 px. It needs AIM-10 part 2 merged to main and then main merged into this branch, by about Sun 20:00. The gate was not met, because AIM-10 part 2 has no branch, so the shell moves to a follow-up change reconciled with that lane. Design D14 is its brief.

**AIM-29: UX hardening** (plan group 4)
- **4a (the minimum):**
  - a `role="status"` notice after every consequential action, saying what happened and what comes next;
  - destructive styling for Decline, Return and refusing confirmations, with Cancel first;
  - form errors announced through `aria-invalid`, `aria-describedby` and a polite live region;
  - visible focus on every link and control;
  - the reasons and the referral trigger beside the outcome (W2);
  - the final decision on a decided case, with the original banner labelled as the automated decision (W3).
- **4b:**
  - a navigable case page (W4): section links, Fail and Warning rules sorted first with every rule still shown, and the schedule in a keyboard-scrollable area with every line still present;
  - one set of form primitives;
  - one date format and one money format (W6);
  - no internal ticket keys on screen ("Not in this release");
  - no dead-end not-allowed or not-found pages (W5);
  - per-field counter-offer messages (W7);
  - a link to the admin console in the wrong-console message (W8);
  - the wait time on a rate-limited sign-in (W9), read from the `Retry-After` header the API already sends;
  - a next step for an over-authority approver (W10);
  - case list fit at 1280 px (W11), landing copy (W12), tap targets at 360 px (W13) and full-width fieldsets (W14).
- W1 (the empty admin console) belongs to AIM-9 and is not in this change.

**Not changed.** No API, database, migration, business rule, API wording or error code changes. No wording, label, heading, link name, caption or role that the e2e journeys assert changes. New notices use `role="status"` and never add a `role="alert"`. There is no new npm dependency. The prototype features with nothing behind them (search, notifications, a simulation button, KPI tiles) are left out.

**Departures from the plan** (each recorded in design.md):
- **The focus ring is solid gold 700 `#A5631A`, not 40 % gold (D2).** 40 % gold on white is about 1.5:1, and the plan's own guardrail forbids gold `#D88728` as a focus ring.
- **Gold text is `#9D5E17`, not gold 700 `#A5631A` (D1).** `#A5631A` is 4.39:1 on the slate page, under AA. This was the product owner's choice, 2026-11-29.
- **W4 hides nothing (D9).** This is the product owner's choice, 2026-11-29. The plan's collapsed rules and schedule preview would contradict `automated-decision` ("each rule's result") and `loan-disbursement` ("every schedule line"). So neither spec changes, and their tests stay as they are.
- **Notices name the next role, not a person (D6).** No approver is known before the decision is made.
- **W10 adds one console sentence after the API's reason, the same for an amount, a grade or no authority (D8).** Telling those apart would mean deciding the authority again in the console.
- **The sidebar leaves out links the page already shows (D14).** The landing page's "Available now" list keeps "Case list" and "New application".

## Capabilities

### New Capabilities
- `console-ux`: how both consoles present feedback, errors, focus, formats, navigation and the design system, across every page. It covers:
  - action notices;
  - destructive confirmations;
  - announced form errors and visible focus;
  - one date format and one money format;
  - status pills that never rely on colour alone;
  - contrast;
  - the navigable case page;
  - not-found and not-allowed pages with a way back;
  - tap targets.

### Modified Capabilities
- `automated-decision`: the reasons and the referral trigger appear with the outcome banner, and the banner is labelled as the automated decision once a person has decided (ADDED requirements; the existing banner wording stays).
- `automated-decision` (continued): the replay result shows reasons in staff wording (ADDED).
- `credit-approval`: the case header shows the decision a person made (who, terms or reason, counter-offer or not). An approver outside their authority is told what happens next. Both are ADDED requirements.
- `referral-recommendation`: a missing override reason or note is named on its own field (W7, ADDED). The API's 422 is unchanged.
- `role-access`: features planned for later read "Not in this release" with no internal ticket key, and the "planned" card is hidden when nothing is planned. This MODIFIES "Each role lands on a console page that shows who is signed in".
- `staff-sign-in`: the wrong-console message links to the other console's configured address, and a rate-limited sign-in says how long to wait when the API gives the wait time (ADDED requirements).

## Impact

- **Code.** Frontend only:
  - `packages/ui` (tokens, fonts, primitives, components, the sign-in and application forms, the landing, not-allowed and error views);
  - `apps/backoffice/app` (case page, case actions, case list, booking exceptions, sign-in, not-found);
  - `apps/admin/app` (layout fonts and the shell; sign-in and landing through `packages/ui`).
  
  No change to `apps/api`, `packages/base`, `packages/core` or `packages/contracts`.
- **Architecture** (`docs/architecture/`):
  - §3: the consoles stay thin and decide nothing.
  - §7: the case view shows the rule results, score and reasons with the outcome, plus the final decision (LND-WF-006).
  - §9: the UI only reflects server rules, and no check moves.
  - §11: LND-NFR-013 moves from "labelled and usable at 360 px; not audited" to AA contrast on every token pair and announced errors. It is still not a full audit.
  - Gaps: closes G-41 on screen (built features are no longer listed as planned, and no ticket keys show). It opens no new gap. The solutions-architect updates §13 (delivery view) at archive.
- **PRD:** LND-WF-006 (the unified case view: W2, W3, W4); LND-PLT-003 in part (one currency format and one date format: W6).
- **Third-party assets:** the six font files under SIL OFL 1.1 in `packages/ui/src/fonts/`, recorded with their source commit and sha256 values. There is a dated entry in `docs/product/decisions.md`. No npm dependency is added.
- **Tests:**
  - Vitest Scenarios per group (qa-tester);
  - the existing unit tests and the e2e journeys stay green unchanged;
  - a full e2e run at desktop and phone width after 4a, after 4b and after the shell;
  - before and after screenshots at 360 px and 1280 px.
- **Other lanes:** AIM-9 (lane C) adds an admin page that picks up the tokens. AIM-10 part 2 (lane D) asserts wording that this change must not alter. Neither lane's files are edited here.
