# Design: aim-28-29-ui-ux-hardening

## Context

See proposal.md for the reasons. The brief is `docs/product/ui-ux-hardening-plan.md`, and the design system is `docs/product/prototype-analysis.md` §9. What shapes the approach:

- **Both consoles read their look from one place.** That is the `@theme` tokens in `packages/ui/src/styles.css`. Shared primitives and components live in `packages/ui/src`, and that is also where the sign-in form, application form, landing, not-allowed and error views live. Each app has a root `app/layout.tsx` with no font set and no `(console)/layout.tsx`.
- **The case page is one long column.** `apps/backoffice/app/(console)/cases/[id]/case-detail-view.tsx` renders it in this order:
  1. the header (h1 reference, status pill, facts);
  2. the `OutcomeBanner` region "Decision outcome";
  3. the role panels;
  4. "Request and income" and "Consents";
  5. "Decision summary" (h3 Reasons, Rule results, Score breakdown, Recommended terms, Versions used, Service results);
  6. "Decision record";
  7. "History".
  
  The banner's summary says "See the reasons below".
- **Case actions are server actions** (`cases/[id]/actions.ts`).
  - They revalidate the page on success. "Return to loan officer" redirects to `/cases`.
  - They return a review state with no success data, and no success notice exists anywhere.
  - The refreshed case (`ApplicationDetail`) does hold what a notice and the final-decision line need: `recommendations[]`, `approverDecisions[]` (decision, amount, tenor, grade, approver, reason), the offer, and the loan account.
  - No approver's name is known before a decision, so a notice cannot say "sent to <name>". It names the next role instead.
- **Errors are announced in two different ways.**
  - Case panels: field messages use `role="alert"`, with `aria-invalid` and `aria-describedby`.
  - Application and sign-in forms: field messages are plain `<p>` elements, and form refusals are destructive `Alert`s (`role="alert"`).
  - The e2e sign-in helper treats any `form [role="alert"]` as "sign-in refused".
- **Frozen by the e2e journeys** (`apps/e2e/helpers/case-page.ts`, `decision-record.ts`, journeys). These may not change:
  - one region named "Decision outcome", whose h2 text is the outcome and which holds the score line and `SIMULATED_OUTCOME_NOTE`;
  - a region "Decision summary", with h3 "Reasons" directly followed by its list, plus the h3s "Rule results", "Score breakdown", "Recommended terms", "Versions used" and "Service results" (service names are h4);
  - the "Score breakdown" table;
  - "Run replay check", "History", and `time[datetime]` in history;
  - the URL patterns `/\/cases\/[^/?#]+$/` after submit and `/\/cases$/` after following "Case list";
  - `FORM_LABELS`, `CASE_LIST_NAME`, and the console headings and link names.
- **What the API already provides.**
  - It sends `Retry-After` on a 429 sign-in, but the consoles' `toProblem` reads only the JSON body.
  - The wrong-console message is built by the API from `BACKOFFICE_PUBLIC_URL` or `ADMIN_PUBLIC_URL`, and shown verbatim.
- **Other lanes.** AIM-9 (lane C) edits the admin landing data in `packages/base`. AIM-10 part 2 (lane D) adds journeys that may assert case page content (schedule, rules). Neither lane's files are edited here.

## Goals / Non-Goals

**Goals:**
- Every requirement in this change's spec deltas, delivered in the plan's order: G1, G2, G4a, G3, G4b, then G5 (gated).
- Every existing unit test and e2e journey stays green without edits. The only exceptions are tests whose asserted wording this change's spec deltas replace ("Back to sign-in", "Not built yet", the date format), and those are updated in the same task as the spec says.

**Non-Goals:**
- Any change under `apps/api`, `packages/base`, `packages/core` or `packages/contracts`, or to API responses, codes or wording.
- A shared table component, a toast library, a dialog library, or other new npm dependencies.
- The prototype's search, notifications, simulation control, KPI tiles, queue tabs, SLA chips or dark mode.
- Admin settings, users or roles screens.

## Decisions

### D1. Tokens: keep the semantic names, change the values, add the tone pairs
- **Values.** Rewrite `styles.css` `@theme` values using the plan's group 1 table:
  - `primary` is ink `#1E1E29` with white text, and hover is ink 800 `#2D2D3D`;
  - `background` is slate 050 `#F5F5F9`, and `card` stays white;
  - the muted foreground is slate `#52526A`, and borders and inputs use the slate scale.
- **New pairs.** Add `accent` (`#D88728` with ink text), `accent-text` and `accent-soft`.
  - `accent-text` is `#9D5E17`, not the plan's gold 700 `#A5631A`. The contrast test (D3) found `#A5631A` at 4.39:1 on the slate page, under AA. `#9D5E17` reaches 5.19:1 on white, 4.77:1 on the page and 4.70:1 on soft gold. This was the product owner's choice, 2026-11-29.
  - The focus ring and the warning fill keep `#A5631A`. The ring needs only 3:1, and the warning fill carries white text at 4.77:1. Add `success`, `warning` and `info`, each with `-soft` and `-soft-foreground`. Retune `destructive` to `#B23138` with its soft pair.
- **Shape.** Radii are 6, 10 and 14 px. There is one `--shadow-card`.
- **Why.** Components use semantic names (`bg-primary`, `text-muted-foreground`), so most screens change with no component edits.
- **Alternative rejected.** Renaming tokens to the prototype's palette names (`ink-900`) would touch every component for no gain.

### D2. The focus ring is solid gold 700, not 40 % gold
- **The conflict.** The plan's token table sets the ring to "gold at 40 % opacity", but its contrast guardrail says gold `#D88728` is never a focus ring on white. 40 % gold on white is about 1.4:1, below the 3:1 that `console-ux` "Focus is visible" requires.
- **The decision.** `--color-ring` is gold 700 `#A5631A`, which reaches about 4.8:1 on white and about 4.4:1 on slate 050. It is drawn 2 px wide with a 2 px offset, which keeps the prototype's gold look and passes.
- **Alternative rejected.** The prototype's translucent halo fails non-text contrast.

### D3. Contrast is checked by a test, not by eye
- A Vitest test in `packages/ui` parses the `@theme` block of `styles.css`.
- It computes the WCAG ratio for a listed set of text and background pairs: foreground, muted and each `-soft-foreground` on card, page and its soft tone; primary, accent and destructive foregrounds on their fills; accent text on white and on the page; and the ring on white and on the page.
- It asserts at least 4.5:1, or 3:1 for the ring.
- This covers "Token text pairs pass" and stops a later token edit from breaking contrast silently.

### D4. Fonts: six unmodified OFL files, loaded by each app with `next/font/local`
- **The approval.** The product owner approved exactly these six files on 2026-11-29, and nothing else:

  | Source path under `google/fonts/ofl/` | Approved size | Destination |
  |---|---|---|
  | `bricolagegrotesque/BricolageGrotesque[opsz,wdth,wght].ttf` | 408 KB | `packages/ui/src/fonts/bricolagegrotesque/` |
  | `bricolagegrotesque/OFL.txt` | licence text | same folder |
  | `manrope/Manrope[wght].ttf` | 165 KB | `packages/ui/src/fonts/manrope/` |
  | `manrope/OFL.txt` | licence text | same folder |
  | `jetbrainsmono/JetBrainsMono[wght].ttf` | 187 KB | `packages/ui/src/fonts/jetbrainsmono/` |
  | `jetbrainsmono/OFL.txt` | licence text | same folder |

  A font file whose size is far from its approved size stops the download, and the product owner is asked again. Italics, static weights and tools are not approved.
- **Order.** The dated entry in `docs/product/decisions.md` is written before the download, so the repository records the approval before the files arrive.
- **Download.** First resolve the current `google/fonts` `main` commit SHA. Then download the six files from `https://raw.githubusercontent.com/google/fonts/<sha>/ofl/...`, a pinned SHA rather than `main`, so the record is reproducible. They are kept unmodified: no woff2 and no subsetting.
- **Record.** `packages/ui/src/fonts/README.md` records:
  - the source URL and SHA;
  - each file's size and sha256;
  - SIL OFL 1.1 with no Reserved Font Name;
  - each copyright line, copied from the font's own `OFL.txt`.
- **Loading.** Each app has an `app/fonts.ts` that calls `localFont` with a relative path into `packages/ui/src/fonts`. `outputFileTracingRoot` is already the workspace root, and the UI package is in `transpilePackages`.
  - It exposes CSS variables `--font-manrope`, `--font-bricolage` and `--font-jetbrains`, set on `<html>` in `layout.tsx`.
  - `styles.css` sets `--font-sans: var(--font-manrope), <system stack>`, `--font-display: var(--font-bricolage), <system stack>` and `--font-mono: var(--font-jetbrains), ui-monospace, …`.
  - `next/font/local` serves the files from the app at build time, so nothing is fetched from Google.
- **Why not call `localFont` from `packages/ui`?** That needs `next` as a dependency of `packages/ui`, which counts as a dependency change. If Next refuses a font path outside the app directory, the fallback is to ask the product owner about adding `next` as a peer dependency of `packages/ui`. Copying the files into each app is not the fallback, because it duplicates licensed assets.
- **Docs.** The README gets a "Third-party assets" entry. `docs/product/decisions.md` gets a dated entry, "Self-hosted prototype fonts (2026-11-29)". Neither uses the authors' names to promote anything.

### D5. Primitives: five button variants, four alert tones
- **Button variants:**
  - `default`: white, a slate border, ink text;
  - `primary`: ink fill, white text;
  - `accent`: gold fill, ink text;
  - `destructive`: red `#B23138` fill, white text, about 6:1;
  - `ghost`: no fill; plus a size `sm`.
- **Defaults and migration.** `defaultVariants` stays `primary`, so unchanged call sites keep a filled button. The existing `secondary` and `outline` are removed. Every `Button` call site that uses them (found by a search, for example in `approver-panel.tsx`, `confirm-dialog.tsx`, `landing-view.tsx` and `not-allowed-view.tsx`) moves to `default`, or to `destructive` where `console-ux` requires it. Badge variants are their own and change only in group 3.
- **Accent goes on the one main action per screen:** Submit application, Send recommendation, Approve, Prepare offer, Record acceptance, Submit booking, Check booking, Retry booking and Retry payout.
- **Alert tones** are `success`, `warning`, `danger` and `info`. `danger` keeps `role="alert"`, and the other three keep `role="status"`. The old `destructive` variant name maps to `danger`, so no call site has to change and no new alert appears.
- **Other primitives.** Card gets `rounded-lg` and the shadow. `FIELD_CLASS` gets the md radius and the ring from D2. Its fill moves from `bg-background` to `bg-card`: the page is slate now (D1), so this keeps fields white.

### D6. Notices: one live region per page, worded from the refreshed case
- **The region.** A client `CaseNotices` component on the case page renders an empty `role="status"` region from the first paint. A live region only announces changes made after it exists.
- **How an action reports success (as built).** The server actions are unchanged on success: they still return the initial review state, which existing tests pin. A client hook, `useReportingAction`, wraps each panel's action. A result with no problem and no field errors counts as success: the hook reports the action kind to `CaseNotices` through context and returns `{ status: 'done', action }` in the console's own state type.
  - A retry that leaves the status unchanged already comes back as the `retryDidNotSucceed` refusal, so it never produces a notice.
- **How the text is built.** The page passes the refreshed `ApplicationDetail` to `CaseNotices`. A pure function `noticeFor(kind, detail)` (`cases/[id]/notice-text.ts`) returns the sentence for the case's resulting state, exactly as the `console-ux` scenarios word it. The amount and tenor come from the latest approve decision, and the account number from the loan account.
- **Why this works when panels unmount.** After a success, the acting panel usually disappears, because the status moved. The provider sits above the panels at the same tree position, so its state survives the revalidation re-render.
- **Fallback.** If the state does not survive in practice, actions redirect to `/cases/<id>?done=<kind>` and the page clears the parameter with `router.replace`.
- **Return to loan officer.** It redirects to `/cases?notice=returned`. The case list maps `notice` through an allow-list (`returned` only), so the URL text is never echoed onto the page.
- **Refusals.** They keep their existing `role="alert"` problem view and produce no notice. Every notice uses `role="status"`.

### D7. The reasons go into the banner; the summary keeps its own list
- **Reasons.** `OutcomeBanner` gains a `reasons` prop. For REFERRED and AUTO_DECLINED it renders the reasons (text and code) inside the "Decision outcome" region, and the "See the reasons below" sentence is dropped.
- **Why the summary list stays.** The decision summary's h3 "Reasons" list stays exactly as it is, because the journeys assert it there. A duplicate inside a different region does not affect their scoped locators.
- **Label.** The banner gets a small "Automated decision" label as a `<p>` above the h2, never inside it, so the h2 text the journeys assert is unchanged.
- **Replay.** The replay result maps each replayed code to the stored reason with the same code, using a pure helper. A code with no match is shown on its own.

### D8. The final decision line comes from the existing review data
- A pure function `personDecisionLine(detail)` builds the line.
  - It reads the latest approver decision: approve gives the amount, tenor and counter-offer flag, and decline gives the reason label. Without one, it reads the current recommendation, for a RECOMMENDED case.
  - The counter-offer flag comes from the recommendation's kind.
- It renders as one more fact in the case header. Its label is "Decision by a person", which is not "Applicant", so `fact(caseHeader, 'Applicant')` is unaffected.
- **The over-authority next step (W10)** is a separate sentence element after the existing reason. The existing "Approver outside authority" scenario's exact message stays its own text node.
  - **When it shows.** `viewerAuthority.covers: false` also means "nobody can approve this" (`packages/base/src/referral-review/viewer-authority.ts`: a recommended decline, or a not-approvable case). So the trigger is all three of these:
    - `covers === false`;
    - `reason !== null` (null means there is no recommendation to check);
    - `reason` is not one of the values of `NOT_APPROVABLE_TEXT`, the typed shared constant exported by core.
    
    What remains is an authority refusal: amount, grade or no authority recorded. A not-approvable reason already says what to do, so it gets no extra sentence. The console never compares amounts or grades itself.
  - The sentence is the same for every authority refusal. `viewerAuthority.reason` already carries the API's own wording for which one it is.
  - The console's sentence ("Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer.") is console wording, stated in the `credit-approval` delta.

### D9. Navigable case page
- **Section links.** A `<nav aria-label="Case sections">` sits under the header. It links to the id of each section present, named Decision, Review, Offer, Booking, Loan account and History. None of those names matches an existing link name.
- **Nothing is hidden (product owner's choice, 2026-11-29).** The plan's "show only Warning and Fail" and "first rows of the schedule" would contradict `automated-decision` "The case page explains the decision" ("each rule's result") and `loan-disbursement` "The case page shows the loan account and schedule read from the simulated core" ("every schedule line"), and the Scenario tests that pin those counts. The product owner chose to keep every rule and line shown. So no existing spec or test changes, and W4 shortens the page in these ways instead:
  - **Rule results** keep every row and are ordered Fail, then Warning, then Pass, with a stable order inside each group. The "Rule results" heading and the `li` structure stay, because `case.scenarios.test.tsx` counts 12 `li`s.
  - **The schedule** keeps every line inside a `div` that is a `region` with `tabIndex={0}`. It has an accessible name that is not the name of any existing region ("Schedule lines"), a `max-height` of about 24 rem with `overflow-y: auto`, and a sticky `thead`. Every row stays in the DOM and the accessibility tree, so the tests that count 24 or 36 lines are unaffected.
  - **Section links** give the jump.
- **Lane D check.** Before W4 starts, read the merged AIM-10 part 2 journeys for anything that assumes the schedule is not in a scroll area (for example a full-page screenshot or a scroll-into-view). If one conflicts, stop and raise it, rather than editing lane D's tests.

### D10. Formats
- **Dates.** `formatInstant` changes to day-first "29 Nov 2026, 7:03 AM (Manila)", using explicit `Intl.DateTimeFormat` parts with the `Asia/Manila` zone so the output is the same on the server and in the browser. `case-detail-view.tsx`'s raw `decisionDate` goes through `formatCalendarDate`.
- **Money in service results.** A small map of the detail keys that are money (for example `monthlyObligations`) formats those values with `formatPesos`. Other values are unchanged.
- **Age and score.** No shared formatter exists for these. Two small helpers in `packages/ui`, `formatAge` ("<n> years") and `formatScore` (the number, or `NOT_SCORED_LABEL`), are used by the header and the decision summary. The banner's score line is left alone.
- **Type.** `Money` gets `tabular-nums`. Account numbers, request keys and timestamps get `font-mono`.

### D11. Forms
- **Application and sign-in forms:**
  - each field gets `aria-invalid` and `aria-describedby`, pointing to its message `<p id>`, which has no role;
  - one `role="status"` region inside the form says "<n> fields need attention.";
  - no field message gets `role="alert"`, so the sign-in helper still reads `form [role="alert"]` as a refusal only.
- **Primitives.** The local `Select`, `Checkbox`, `Field` and `FieldMessage` in `application-form.tsx` and `review-fields.tsx` are replaced by the `packages/ui` primitives, only where that changes what the user sees. The case panels keep their existing per-field `role="alert"`, which is already in place and counted nowhere in e2e.
- **W7.** The client-side validation in `review-validation.ts` returns "Choose a reason." and "Enter a note." per field. These strings are console wording in `review-text.ts`, not `REVIEW_MESSAGES` in core. The override explanation renders once, above the reason fields.

### D12. Sign-in messages (security-reviewer in scope)
- **W8.** For `CONSOLE_NOT_ALLOWED`, the sign-in form splits the detail on the first `https?://` address. It strips a trailing full stop from the address, renders it as an `<a href>`, and keeps the full sentence text identical. Any other scheme stays plain text. No new environment variable is needed, because the API already uses the configured console URLs.
- **W9.** The sign-in server action in each console reads `Retry-After` from the 429 response. It accepts a positive whole number of seconds only (`/^\d+$/`, not 0, capped at 3600). A zero is treated as unusable, because "Try again in 0 seconds." would contradict the refusal. and passes `retryAfterSeconds` into the form state, which renders "Try again in <n> seconds.". The change touches `apps/*/lib/api-client.ts` or the sign-in action only for this header. Nothing about the attempt is logged.

### D13. Error pages
- On the landing page (W12, role-access delta), the planned-features card's heading changes from "Coming in later items" to "Planned features". The old heading talked about backlog items, which the delta removes from the screen. No journey or spec asserts the old heading.
- `NotAllowedView` gains `backHref` and `backLabel`. The staff console passes `/cases` and "Back to cases". The admin console keeps its current link.
- In `problem-view.tsx`, a 404 on the case route renders "Case not found", with the API's detail and "Back to cases". Other statuses keep `ErrorView` with "Try again".

### D14. Shell (group 5): deferred, kept as the brief for the follow-up change
- A `(console)/layout.tsx` per app renders a 248 px ink sidebar, with a gold active indicator on a role-filtered list of links.
- The header links move into the sidebar. The sidebar takes a list of link names the page's own content already shows, and leaves those out. On the landing page that is the "Available now" list ("Case list", "New application"). On the case list, it is its own "New application" link, if present. So every link name is one link on the page.
  - This keeps `sign-in.spec.ts:26` (the "Available now" list), and the strict `getByRole('link', { name: 'Case list' })` in `unauthorized.spec.ts:32` and `:36`, passing unchanged.
  - `main > header`, the h1s and "Sign out" stay where the journeys find them.
- Below 860 px, the sidebar is a drawer opened by a menu `button` with `aria-expanded` and `aria-controls`. Escape closes it and returns focus to the button. It is built with React state, with no dialog dependency.
- The gate: AIM-10 part 2 merged to main, then main merged into this branch, by about Sun 20:00. Otherwise D14 is dropped, its requirement is removed from the `console-ux` delta before archive, and it is listed as a deferral.

## Risks / Trade-offs

- **[Notice state lost on revalidation]** → D6 fallback (redirect with an allow-listed `?done=`). The unit test renders `CaseNotices` across a re-render with a new `detail` to prove the state is kept.
- **[`/cases?notice=returned` breaks a journey asserting `/\/cases$/` after a return]** → Today's journeys assert that only after following "Case list". Check lane D's journeys after its merge. If one asserts it after a return, clear the parameter with `router.replace` on the case list.
- **[Lane D relies on the schedule not being in a scroll area]** → the D9 check before W4. Raise it, don't edit their tests. No rows are hidden, so row counts can't break.
- **[W4 shortens the page less than the plan hoped]** → An accepted trade (the product owner's choice). The section links and the scroll area for the schedule carry most of it, and "Shorter page" still holds.
- **[Fonts path outside the app is refused by the bundler]** → ask about the peer dependency (D4). Until then, the system stack still renders, because the fallbacks are in the stack.
- **[Date format change breaks unit tests that pin the old format]** → those tests follow the spec delta "Dates and money read the same way everywhere". Update them in the same task, and note it in the AI log. Never delete them.
- **[Banner reasons duplicate the summary's list]** → A conscious trade. The banner gives the reasons where staff look, and the record keeps the full list. Section links (W4) shorten the distance anyway.
- **[Big visual diff on freeze day]** → The order puts the minimum (G1, G2, G4a) first. Each group is a separate commit and can be reverted alone.
- **[The over-authority sentence is not wording from the API]** → The reason shown first is the API's own `viewerAuthority.reason`, unchanged. For an amount refusal, that is the `amountAboveAuthority` line. The next-step sentence after it is console wording, stated in the `credit-approval` delta.

## Migration Plan

No data or API migration. The change ships in one PR with one commit per layer: `packages/ui`, `apps/backoffice`, `apps/admin`, then docs. Rollback is reverting the PR. Dropping only the fonts means reverting the `fonts.ts` imports, because the fallbacks are already in each stack.

## Open Questions

- The exact wording of each status notice is ours, in the prototype's voice. The product owner can reword any of them at review without changing the design, as long as the spec delta changes with it.
