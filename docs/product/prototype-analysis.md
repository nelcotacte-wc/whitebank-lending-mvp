# WhiteBank Lending prototype: analysis

Source: the "WhiteBank Lending Prototype" artifact shared on 27 Nov 2026 (single HTML file, ~290 KB, ~1,500 lines of JS). Read in full from the source, not from screenshots. The organisers say it is **for reference only**: use it to understand screens and flows, build our own MVP. Where the PRD disagrees, the PRD wins.

## 1. What the prototype is

- A **staff back-office** called **"Lending Ops"** (sidebar subtitle "Whitebank Lending"). There is **no borrower UI**: borrower actions appear as a dashed "Borrower side · simulated" card with a "Simulate borrower action" button.
- Multi-role demo with a **role switcher** (9 roles) and **seeded data in `localStorage`** (`wbl-proto-v2`), a "Reset demo data" button and a **guided simulation** ("▶ Run simulation") that plays flows across roles.
- Naming: platform **WhiteBank** (Lending, Core, apps); tenant bank **Kalinaw Bank** (logo "KB", `tnt_kalinaw`); env badge **PROD**. Currency PHP, dates "25 Nov, 10:30" style, simulated clock starting 25 Nov 2026 10:30.
- Scope is far beyond the MVP: 3 products (personal, salary, home loan), ~45 screens in 8 nav groups (work queues, applications, closing and booking, collateral, collections, reports, compliance, configuration). Several items carry a **Phase 2** badge (agency assignment, staged disbursement, champion/challenger, pooled models, multi-tenancy, platform operator role).

**The MVP slice is flow F2** ("Referred loan, end to end", Joel Reyes, personal loan ₱200,000). It matches the Demo Day ask exactly: *a loan that needs an approver's review, from application to booking, plus its decision record, loan account and case history*.

## 2. Roles

| Key | Person | Title | Lands on | In MVP? |
| --- | --- | --- | --- | --- |
| branch | Grace Lim | Branch officer, Quezon Avenue branch | Work queues | Yes, if we keep assisted application as the entry point |
| officer | Paolo Tan | Loan officer / credit analyst | Work queues | **Yes**: reviews referred cases, requests info, recommends |
| approver | Rina Aquino | Approver, authority ₱1,000,000, grades A–C | Approvals | **Yes**: approves, declines, returns |
| ops | Marco Bautista | Loan operations (booking **maker**) | Booking | **Yes** |
| opssup | Ella Reyes | Loan operations supervisor (booking **checker**) | Booking | **Yes** |
| compliance | Diane Yu | Compliance / audit, **read-only everywhere** | Audit log | Nice to have (audit view) |
| collections | Jun Ramos | Collections team lead | Collector queue | Defer |
| risk | Celia Ortiz | Credit risk manager | Decisioning dashboard | Defer (rules as versioned seed config) |
| admin | Leo Santiago | Tenant administrator | Products | Defer |

Read-only behaviour: compliance sees every screen, every action button is disabled with the tooltip "Read-only access", and a banner says "Compliance can open every screen but cannot change anything."

## 3. The personal loan product (PL)

| Setting | Value |
| --- | --- |
| Amount | ₱20,000 – ₱500,000 |
| Tenor | 6 – 36 months (prototype uses 12/18/24/36 in seeds) |
| Auto-approval limit | ₱300,000 (above it → referral) |
| Core product | `CORE-PL-01`, product config version `v6` |
| Pricing | **add-on** rate per month by grade: A 1.2%, B 1.4%, C 1.6%, D 1.8%, E 2.0% |
| Amortisation | add-on, equal instalments |
| Processing fee | 2% of amount (grade A: "Waived fee, payroll partners" promo) |
| Late penalty | 3% of amount due per month |
| Channels | Mobile, web, branch, file intake |
| Docs required | Government ID always; latest payslip if employed; 6 months statements if self-employed; 3 months statements on request (thin file) |

"Changes apply to new applications only. In-flight applications keep the version they started on." Each application stores `version` (config) and `ruleset` (e.g. `v4`).

Salary loan (SL, ₱10k–₱300k, 6–24 mo, auto-limit ₱200k) and home loan (HL, ₱1M–₱15M, 60–240 mo, 8% p.a. fixed 3 years, declining balance, always referred, collateral and committee) are out of MVP scope.

## 4. Decision engine (exact logic)

Pipeline shown to staff: **Data gathering → Policy rules → AI score → Decision bands → Approve · Refer · Decline**. "The AI model recommends; the bank's rules and bands decide."

### 4.1 Policy rules (rule set v4)
| id | Rule | Type | Result when broken |
| --- | --- | --- | --- |
| age | Applicant age 21–65 | Knockout | fail ✕ |
| sanctions | No sanctions or watchlist match | Knockout | fail ✕ ("Match: OFAC SDN") |
| default | No existing default | Knockout | fail ✕ |
| dti | Debt-to-income at or below 40% (param) | Referral trigger | warn ! |
| mismatch | Declared vs verified income within 15% | Referral trigger | warn ! |
| thin | Bureau file sufficient (Full file) | Referral trigger | warn ! |
| limit | Amount within auto-approval limit | Referral trigger | warn ! |

Derived variables: `dti = monthly obligations ÷ verified monthly income`; `income_variance = (declared − verified) ÷ verified`; `years = years as customer`.

### 4.2 Score (PL-Score 3.2, deterministic stand-in)
```
s = 560
  + min(years, 8) × 11
  + bureau: Full file +45 · Thin file +5 · none −10
  + dti: <25% +45 · <35% +25 · <45% 0 · else −35
  + stable salary inflow +30
  − recent missed payment 40
score = clamp(round(s), 450, 820)
grade: A ≥740 · B ≥700 · C ≥600 · D ≥560 · E below
PD %  = max(0.6, round((900 − score) / 9) / 10)
```
Top reasons: up to 4 chips, positive (+) or negative (−), e.g. "Thin bureau file: 1 trade line", "Debt-to-income 43% is above 40%".

### 4.3 Outcome
1. Any knockout fails → **auto-decline** ("Policy knockout: <rule>"), shown as *Not scored*.
2. Score < 600 (decline band) → **auto-decline**.
3. Any referral trigger (thin, mismatch, dti, limit, score in 600–699 referral band, custom rule) → **refer**.
4. Otherwise → **auto-approve**.
5. Overrides: bureau down → refer ("Credit bureau unavailable: routed to manual review", never decline); kill switch on or product automation not live → refer.

Bands: approve ≥ 700, refer 600–699, decline < 600. Note grade C (600–699) equals the refer band, so every auto-approve is grade A or B.

### 4.4 "AI recommendation"
Shown on referred cases as "AI recommendation: Approve ₱100,000 over 36 months". For new applications it is `min(requested, verified income × 4)` rounded to ₱10,000. The officer's recommendation is compared against it (see §6).

## 5. Status machine

Stepper on the case page: **Submitted → Checks → Review → Approval → Offer → Documentation → Booking → Disbursed**. Sub-stages map onto it: Info requested → Review, Committee → Approval, Pending checker / Booking failed → Booking, Draft → Submitted. Declined and Withdrawn show "Submitted, Checks, Decision" then a red stop.

| From | Action (who) | To | Notes |
| --- | --- | --- | --- |
| (new) | Save draft (branch/officer) | Draft | needs name; "resumable for 30 days from any channel" |
| Draft / new | Submit (branch/officer) | **Offer** (approve) · **Review** (refer) · **Declined** | checks + decision run on submit; refer assigns an owner (round robin), SLA 8h |
| Review | Request information (officer) | Info requested | pick ≥1 item; message + due date (3 or 5 days); SLA 72h |
| Info requested | Borrower uploads (simulated) | Review | statement analysis card added; SLA 4h |
| Review | Recommend decision (officer) | Approval | approve / counter-offer / decline; owner cleared; SLA 8h |
| Approval | Approve (approver, within authority) | Offer | confirm modal shows monthly repayment; offer = recommended amount/tenor |
| Approval | Approve, above authority (amount > ₱1M or grade not A–C) | Committee | "Route to committee" modal (PL never realistically hits this) |
| Approval | Confirm decline (if recommendation is decline) | Declined | |
| Approval | Decline (approver) | Declined | reason code required |
| Approval | Return to analyst (approver) | Review | |
| Offer | Borrower accepts, acknowledges disclosure, e-signs (simulated) | Booking | docs → Signed / Acknowledged; SLA 8h |
| Offer | 5 days without acceptance (system) | Withdrawn | "Offer expired after 5 days without acceptance" |
| Documentation | Generate documents and send for e-signature (ops) | Documentation (awaiting signature) | DocuSign; Resend reminder |
| Documentation | Borrower e-signs (simulated) | Booking | |
| Booking | Submit booking for checker (ops) | Pending checker | only if every checklist item passes; creates idempotency key |
| Pending checker | Approve and book (opssup, ≠ maker) | **Disbursed** | core creates `LN-2026-####`, funds released |
| Booking (failed) | Retry booking (ops) | Disbursed | same idempotency key |
| any pre-booking stage | Withdraw (officer/branch) | Withdrawn | reason required; "cannot be reopened" |
| Review / Info requested | Reassign (officer), Pick from unassigned | same | logged with reason |

Two closing paths exist in the prototype (Offer → accept and sign in app → Booking, and Documentation → generate docs → sign → Booking). **Pick one for the MVP** and record it as an assumption.

## 6. Trust controls the prototype demonstrates (the scoring hot spots)

### Maker-checker
- **Credit decision**: officer recommends, approver decides. Approver cannot act until a recommendation exists.
- **Override of the AI recommendation**: if the officer's decision or amount/tenor differs, a **reason code is required** (6 codes, e.g. "Verified income supports a higher amount", "Strong deposit relationship with Kalinaw"). If the decision changes or the amount differs by **≥ ₱50,000**, it is "above threshold" and the approver's approval counts as the **second approval**; smaller differences just record the reason.
- **Approver authority**: ₱1,000,000 and grades A–C; above → committee.
- **Booking**: ops submits (maker), supervisor approves (checker). Self-check is blocked: "You prepared this booking; a different user must approve it." Only `opssup` can check: "Only a loan operations supervisor can check bookings."
- **Config changes** (products, rule sets): draft → submit → a different user approves and publishes. "You submitted this change; a different user must approve it."
- Segregation of duties screen: "Self-approval is blocked by design; any attempt is listed here."

### Exact money
- Prototype uses JS floats and labels figures "calculated by core". **We have no core, so we own the maths**; use integer centavos or a decimal type and a stated rounding rule.
- Formulas: `monthly = amount × (1/tenor + rate)`; `fee = 2% × amount`; `net proceeds = amount − fee`; `total of payments = monthly × tenor`; `finance charge = total − amount + fee`; **EIR** = monthly IRR on net proceeds (bisection), annualised as `(1+m)^12 − 1`.
- Worked examples (prototype formulas, unrounded monthly):

| Amount / tenor / grade | Monthly | Fee | Net | Total | Finance charge | EIR p.a. |
| --- | --- | --- | --- | --- | --- | --- |
| ₱150,000 / 24 / A | ₱8,050.00 | ₱3,000 | ₱147,000 | ₱193,200.00 | ₱46,200.00 | 31.57% |
| ₱120,000 / 36 / C | ₱5,253.3333… | ₱2,400 | ₱117,600 | ₱189,120.00 | ₱71,520.00 | 39.83% |
| ₱300,000 / 24 / B | ₱16,700.00 | ₱6,000 | ₱294,000 | ₱400,800.00 | ₱106,800.00 | 36.76% |

  The ₱120,000/36/C case is the trap: rounding the instalment to ₱5,253.33 gives a total of ₱189,119.88, ₱0.12 short. Decide the rule (e.g. round half-up to the centavo, last instalment absorbs the difference) and test it.

### No duplicates
- **Duplicate application**: same customer + same product + an open stage → blocked with "<name> already has an open Personal loan application". (Prototype matches by name; we should match on customer ID / government ID.)
- **Duplicate booking**: idempotency key `bk-<APP-id>-<hex>` created on submit; "Submitting again is blocked, so the loan can never be booked twice"; double submit toasts "Already submitted. Duplicate blocked."
- **Retry after failure** reuses the same key; "Core confirmed no earlier account". Reconciliation card: sent to core / confirmed / open exceptions / **duplicates detected 0**.

### Failure handling
- Booking failure: "Core banking timeout after 30s (POST /loans). No account was created." → case stays in Booking with `booking.status = failed`, appears in **Booking exceptions** with key and attempts, **Retry booking** button.
- Bureau outage → manual review, not decline.
- Upload validation: PDF/JPG/PNG up to 10 MB, virus-scanned. Errors: "HEIC files are not accepted. Upload a PDF, JPG or PNG." / "This file is 38 MB. Files must be 10 MB or smaller."
- Provider fallbacks table (bureau → manual review, eKYC → branch verification, AML → hold case, fraud → continue and flag, e-signature → wet signature, OCR → manual entry, core → queue and retry idempotently).

### Traceable records
- **Decision record** (modal, "Immutable. Every input, version and outcome is stored so the decision can be reproduced later."): `decision_id` (DR-1042-01), `outcome`, `score`, `grade`, `probability_of_default`, `rule_set`, `model`, `config_version`, `inputs.amount`, `inputs.tenor`, `inputs.bureau`, `rules` (id:pass/fail/warn), `trigger`, `recorded_at`.
- **Case history** ("Activity history" card): who · what · when, newest first, including System and Borrower entries.
- **Audit log**: when, who, role, action, target; filterable; "Tamper-evident and searchable; entries cannot be edited or deleted."
- **Loan account**: core loan number `LN-2026-####`, disbursed amount, monthly, paid-to account ("Kalinaw Savings ••4410").
- PII: government ID masked `PSN-••••-••••-1234`; **Reveal** needs a confirm and is logged ("Revealed masked government ID"). Integration payloads "stored with personal data masked".
- Consent: three consents required to submit (credit bureau check, data processing under the Data Privacy Act, terms and conditions v3.2), stored with terms version, time and channel.

## 7. Screens that matter for the MVP

**Work queues** (landing for officer/branch): KPIs (In my queue, Team queue, Past SLA, Bank-wide open today); tabs My queue / Team queue / Unassigned (with Pick); table columns Applicant (avatar, name, APP id) · Product (+channel) · Amount (+tenor) · Stage pill · Reason (first trigger) · Grade badge · SLA chip · Owner. Rows are clickable and keyboard-accessible.

**Case page** (`#case-APP-1042`): header with name, facts (product · amount over tenor, channel, created, CIF or "New to bank", masked Gov ID + Reveal, config version, owner), stage pill, SLA, "Decision record" button; stage stepper; outcome banner (auto-approved / referred with triggers / auto-declined "Borrower sees a plain-language decline without scores"). Two columns:
- Left: Decision summary (big score, grade, band scale 450–820 with decline/refer/approve zones, PD, model, rule set, top reasons chips, AI recommendation, tag "Score returned in 1.4s") · Policy rule results (✓ ✕ ! with values) · Bank statement analysis (after upload) · Credit bureau · Relationship ("Read live from core banking") · Checks table (eKYC HyperVerge, AML LSEG World-Check, fraud SEON, bureau TransUnion).
- Right: **Next action** card (role- and stage-specific buttons, see §5) · Borrower side simulated card · Documents (status pills, "All versions" modal with version, added by, retention) · Activity history.

**Modals in the referred flow**: Request information (checkboxes, borrower message, due date) · Recommend a decision (recommendation select, amount, tenor, reason code, rationale, inline errors) · Approve confirm ("Approve ₱120,000 over 36 months?" with monthly) · Decline (reason code) · Return · Disclosure statement (Truth in Lending) · Credit memo (auto-generated text) · Withdraw · Reassign.

**Approvals**: KPIs; tabs Credit decisions / Restructuring / Write-offs; decision rows show recommendation and an "Override · 2nd approval" pill.

**New assisted application**: 1 Customer (existing customer select pre-fills from core, name, age, employer) · 2 Loan request (product, purpose, amount with range hint, tenor with range hint, declared income, obligations, live "Indicative monthly repayment at grade C pricing") · 3 Documents (Scan ID, Scan payslip / Upload file; OCR mismatch banner with "Use verified ₱64,000" / "Keep declared, flag for review") · Consent (3 checkboxes) · Submit / Save draft. "Running checks" interstitial (~1 s). Field errors: "Enter the customer's full name.", "Enter the customer's age.", "Amount must be between ₱20,000 and ₱500,000.", "Tenor must be 6 to 36 months.", "Enter declared monthly income.", "All three consents are required before submitting." Toast "Fix the highlighted fields".

**Booking**: KPIs; Ready to book table; Waiting for checker table (maker, key); **Pre-booking checklist**: Approvals complete · Documents signed · KYC valid (refreshed within 12 months) · Disbursement account verified. "Submit booking for checker" disabled until all pass ("Complete every checklist item first").

**Booking exceptions**, **Disbursements**, **Documents and signing**, **Audit log**, **SLA watch**, **All applications** (tabs In progress / Closed / All, Outcome column).

## 8. SLAs and timers
Review 8 business hours (escalates to credit team lead) · Approval 4 business hours (head of credit) · Documentation 24 h · Booking 4 h · Info requested 72 h · Offer expires after 5 days · Signatures expire after 10 days. SLA chip: negative → red "3h over"; ≤ 2 h → amber "2h left"; else green.

## 9. Design system

- **Layout**: 248 px dark sidebar (`--ink-900`) with grouped nav, gold active indicator and count badges; sticky translucent top bar (breadcrumb, search "Search screens, customers or references", simulation button, tenant logo, PROD badge, notifications bell with count, role menu); content on `--slate-050`. Two-column `split` 1.65fr / 1fr, collapses under 1100 px; sidebar becomes a drawer under 860 px; KPI grid 4 → 2 → 1.
- **Fonts**: Bricolage Grotesque 700/800 (page titles 26 px, KPI numbers), Manrope 400–800 (body 14 px/1.5), JetBrains Mono (IDs, keys, timestamps). Tabular numbers for money.
- **Colours**: ink 900 `#1E1E29` / 800 `#2D2D3D`; slate scale `#52526A` → `#F5F5F9`; gold accent 500 `#D88728` (700 `#A5631A`, 050 `#FBF3E3`); green 700 `#2E7D5B`; red 700 `#B23138`; blue 700 `#435289`. Focus ring `rgba(216,135,40,.40)`.
- **Shape**: radius 6 / 10 / 14 px; soft card shadow.
- **Buttons**: default (white, border), `pri` (ink), `acc` (gold, main CTA e.g. "Submit application"), `dan` (red text), `sm`, `ghost`; disabled greyed with tooltip.
- **Components**: status pills with dot (ok green / warn gold / bad red / info blue / neutral), grade badge A–E, SLA chip, KPI card (uppercase label), tabs with counts, data table (uppercase 10.5 px headers, gold row hover), stage stepper, outcome banner (`trig` ok/bad/info), score scale, rule rows (✓ ✕ !), reason chips (+/−), key-value list, document row with "PDF" tile, activity list, modal with inline error and Cancel/Confirm, toast (bottom, max 3, 3.8 s, ok/warn/bad), toggle, version badge (Published / In review / Draft), read-only banner, empty state ("Queue is clear").
- **Accessibility**: `aria-label`s, focus-visible ring, Escape closes modal/popovers, Enter opens a focused row, reduced-motion respected.
- **Voice**: plain, sentence case, specific. Every action ends in a toast that says what happened ("Recommendation sent to Rina Aquino (approver)", "Booked: LN-2026-1201. Funds released."). Borrower-facing reason codes have separate staff and borrower wording (R01 "We could not confirm enough credit history.", R02, R03, R04, R09 "Your application does not meet our lending requirements.").

## 10. Data model implied

- **Application**: id `APP-####`, customer (name, age, CIF or new-to-bank, employer, gov ID), product, amount, tenor, purpose, channel, stage, owner/assignee, created, SLA, declared income, verified income, obligations, consent + terms version, config version, rule set, offer, signed flag, withdraw reason, info request.
- **DecisionRecord** (immutable): outcome, score, grade, PD, model, rule set, config version, inputs, rule results, trigger, reasons, recorded_at.
- **Recommendation**: by, decision (approve/counter/decline), amount, tenor, reason code, override level (above/below), note.
- **Offer**: amount, tenor, grade (→ pricing), disclosure figures.
- **Document**: type, status (Missing, Received, Verified, Sent for signature, Signed, Acknowledged), version, added by, retention.
- **Booking**: status (pending, booked, failed), maker, checker, idempotency key, attempts, error.
- **LoanAccount**: loan number, principal, monthly, disbursed to, disbursed at.
- **CaseEvent** (history) and **AuditEvent** (when, who, role, action, target).
- **Product** and **RuleSet**: versioned, published vs draft, maker-checker on publish.
- **User/Role** with authority limit (approver ₱1,000,000, grades A–C).

## 11. Gaps and inconsistencies to turn into assumptions

1. **Who applies?** The prototype has no borrower UI. Check the PRD: borrower web app, staff-assisted only, or both. (Our MVP likely needs at least a simple borrower path or an honest "simulated borrower" step.)
2. Money uses floats and "core" computes figures; we must own exact arithmetic and rounding.
3. Duplicate check by name only; use a real identity key.
4. Knockout cases are labelled "Not scored" while the engine still computes a score.
5. Two closing paths (Offer accept-and-sign vs Documentation generate-and-sign).
6. Auto-approved PL cases go straight to Offer with no human; the demo needs the referred path, but auto-approve must still work.
7. Committee is reachable only above ₱1M or grade D/E; for PL (max ₱500k, D/E auto-declined) it is effectively unreachable, so defer it.
8. The "AI recommendation" is a simple formula; decide whether the MVP shows a deterministic recommended amount and keep the override-reason rule.
9. Booking approval and disbursement happen in one step; no separate disbursement failure path except booking exceptions.
10. Age is entered directly; no date of birth.
11. Role switcher is a demo device; the MVP needs real authentication with roles enforced on the backend.
12. Time is simulated; SLAs in business hours need a calendar (PH holidays per tenant settings) or a stated simplification.

## 12. Suggested MVP cut

**Must**: application capture with validation and consent → mocked checks → decision engine with immutable decision record → officer review (request info, recommend with reason code) → approver approve / decline / return with authority check → offer with disclosure statement and borrower accept/sign → booking maker-checker with idempotency key → simulated core failure and retry → loan account → case history and audit log. Backend-enforced roles, exact money, duplicate application and booking guards, tests for each.

**Should**: work queues with My/Team/Unassigned and SLA chips, draft save/resume, withdraw, gov ID masking with logged reveal, read-only compliance audit view.

**Defer** (document as Won't for MVP): salary and home loans, collateral, credit committee, collections, reports, configuration UIs (keep product and rule set as versioned seed data), file/email intake, AI model registry, integrations screens, guided simulation.
