# Challenge brief

Source: the "AI'm Ready – Product Engineer Briefing Deck" (12 screenshots taken 2026-11-26, kept outside this repository as organiser material). Everything here is *stated* on a slide unless marked *(inferred)*. The materials released Fri 27 Nov 6:00 PM win over this page where they differ; see "From the materials" below. The current scope is in `mvp-definition.md`.

## The product
- **WhiteBank Lending**: WhiteBank is a Philippine bank modernizing its loan origination and decisioning. I have "just joined the team" as the Product Engineer delivering a working slice of it.
- **The brief**: one weekend, one **personal loan**, from **application to booking**.
- Leadership wants a working slice before committing to the full build. Ship a focused MVP of the lending journey and show the work can be trusted with real lending decisions: **reliable backend behavior, sound technical judgment and responsible AI-assisted development**.

## Required scope ("what the bank needs your MVP to do")
1. **Work end to end**: a complete, usable slice of the lending journey.
2. **Be trustworthy**: rules and permissions that hold **on the backend**, with **records you can trace**.
3. **Prove it works**: **automated tests**, and sensible handling when things go wrong.

The full scope and engineering standards are in the mechanics document (Fri 27 Nov, 6:00 PM).

## Four expected outputs (all through the submission form, with the GitHub repo link)
1. **Working MVP**: deployed to the dev environment, with the GitHub repository.
2. **Product & technical design notes**: scope, key decisions and trade-offs, in **4–6 pages or slides**.
3. **AI-assisted development evidence**: how I used AI, and how I verified its output.
4. **Video walkthrough**: the MVP in action, end to end, in **10 minutes or less**.

Formats, limits and minimum requirements per output are in the mechanics document.

## Evaluation: 100 points
**What they look for**: frame the problem (clear scope, testable acceptance criteria) · build end to end (UX, business rules, APIs, data and persistence) · use AI with verification (move faster, then review what it produces) · defend your decisions (trade-offs, when simpler is better) · protect data, handle failure (backend authorization, retries, bad states) · prove it works (tests, a working deployment, a solid walkthrough).
**"Depth beats breadth. A complete, well-tested application-to-booking slice scores better."**

### Part A · Submitted work · 50 points
| Criterion | Assessment focus | Points |
| --- | --- | --- |
| Working application & user experience | complete slice, usable role flows, validation, clear outcomes and errors | 15 |
| Engineering correctness & tests | backend rules, **maker-checker**, **exact money**, **no duplicates**, repeatable tests | 15 |
| Technical design & trade-offs | coherent design, justified decisions, appropriate simplicity, risks | 7 |
| Product understanding & scope | framing from the PRD, acceptance criteria, assumptions, deferrals | 5 |
| AI-assisted development controls | useful context, verification, corrections, human accountability | 5 |
| Submission quality & consistency | working dev deployment; code, tests and notes agree | 3 |

The team reviews all submissions to pre-qualify who presents. Those who don't move on still get their submitted-work score and feedback.

### Part B · Technical defense · 50 points (Demo Day)
| Criterion | Assessment focus | Points |
| --- | --- | --- |
| Technical explanation & decision defense | how it works, why you chose it, what else you considered | 20 |
| Debugging & engineering judgment | investigates an issue, reasons from evidence, names the risks | 15 |
| Communication & ownership | clear answers, your work vs AI assistance, honest about uncertainty | 15 |

Part A + Part B = final score. The management team reviews every result and makes the final decision; everyone gets concise feedback.

### Demo Day: about 20 minutes, four parts (onsite, **11 December**)
| Part | Time | What |
| --- | --- | --- |
| Demonstration | 5 min | a loan that **needs an approver's review**, from application to booking, plus its **decision record, loan account and case history** |
| Walkthrough | 7 min | trace **one key behavior** through the UI, backend validation, persistence and tests |
| Wrap-up | 2 min | what the MVP can't do yet, what I'm unsure about, what I'd still need to check |
| Panel Q&A | 6 min | AI assistance, debugging, limitations or alternative decisions |

Present from the submitted work. No new feature will be asked for and no new polished material is needed.

## Ground rules
| Topic | What to know |
| --- | --- |
| Schedule | Fri 27 Nov 6 PM → **Tue 1 Dec 12:00 noon**. Own pace; they look at what is built, not the hours. |
| Build environment | Use the tools in the participant guide and **build a web app only**. Code on **GitHub**, run it in the **dev environment**. |
| AI tools | Encouraged; I stay accountable for everything submitted. **Claude is the only permitted AI tool** (use my Claude access) and I **disclose how I used it**. Be ready to **explain my code without it**. |
| Data | The prototype has **synthetic data**; add or revise as needed. |
| Submission | Every output through the **AI'm Ready PE submission form** only, by the deadline. Give the WhiteBank and AI'm Ready teams the right access to every link and double-check they can open it. **After the deadline, leave the work as it is.** |
| Dev environment | Granted with the materials on Fri 27 Nov 6 PM. **Log in, confirm it works, and flag problems right away.** |
| Questions | **Questions on the challenge won't be entertained.** Where the materials are silent, work from my own assumptions and explain them in the design notes and on Demo Day. Email aimready@whitecloak.com **only for access or submission issues**. |

## Three things to remember
1. **Finish the core first.** Get the main loan journey working well before adding extras.
2. **Write down assumptions.** Where the brief doesn't say, make a sensible call and note it in the design notes.
3. Either outcome moves me forward: the PE role, or support to get there.

## What this implies (inferred, check against the materials)
- Roles: at least an applicant-side maker and an **approver** (checker) who must be a different person. Maker-checker must be enforced **on the backend**, not just hidden in the UI. *(Superseded by the mechanics: a loan officer creates the application; applicants are seeded data, not users. Maker-checker covers overrides and bookings.)*
- Entities named on the slides: application, decision record, loan account, case history, booking.
- "Exact money": no floating point for amounts; fixed-point decimals or integer centavos, with explicit rounding rules.
- "No duplicates": idempotent submit, approve and book (double-click, retry, refresh must not create a second application, decision or loan account).
- "Records you can trace": an append-only case history of who did what and when, for every state change.
- "Bad states": an explicit status machine; illegal transitions are rejected by the backend.

## Assumptions log
Questions won't be answered, so every gap becomes an assumption here, then a line in the design notes.
<!-- A-n — what the materials don't say — my call — why — how it would change if wrong -->

Numbering note: `mvp-definition.md` §9 uses A-1…A-4 and `prd-analysis.md` §9 uses A-1…A-14 for different assumptions, so the numbers overlap. New entries here start at A-15 to avoid a third clash until the product owner picks one sequence.

- **A-15 Closing path and who records acceptance** — The materials have no borrower UI and the prototype shows two closing paths (accept-and-sign the offer, or generate documents then sign). — The loan officer records the borrower's offer acceptance and simulated e-signature on their behalf, labelled simulated; only the accept-and-sign path is built (AIM-6). — The PRD allows staff to act for the customer in branch-assisted intake (INT-005), and one path keeps the slice thin. — If wrong: add a borrower stand-in page or move signing to a loan operations documentation step.
- **A-16 Above-authority approval** — The mechanics allow "blocked or escalated"; the committee route is out of scope. — Approving above authority is refused with AUTHORITY_EXCEEDED and the case stays waiting for an approver whose authority covers it; no escalation routing (AIM-5). — Blocking is simpler to prove and test; with two seeded approvers the case can still be approved. — If wrong: add an escalate action that reassigns to a higher-authority approver.
- **A-17 When an override needs a reason** — The prototype adds a ₱50,000 "second approval" tier; the mechanics only say a differing recommendation needs a recorded reason. — Any difference from the automated outcome or recommended terms (decision, amount or tenor) needs a reason code and a note; no extra tier (AIM-4). — On a referred case the approver already checks every recommendation, so a second tier adds nothing in this release. — If wrong: add the threshold tier and a second approver step.
- **A-18 Disbursement is its own step** — The prototype books and disburses in one action; mvp-definition §4 has BOOKED then DISBURSED. — Disbursement runs as a separate idempotent call to the simulated disbursement service after the checker's booking approval, with its own key and record (AIM-8). Who triggers it (automatic or a loan operations action) is open for the product owner. — Separate records make "status, account, schedule and disbursement agree" checkable and keep A-2 (net or gross) out of the booking item. — If wrong: merge AIM-7 and AIM-8.
- **A-19 Who sets simulated outages** — The mechanics require an outage or timeout trigger per simulated service but don't say who sets it. — A seeded, synthetic tenant administrator can set fault modes in the admin console and has no case permissions (AIM-9). — Keeps the trigger visible in the demo and behind the same backend role checks as everything else. — If wrong: a dev-only API or seed setting instead of an admin screen.
- **A-21 No dev environment** — The mechanics expect a deployment to a provided dev environment, and the instructor confirmed none is provided. — The whole stack (PostgreSQL, API, web apps, seed data) runs locally from a clean clone with one Docker Compose command; the video, the judges and Demo Day use that run, and the README says so. — It is the closest equivalent the materials allow, keeps the reference stack, and makes the run repeatable for anyone with Docker. — If wrong (an environment is provided later): deploy the same images there and keep Docker Compose for local runs.
- **A-20 Finding cases** — Work-queue tabs and SLA chips are Should in mvp-definition, but staff still need to reach their cases. — The Must items include a plain case list filtered by the stage each role acts on; tabs, ownership and SLA chips wait for AIM-17. — Smallest thing that makes the role flows usable. — If wrong: pull AIM-17 into the Must list.
- **A-22 Ben Castro's grades** — mvp-definition gives Ben Castro only a ₱250,000 authority, no grades. — He covers grades A–C, like Rina Aquino, so only the amount differs between the two approvers (AIM-1 seed). — The second approver exists to show an amount breach; a grade difference would blur that demo. — If wrong: change his grades with a new migration that updates his `approval_authorities` row (the seed only inserts missing rows, so editing the seed data would change nothing on an existing database).
- **A-23 Loan operations supervisor is a role** — prd-analysis suggests modelling the supervisor as loan operations plus a capability flag, while the backlog lists the supervisor as a role. — The loan operations supervisor is its own role, used for the booking checker (AIM-1, AIM-7). — Role checks stay one guard rule per endpoint, and maker-checker still compares user ids on the server. — If wrong: merge the role into loan operations and add a `can_check_booking` flag.

## From the materials (Fri 27 Nov after 6 PM)
- PRD excerpt: full WhiteBank Lending PRD Draft v0.1 (139 requirements, flows F1–F8). Analysis and draft assumptions A-1…A-14 in `docs/product/prd-analysis.md`. Its demo path through branch intake (F3) is superseded: the mechanics have the loan officer create the application.
- Participant guide: the Workflow Port Kit (A-4 in mvp-definition), which sets the reference stack and the spec-driven workflow; it gives no deploy steps.
- Reference prototype: screens, roles, rules and synthetic data in `docs/product/prototype-analysis.md`.
- Mechanics document: capabilities, engineering standards, deliverables and scoring in `docs/product/mvp-definition.md` §1.
- Dev environment: none is provided (confirmed by the instructor, 27 Nov). The app runs locally with Docker Compose instead (A-21).
