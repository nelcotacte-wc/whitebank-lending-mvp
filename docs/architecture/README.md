# Architecture

The solution architecture of the WhiteBank Lending MVP, designed from the requirements: the PRD says what the product must do, the mechanics say how much of it this release builds. Slices are proposed against this design (AGENTS.md), and the design notes (AIM-21) are cut from it once the code is frozen.

Written 2026-11-28. The delivery view reflects `main` at 5a22ca7 and the two open branches named there. The solutions-architect agent keeps it current; the product owner decides every open point.

## Files

| File | What it holds | Read time |
|---|---|---|
| [solution-architecture.md](solution-architecture.md) | The design: principles, context, containers, components and ports, data, lifecycle, decision pipeline, four sequence flows, security boundaries, deployment, non-functional targets, integration hub. Then the delivery view and the gaps | about 15 minutes |
| [prd-traceability.md](prd-traceability.md) | All 139 PRD requirement IDs: MVP, partial or deferred, the design element that answers each, then the item delivering it and its state | reference |

## Where the design comes from

Higher wins when two disagree. Disagreements are listed as gaps, never resolved silently.

| Rank | Source | Role | Where |
|---|---|---|---|
| 1 | Challenge mechanics | **Scope**: one personal loan, application to booking, staff only, web only, simulated services, no production infrastructure; the engineering standards and deliverables | Organiser material outside the repo; paraphrased in `docs/product/mvp-definition.md` §1 |
| 2 | WhiteBank Lending PRD, Draft v0.1 | **Requirements**: principles P1–P3, roles, flows, 139 requirement IDs, non-functional targets, integrations, data ownership | Confidential, outside the repo; summarised in `docs/product/prd-analysis.md`. Cited by ID and paraphrased only |
| 3 | AGENTS.md non-negotiables, `docs/adr/` | **Binding decisions** the design follows (ADR-001 money, Accepted; ADR-002 sign-in, Proposed). Where a requirement argues against one, it is an open decision | This repo |
| 4 | `docs/product/` (brief.md assumptions, decisions.md, prototype-analysis.md) | **Gaps the materials leave**, filled by recorded assumptions (A-n) | This repo |

Specs (`openspec/specs/`), open changes on their branches, BACKLOG.md and the code are **delivery**, not design sources. They are read to report what is built and to find where delivery differs from the design.

## Three views

| View | Question it answers | Where |
|---|---|---|
| **Design** | What the system is, driven by the PRD and narrowed by the mechanics. Each section opens with "Answers:" (PRD IDs, principles, mechanics capabilities or standards), then the design, then "MVP scope:" | solution-architecture.md §1–§12; the design element column in prd-traceability.md |
| **Delivery** | What is Built on `main`, In progress on a branch, or Planned as an AIM item | solution-architecture.md §13; the delivery column in prd-traceability.md. The only places tickets and branches appear |
| **Gaps** | Where delivery differs from the design, where the materials conflict, and what no document decides, each with a recommended fix | solution-architecture.md §14 and §15 |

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
