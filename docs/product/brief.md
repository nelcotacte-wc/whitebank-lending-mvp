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
- **A-19 Who sets simulated outages** — The mechanics require an outage or timeout trigger per simulated service but don't say who sets it. — A seeded, synthetic tenant administrator can set fault modes in the admin console and has no case permissions (AIM-9). — Keeps the trigger visible in the demo and behind the same backend role checks as everything else. — If wrong: a dev-only API or seed setting instead of an admin screen. — Implemented by ADR-006 (2026-11-28): tenant administrator only, with no second approver (R1).
- **A-21 No dev environment** — The mechanics expect a deployment to a provided dev environment, and the instructor confirmed none is provided. — The whole stack (PostgreSQL, API, web apps, seed data) runs locally from a clean clone with one Docker Compose command; the video, the judges and Demo Day use that run, and the README says so. — It is the closest equivalent the materials allow, keeps the reference stack, and makes the run repeatable for anyone with Docker. — If wrong (an environment is provided later): deploy the same images there and keep Docker Compose for local runs.
- **A-20 Finding cases** — Work-queue tabs and SLA chips are Should in mvp-definition, but staff still need to reach their cases. — The Must items include a plain case list filtered by the stage each role acts on; tabs, ownership and SLA chips wait for AIM-17. — Smallest thing that makes the role flows usable. — If wrong: pull AIM-17 into the Must list.
- **A-22 Ben Castro's grades** — mvp-definition gives Ben Castro only a ₱250,000 authority, no grades. — He covers grades A–C, like Rina Aquino, so only the amount differs between the two approvers (AIM-1 seed). — The second approver exists to show an amount breach; a grade difference would blur that demo. — If wrong: change his grades with a new migration that updates his `approval_authorities` row (the seed only inserts missing rows, so editing the seed data would change nothing on an existing database).
- **A-23 Loan operations supervisor is a role** — prd-analysis suggests modelling the supervisor as loan operations plus a capability flag, while the backlog lists the supervisor as a role. — The loan operations supervisor is its own role, used for the booking checker (AIM-1, AIM-7). — Role checks stay one guard rule per endpoint, and maker-checker still compares user ids on the server. — If wrong: merge the role into loan operations and add a `can_check_booking` flag.
- **A-24 Where verified income comes from** — The materials don't say how verified income gets into the system. OCR is out of scope (F4), and the prototype's OCR fallback is manual entry. — The loan officer enters verified monthly income from the payslip they checked. No OCR. — Typing the figure from a checked payslip is what the prototype's fallback does, and it keeps the slice thin. — If wrong: add document upload with OCR, or have a second person verify the entered income.
- **A-25 Scorecard v1 points** — The materials give the persona scores (742 and 612) but not the scorecard behind them. — Scorecard v1's points are ours. They keep the prototype's characteristics, with the base and per-year points tuned so Maria scores 742 (A) and Joel 612 (C). — A seeded, versioned scorecard gives repeatable scores that match mvp-definition §3, without a model registry (out of scope). — If wrong: add a new immutable scorecard version with the bank's points. Decisions keep the version they were made with, so they can still be replayed.
- **A-26 Unavailable KYC/AML or bureau** — The materials don't say what happens when a simulated bureau or KYC/AML service is down. — An unavailable service never approves and never invents a score. The case declines only on knockouts the available data can evaluate. Otherwise it is referred with a "service unavailable" reason. — A wrong approval or a made-up score is the worst outcome. A referral leaves the decision to a person. — If wrong: refuse the submit with a retry message instead of referring the case.
- **A-27 Recommended amount** — The prototype gives the formula but says only "rounded to ₱10,000", with no direction. — The recommended amount is the lower of the requested amount and 4 × verified income, rounded down to ₱10,000 (prototype-analysis §4.4). The step is stored in scorecard v1. Below the product minimum, nothing is recommended. — Rounding down means a recommendation never exceeds what the income supports. — If wrong: round to the nearest ₱10,000 or change the multiple, as a new scorecard version.
- **A-28 What each role sees** — The materials don't say which cases each role may see. — Views follow status. The loan officer sees all cases. Approvers see recommended and decided cases. Loan operations and the supervisor see cases from offer acceptance onwards. The API applies the filter. — Each role sees the stage it acts on, and nothing earlier or later. — If wrong: add ownership or assignment filters, which AIM-17 brings.
- **A-29 Capture, submit and decide in one action** — The materials ask for an idempotent submit but don't say whether capture and submit are separate steps. — Capture, submit and decide are one action with an `Idempotency-Key`. Drafts arrive with AIM-16. — Fewer states to prove in this slice. A retry with the same key returns the same case. — If wrong: split capture from submit and add a draft state now, which pulls AIM-16 into this slice.
- **A-30 Fault modes at start-up** — The materials require an outage or timeout trigger for each simulated service but don't say how it is set. — Fault modes are set from configuration at API start-up and held in memory. The runtime control is AIM-9. — Simple to set in the demo and in tests, with no admin screen to build yet. — If wrong: bring the admin-console control (AIM-9, A-19) into this slice. A restart resets the modes today. — Resolved by ADR-006 (2026-11-28): the tenant administrator switches modes at runtime (AIM-9); the env vars are the start-up default, and a restart resets each mode and records the reset (R2, R4).
- **A-31 What "open" means for the duplicate rule** — The materials don't define when an application is open for the one-open-application rule. — An application is open unless it is AUTO_DECLINED, DECLINED, BOOKED or DISBURSED (prd-analysis A-6). WITHDRAWN joins the closed list in AIM-15. — A second application for the same applicant and product is refused while one is open. A closed one doesn't block. — If wrong: change the closed list with a new migration that replaces the partial unique index.
- **A-32 Source of monthly obligations** — The materials don't say where monthly obligations come from. — They come from the simulated bureau report, not from the applicant. — One source for debts, already labelled simulated, so the decision record shows where each figure came from. — If wrong: take obligations from the loan officer's entry, verified the same way as income.
- **A-33 Where the decision thresholds come from** — The PRD defines the decision pipeline and the kinds of rules (knockouts first, then a score, bands and referral triggers; PRD 7.1, DEC-006, AIS-004) and the persona scores (Maria Santos 742, grade A; Joel Reyes 612, grade C), but gives no values: no ages, ratios, bands, grade cut-offs, auto-approval limit or scorecard points. — Rule set v1 and scorecard v1 take their values from the reference prototype's decision engine (`prototype-analysis.md` §4): knockouts for age 21–65, a sanctions match and an existing default; triggers for DTI above 40%, declared and verified income more than 15% apart, a thin file, an amount above the ₱300,000 auto-approval limit and a score of 600–699; bands approve ≥ 700, refer 600–699, decline < 600; grades A ≥ 740, B ≥ 700, C ≥ 600, D ≥ 560. The scorecard points are covered by A-25: the prototype's, with the base and points per year retuned so the personas score 742 and 612. — The prototype is the only source in the materials with concrete values, they fit the PRD's pipeline, and with them each persona reaches its PRD outcome through exactly its named trigger. The guesses in `prd-analysis.md` §5 (approve ≥ 680, a ₱250,000 auto limit) were written before the prototype was read and are not used. — If wrong: publish rule set v2 and scorecard v2 with the bank's values. Both are versioned data, so no code changes, and decisions already made keep and replay the versions they used.
- **A-34 High debt-to-income refers instead of declining** — The PRD gives debt-to-income caps as an example of a knockout (7.1); the prototype treats DTI above 40% as a referral trigger. — DTI above 40% refers the case (`REF_DTI`); it is not a knockout. The knockouts are age, sanctions and an existing default. — A high DTI is an affordability doubt a person can weigh, for example against a lower counter-offer, while the knockouts are hard eligibility rules. It also keeps Nico Villareal (DTI 43%) as the referred-by-DTI persona. — If wrong: add a DTI knockout with its own cap to a new rule set version; the rule set already supports knockouts as data.

## From the materials (Fri 27 Nov after 6 PM)
- PRD excerpt: full WhiteBank Lending PRD Draft v0.1 (139 requirements, flows F1–F8). Analysis and draft assumptions A-1…A-14 in `docs/product/prd-analysis.md`. Its demo path through branch intake (F3) is superseded: the mechanics have the loan officer create the application.
- Participant guide: the Workflow Port Kit (A-4 in mvp-definition), which sets the reference stack and the spec-driven workflow; it gives no deploy steps.
- Reference prototype: screens, roles, rules and synthetic data in `docs/product/prototype-analysis.md`.
- Mechanics document: capabilities, engineering standards, deliverables and scoring in `docs/product/mvp-definition.md` §1.
- Dev environment: none is provided (confirmed by the instructor, 27 Nov). The app runs locally with Docker Compose instead (A-21).
