# PRD analysis: WhiteBank Lending, Draft v0.1 (25 Nov 2026)

Source: the WhiteBank Lending PRD artifact released Fri 27 Nov 6 PM. Read in full: 14 sections, 9 roles, 12 capability areas, 8 flows (F1–F8), 139 requirement IDs. The PRD is marked confidential, so this file paraphrases and cites IDs instead of copying text. **Where the mechanics document narrows scope, it wins over this file.**

> **Status (27 Nov, later):** the mechanics, the Port Kit and the prototype have since been read. Where they differ, `mvp-definition.md`, the ADRs and `BACKLOG.md` win. Superseded here: §3's branch-intake entry point (the loan officer creates the application); A-3 (the prototype has a supervisor, Ella Reyes); A-4 (authority covers amount and grades A–C); A-5 (prototype grades and bands: approve ≥ 700, refer 600–699, decline < 600, auto limit ₱300,000); A-7 (ADR-001: add-on interest, `numeric` + decimal.js); A-9 (the prototype expires offers after 5 days; offer expiry is out of scope). IDs below are shortened; the PRD's form is `LND-<module>-<n>`.

## 1. What the PRD actually is

It is the **full phase 1 + phase 2 product**, not an excerpt sized for a weekend: origination, decisioning, AI scoring, documents, collateral, booking, self-service, collections, reporting, compliance, integration hub, multi-tenancy. Our brief is *one personal loan, application to booking, web only*. So the job is not "build the PRD"; it is **pick the one path through it that proves trust, and show I understood the rest well enough to defer it on purpose.**

Requirement count check (matches the 139 on the cover):

| Module | IDs | Count | MVP relevance |
| --- | --- | --- | --- |
| Product configurator | PC-001…009 | 9 | one seeded product as data; version pin |
| Intake | INT-001…007, 010, 011 | 9 | **core** (INT-008/009 are missing: numbering gap, probably removed) |
| Workflow | WF-001…012 | 12 | **core** (status machine, matrix, maker-checker, case view, history) |
| Documents | DOC-001…007 | 7 | light (disclosure/agreement record) |
| Collateral | COL-001…006 | 6 | defer (home loans only) |
| Booking | BKG-001…006 | 6 | **core** (checklist, core account, idempotency, exceptions) |
| Self-service | SS-001…008 | 8 | stand-in only (borrower apps are out of the prototype) |
| Collections | CLX-001…008 | 8 | defer (after booking) |
| Reporting | RPT-001…007 | 7 | defer, maybe a tiny decision-mix view |
| Notifications | NTF-001…003 | 3 | defer (log line at most) |
| Platform | PLT-001…006 | 6 | audit log + tenant_id only |
| Rules engine | DEC-001…009 | 9 | **core** subset: knockouts, bands, triggers, reason codes |
| AI scoring | AIS-001…012 | 12 | cold-start scorecard + reasons + override capture |
| Integration hub | IH-001…009 | 9 | simulated providers, labelled, timeout → referral |
| NFR | NFR-001…016 | 16 | 005, 007, 011 matter; the rest are design-notes talk |
| Compliance | CMP-001…012 | 12 | 001 consent, 002 disclosure, 005 AML, 010 audit, 011 SoD |

## 2. The three principles, and what they force in our design

**P1 Configurability is the product.** Product limits, pricing grid, bands, triggers, approval authority are *data*, not `if` statements. Applications are **pinned to the config version they started on** (PC-006). Cheap to honour: store a `config_version` on the application and read thresholds from a seeded config row. Expensive to fully honour (editor UI, maker-checker on config, F8) → defer, but say so.

**P2 A clear line with the core.** Lending owns application + decision; core owns the account, schedule, balances. *Lending never computes schedules as a system of record; quotes come from the core calculation API* so the offer matches what gets booked. Pricing (the rate per grade) is lending's; arithmetic is core's.
→ Build a **core-banking simulator behind an adapter interface** (create account, quote/calculate, disburse). Put the amortisation math **in the simulator**, not in the lending module. This is our strongest defense answer for "why is the schedule over there?". Note §9.5 says the real dev route is "the WhiteBank core sandbox, which White Cloak runs": check the participant guide for whether one is provided.

**P3 Compliance is built in.** Consent with terms version + timestamp + channel (INT-006), disclosure statement with EIR and total cost of credit before signing (CMP-002), immutable audit, segregation of duties.

## 3. The demo flow is F2 (with F3's front door)

The demo must show *a loan that needs an approver's review, application → booking, plus decision record, loan account, case history*. That is **F2: Joel Reyes, ₱200,000, thin file, score 612 (C), counter-offer ₱120,000 / 36 months, approved by Rina Aquino within her ₱1,000,000 authority, booked by loan operations with maker-checker.**

Borrower apps are explicitly *not* in the staff application or the prototype, and the brief says web only. So the entry point should be **F3's branch-assisted intake** (INT-005: same rules as digital; consent captured on the customer's behalf). That keeps everything inside one staff web app and is fully PRD-sanctioned.

Proposed MVP path (each arrow is a backend-enforced transition with a history entry):

```
Branch officer (Grace)  : create draft → capture consent → submit         [dup check, validation]
System                  : checks (KYC/AML/fraud/bureau sims) → knockouts → scorecard → bands/triggers
                          → decision record (immutable)  → REFERRED (thin file)
Loan officer (Paolo)    : review case view → recommend counter-offer ₱120k/36m + reason code (differs from model)
Approver (Rina)         : approve within authority  [maker ≠ checker; amount ≤ authority; one decision only]
Borrower (stand-in)     : offer + disclosure shown → accepted & signed (recorded at branch)
Loan ops (Marco)        : pre-booking checklist → submit booking (maker)
Loan ops supervisor     : approve booking (checker) → core sim creates account (idempotent) → disburse
Anyone with access      : case history timeline, decision record, loan reference
```

F1 (auto-approve) and F6 (sanctions knockout → auto-decline) **fall out of the same pipeline for free** once bands and knockouts exist. They are cheap, high-value tests and good 30-second demo extras. F4, F5, F7, F8 are out.

## 4. Maker-checker: what the PRD really says (and a contradiction)

Three distinct pairs (section 4, WF-005, CMP-011):

| Action | Maker | Checker | MVP? |
| --- | --- | --- | --- |
| Credit decision on a referred case | loan officer recommends | approver within delegated limits (WF-004) | **yes** |
| Booking and disbursement | loan operations | **loan operations supervisor** | **yes** |
| Override above threshold | approver | a second approver | maybe (one extra rule) |
| Rule/product/model change | CRM or tenant admin | the *other* one of {CRM, tenant admin} who didn't draft | no (F8) |
| Restructure / write-off | collections | approver | no |

Things to get right:
- **Roles are configurable and can be merged** (PLT-001, section 4.1). So the check must compare **user ids, not roles**: "the user who recommended / submitted booking ≠ the user approving".
- "Loan operations supervisor", "committee member", "collections team lead" are **not** among the nine roles; they are designations within a role. Model as role + capability flag (e.g. `can_check_booking`) or an approval-authority row. The PRD names **no supervisor persona**: we add a synthetic one.
- **Contradiction:** F1 says "no staff touch before booking where the tenant allows straight-through booking", while section 4 and F1's own step 05 say booking is maker-checked. Our call: booking is always maker-checked in the MVP (it's what's scored); straight-through booking is a tenant flag we defer.
- Approval matrix (WF-004) is by amount, product, **risk grade** and exception type. F2 only shows amount (₱1M). Assumption: authority = max amount per approver; grade/exception dimensions deferred. Approving above authority is rejected server-side (→ committee, deferred).
- Compliance is **read-only on every screen**: a free authorization test (any mutation by the compliance user → 403).

## 5. Decisioning: build a scorecard, call it what it is

PRD §14 decision: *product engineers own the scoring design and may combine in-house models, partner models, bureau scores and scorecards* as long as §7.3 holds. AIS-004 is literally a **cold-start mode: bureau score + expert scorecard + rules, no historical data**. A trained ML model in a weekend would be weaker *and* less defensible.

Pipeline, in order (7.1): gather data → **knockouts always first, model can't override** → score → bands/triggers → outcome → **immutable decision record** (inputs snapshot, rule version, model version, outcome, reasons). Reproducibility target is 100% (NFR-011): replaying the stored snapshot through the stored versions must give the same outcome. That is a great test.

> **Superseded values (2026-11-30):** the numbers below were guessed from the PRD alone, before the prototype was read. The PRD gives no thresholds. The build uses the reference prototype's values with a recalibrated scorecard, and DTI refers instead of declining: see A-25, A-33 and A-34 in `brief.md` and the 2026-11-30 entry in `decisions.md`. The pipeline and the kinds of rules below still stand.

What the persona numbers imply (assumptions to state):
- Score scale looks like 300–850 (742 = A, 612 = C). Proposed grades: A ≥ 720, B 660–719, C 600–659, D 540–599, E < 540.
- Bands: auto-approve ≥ 680, grey zone 560–679 → refer, < 560 → decline.
- Max auto-approve amount: pick **₱250,000** so each persona is referred by *its named trigger* (Joel: thin file; Liza ₱300k: income mismatch + amount). Isolated triggers make tests unambiguous.
- Triggers to implement (subset of DEC-006): grey-zone score, amount above auto limit, thin file / no bureau hit, declared vs verified income mismatch, **provider unavailable** (NFR-005).
- Knockouts: sanctions hit, age outside limits, DTI cap, existing default.
- Every decline carries borrower-safe reason codes; staff see plain-language reasons; borrowers **never see scores** (journey map, F6).
- Override (officer's ₱120k vs model's recommendation) requires reason code + free text (AIS-011, 7.4).

## 6. Integrations: simulators are a requirement, not a shortcut

IH-007/008/009 make simulators first-class: **deterministic responses per test persona**, configurable delay/timeout/outage/malformed, and every simulated result **labelled "simulated" in the UI, the decision record and the audit log**. That gives us repeatable tests by design and a visible honesty badge.

Seed personas straight from the flows: Maria Santos (clean, 742 A), Joel Reyes (thin file, 612 C), Liza Navarro (income mismatch), Ramon Cruz (sanctions hit). Add one "bureau down" persona to demo NFR-005/IH-003: **an outage degrades to referral, never to rejection.** §9.5 even suggests real screening against OFAC/UN lists; a simulated list is enough for us (note it).

## 7. Booking and money

- BKG-001 checklist: approved, offer accepted, disclosure acknowledged, documents signed, (CMP-005) **AML re-screen before disbursement**. The re-screen is easy to miss and a nice detail.
- BKG-004 idempotent booking: an idempotency key per booking request, passed through to the core sim, plus a DB uniqueness rule *one loan reference per application* (the data model says exactly this). Core timeout mid-booking → `booking_failed` / exception queue (BKG-005), retry with the same key returns the same account.
- Lending stores **only a reference** to the core account plus origination history (data ownership rule, §10). Show schedule by reading from the core sim.
- Money: PHP, integer centavos or DECIMAL. PRD is silent on interest method, fees and rounding (core owns them). Assumption: diminishing-balance monthly amortisation, rate from the pricing grid by grade, half-up to the centavo per instalment, last instalment absorbs the remainder; processing fee deducted from proceeds; disclosure shows EIR computed on net proceeds and total cost of credit. Test: Σ principal parts = principal exactly; Σ instalments = principal + interest.

## 8. Status machine (from WF-001 + WF-012, adapted)

PRD example stages: draft, submitted, checks, decision, review, approval, documentation, booking, disbursed, closed; plus withdrawal, expiry, cancellation. Proposed:

```
draft → submitted → in_checks → auto_approved | referred | auto_declined
referred → recommended (officer) → approved | declined        (approver)
auto_approved | approved → offer_accepted | offer_rejected | offer_expired
offer_accepted → booking_requested (maker) → booked (checker + core OK) | booking_failed
booking_failed → booking_requested (retry, same key)
booked → disbursed
any pre-booking state → withdrawn / cancelled
```

One transition function checks current status, actor's user id and role, and rules; illegal moves return 409 with a stable code; every move appends history with **before and after values** (WF-011), not just from/to status.

## 9. Gaps, contradictions and oddities to log as assumptions

| # | What the PRD says / doesn't say | Proposed call |
| --- | --- | --- |
| A-1 | Borrower apps are outside the staff app and prototype; flows need borrower acceptance and signing | Branch-assisted intake; borrower acceptance recorded by staff (F3 precedent), labelled; no borrower portal unless time remains |
| A-2 | F1 straight-through booking vs mandatory booking maker-checker | Booking always maker-checked |
| A-3 | "Loan operations supervisor" not a role; no persona | Capability flag on loan ops; add a synthetic supervisor |
| A-4 | Approval matrix dimensions beyond amount unspecified | Authority by amount only; above authority → rejected (committee deferred) |
| A-5 | Score scale, grades, band cut-offs, max auto amount not given | Values in §5, stored as config v1 |
| A-6 | Duplicate rule (INT-007) "by customer and product" undefined | Block a new application while one for the same customer + product is open (not declined/withdrawn/expired/booked) |
| A-7 | Interest method, fees, rounding owned by core, not specified | §7 assumptions, implemented in the core sim |
| A-8 | Core sandbox mentioned (§9.5) but availability unknown | Own simulator behind an adapter; swap if the guide provides one |
| A-9 | Offer expiry / save-and-resume windows: 30 days for resume, none given for offers | Offer expires after 30 days (config) |
| A-10 | "Tamper-evident" audit (CMP-010) | Append-only table, no update/delete path; optional hash chain if time |
| A-11 | INT-008/009 missing from the numbering | Ignore; note as removed |
| A-12 | §14 "one theoretical bank" | Read as one bank per deployment; still put `tenant_id` on every row (NFR-007) |
| A-13 | Tenant admin "Views" AI models in the matrix but can approve model changes in §4 | Out of scope (F8); note only |
| A-14 | AI "recommended amount/tenor/pricing" (AIS-001) vs officer's counter-offer | Scorecard recommends terms; any difference needs a reason code |

## 10. Explicit deferrals (with the PRD reason we can cite)

Collateral, appraisal, LTV and home loans (F5) · credit committee (WF-010) · collections and restructuring (F7, CLX) · config editor, test harness, maker-checker on config (F8, DEC-001/004, PC-005) · email/file intake and OCR (F4, INT-010, DOC-002) · real e-signature, document templates · model registry, shadow mode, drift, fairness (AIS-007…010) — note that §7.5 says products **launch with automation off or in shadow mode**, a nice line for "what I'd do next" · notifications · reports beyond a simple view · multi-tenancy and platform console (phase 2 anyway) · SSO/MFA (reuse of backoffice identity; we use simple seeded logins).

## 11. Likely panel questions this PRD invites

1. Why doesn't lending calculate the schedule? (P2, offer = booked numbers)
2. Core timed out during booking: was the account created? How do you know? (idempotency key, reconcile, exception state)
3. Roles can be merged: how do you stop the approver approving their own recommendation? (user-id check in the transaction)
4. Reproduce last Tuesday's decision. (inputs snapshot + rule/config version + model version)
5. Bureau is down: what does the borrower see? (referral, not decline; NFR-005)
6. Your "AI" is a scorecard: why? (AIS-004 cold start, §14 decision, explainability, no history)
7. Two approvers click at once. (row lock / version column, one wins, the other gets 409)
8. The config changed while Joel's case was open. Which rules apply? (PC-006 pin)
9. Where does AML run, and how many times? (onboarding + before disbursement, CMP-005)
10. What would phase 2 multi-tenancy cost you? (tenant_id already on every row, NFR-007)

## 12. Next

1. Read the **mechanics document** and participant guide: confirm scope, stack, and whether a core sandbox exists; update this file where they differ.
2. Move A-1…A-14 into `brief.md`'s assumptions log as they are confirmed.
3. product-analyst seeds `BACKLOG.md` from this file and `mvp-definition.md`; acceptance becomes GIVEN/WHEN/THEN Scenarios in each OpenSpec change.
