# Architecture: Principles and scope

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 1. Principles and scope

**Answers:** PRD principles P1, P2, P3; PRD §13 release phasing; mechanics "What's in and out", standards 1–9.

**Design:** the three PRD principles become design rules that every section below follows.

| Principle | Design rule | MVP scope |
|---|---|---|
| P1 Configurability | Product limits, pricing by grade, fee, bands, triggers, scorecard points and approval authorities are data, not code. Published versions are immutable; each application pins the versions it was decided with (LND-PC-006). | Versions are seeded data. Editors, draft/review/publish and maker-checker on configuration are Deferred (mechanics: not the entire platform). |
| P2 Clear line with the core | Lending owns the application and the decision. The core owns the loan account, the schedule and any figure that will be booked; lending asks the core for quotes and keeps only the account reference afterwards. | The core is Simulated in its own schema behind a port. The core computes quotes and schedules (ADR-001 R7). |
| P3 Compliance built in | Consent, disclosure, AML screening, an immutable history and decision record, segregation of duties and labelled simulations are part of the flow, not add-ons. | Consent, history, decision record, maker-checker and labels in scope. Disclosure and the AML re-screen before disbursement are designed in, Deferred in the MVP (§6, §14). |

Scope cut by the mechanics (cited by every "MVP scope" line below):

| In scope | Out of scope |
|---|---|
| One personal loan product, staff-assisted capture, automated decision, referral review and approval within authority, offer acceptance, booking into a core, disbursement, failure handling, tests | Borrower-facing app, the rest of the platform (collateral, collections, reporting, configuration editors), a production ML model, production infrastructure, real providers, real money or personal data, regulatory reports, mobile |
