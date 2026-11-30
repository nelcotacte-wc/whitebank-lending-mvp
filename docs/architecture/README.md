# Architecture

The solution architecture of the WhiteBank Lending MVP, designed from the requirements: the PRD says what the product must do, the mechanics say how much of it this release builds. Slices are proposed against this design (AGENTS.md), and the design notes (AIM-21) are cut from it once the code is frozen.

Written 2026-11-28. The delivery view reflects `main` at be83236 (updated 2026-11-29, after AIM-27, the outage re-check, merged by PR #23 at b35cc7e), and AIM-32 to AIM-35 built and archived on branch `feat/AIM-32-console-shell-redesign`, awaiting their PR (updated 2026-11-30). The solutions-architect agent keeps it current; the product owner decides every open point.

## Files

Each topic is its own file, so a step reads only what it needs. Section numbers (§1–§15) are the same everywhere.

| File | Sections | What it holds |
|---|---|---|
| [01-principles-and-scope.md](01-principles-and-scope.md) | §1 | P1–P3 as design rules; what the mechanics put in and out of scope. **Read first, always.** |
| [02-context-and-containers.md](02-context-and-containers.md) | §2, §3 | System context (MVP and PRD target); the running containers |
| [03-components-and-integrations.md](03-components-and-integrations.md) | §4, §12 | API modules, ports and simulated adapters; the PRD's integration hub vs our ports |
| [04-data.md](04-data.md) | §5 | Who owns which data (lending vs the simulated core); main entities |
| [05-lifecycle-and-decisioning.md](05-lifecycle-and-decisioning.md) | §6, §7 | The status machine with actors and guards; the decision pipeline |
| [06-sequence-flows.md](06-sequence-flows.md) | §8 | F1, F2, booking with a core timeout and retry, provider outage |
| [07-security.md](07-security.md) | §9 | Trust zones and where each check is enforced |
| [08-deployment-and-nfr.md](08-deployment-and-nfr.md) | §10, §11 | Deployment; the PRD's non-functional targets: met, scaled down or deferred |
| [09-delivery-view.md](09-delivery-view.md) | §13 | What is Built, In progress or Planned, by item |
| [10-gaps-and-decisions.md](10-gaps-and-decisions.md) | §14, §15 | Gaps between delivery and design (G-n), open decisions, recommended ADRs and backlog changes |
| [prd-traceability.md](prd-traceability.md) | — | All 139 PRD requirement IDs: coverage, the section that answers each, the delivering item |

## What to read for which job

| Job | Read |
|---|---|
| Proposing a slice (`/opsx:propose`) | 01, then the sections the change touches (usually 04, 05, 06, 07), 10 for the gaps it should close, and its rows in prd-traceability.md |
| Verifying a proposal | 01, the sections the proposal names, 10 |
| Finding where code lives (explorer) | 03, 04 |
| Reviewing code | 01, 07, and the sections the change names |
| Writing the design notes (AIM-21) | everything; 02, 05, 07 and 10 map to the required diagrams, boundaries and decisions |

## How each section reads

- **Answers:** the PRD requirement IDs and principles (P1 configurability, P2 a clear line with the core, P3 compliance built in) and the mechanics capabilities (cap. 1–6) or engineering standards (std. 1–9) it addresses. Numbering follows `docs/product/mvp-definition.md` §1.
- **Design:** what the system is and does.
- **MVP scope:** how the mechanics narrow it.

## Where the design comes from

Higher wins when two disagree. Disagreements are listed as gaps, never resolved silently.

| Rank | Source | Role | Where |
|---|---|---|---|
| 1 | Challenge mechanics | **Scope**: one personal loan, application to booking, staff only, web only, simulated services, no production infrastructure; the engineering standards and deliverables | Organiser material outside the repo; paraphrased in `docs/product/mvp-definition.md` §1 |
| 2 | WhiteBank Lending PRD, Draft v0.1 | **Requirements**: principles P1–P3, roles, flows, 139 requirement IDs, non-functional targets, integrations, data ownership | Confidential, outside the repo; summarised in `docs/product/prd-analysis.md`. Cited by ID and paraphrased only |
| 3 | AGENTS.md non-negotiables, `docs/adr/` | **Binding decisions** the design follows (ADR-001 money, Accepted, amended 2026-11-28; ADR-002 sign-in, Accepted 2026-11-28; ADR-003 booking and disbursement, Accepted 2026-11-28, amended the same day; ADR-004 offer figures come from the core, Accepted 2026-11-28; ADR-005 API versioning, Accepted, amended 2026-11-28; ADR-006 simulated service modes at runtime, Accepted 2026-11-28, amended 2026-11-29). Where a requirement argues against one, it is an open decision | This repo |
| 4 | `docs/product/` (brief.md assumptions, decisions.md, prototype-analysis.md) | **Gaps the materials leave**, filled by recorded assumptions (A-n) | This repo |

Specs (`openspec/specs/`), open changes on their branches, BACKLOG.md and the code are **delivery**, not design sources. They are read to report what is built and to find where delivery differs from the design.

## Three views

| View | Question it answers | Where |
|---|---|---|
| **Design** | What the system is, driven by the PRD and narrowed by the mechanics. Each section opens with "Answers:" (PRD IDs, principles, mechanics capabilities or standards), then the design, then "MVP scope:" | Files 01–08 (§1–§12); the design element column in prd-traceability.md |
| **Delivery** | What is Built on `main`, In progress on a branch, or Planned as an AIM item | 09-delivery-view.md (§13); the delivery column in prd-traceability.md. The only places tickets and branches appear |
| **Gaps** | Where delivery differs from the design, where the materials conflict, and what no document decides, each with a recommended fix | 10-gaps-and-decisions.md (§14, §15) |

Diagrams show the designed system without ticket, slice or build-state labels. They do mark what is part of the design's scope:
- **Simulated**: a stand-in for an external system, behind its own port, labelled (blue dashed).
- **MVP-only**: a simplification forced by the mechanics' scope (amber).
- **Deferred**: designed or required, not in this release, with the reason (white dotted).

## Summary

The PRD puts lending between the bank's channels and its core, with three principles: configuration over code (P1), a clear line where the core owns the account and every booked figure (P2), and compliance built in (P3). The mechanics cut that to one personal loan taken from staff-assisted capture to booking and disbursement, with every external system simulated. The design is a modular API that owns every rule, two thin staff consoles and one database. A pure, versioned decision engine runs knockouts, a cold-start scorecard on simulated bureau data, then bands and referral triggers, and stores a decision record that a replay reproduces. A single status machine moves each case through referral, recommendation, approval within authority, offer acceptance, a maker-checker booking and a payout made under that same check, with every move guarded on the server, versioned against concurrent changes and recorded in an append-only history. The simulated core quotes the offer and books the account with the same schedule calculation, so the numbers the borrower accepts are the numbers booked, and its key ledger makes a booking safe to retry after a timeout. Against the PRD target, the MVP keeps the seams (ports per provider, the core boundary, tenant ids on every row) and defers the borrower channel, configuration editors, documents, collateral, collections, reporting, real providers and production infrastructure.

## Keeping it current

- Change the design when the PRD reading or a binding decision changes. Change the delivery view when a branch merges or an item starts.
- Add a gap when delivery and design differ; close it when the spec, ticket or a recorded decision settles it.
- Re-run the traceability counts when coverage changes; the summary must equal the rows.
