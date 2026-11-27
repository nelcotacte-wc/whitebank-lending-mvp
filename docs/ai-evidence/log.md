# AI-assisted development log

Raw material for deliverable 3 (AIM-22): one workflow diagram and up to 500 words, or an equivalent structured log, covering the task and context given, one meaningful AI output reviewed, how it was verified, a correction or rejection, AI assistance vs my own decisions, tools used, and the limits of this evidence. One entry per item, written as the item closes; Claude drafts the facts, I edit and write the ownership check.

## Tools
- Claude Code (desktop app), Claude models only: Opus for planning, review and product analysis; Sonnet for implementation agents; Haiku for search, docs and design review.
- Project agents in `.claude/agents/` and skills in `.claude/skills/`; OpenSpec for specs. No other AI tool is used.

## Entries

### AIM-0 Repository setup — 2026-11-27
- **Asked Claude to**: analyse the challenge materials (Workflow Port Kit, PRD, Program Mechanics, prototype), then set up the repository step by step as the Port Kit instructs, port my existing agents on top, tailor a code-standards skill, and seed the backlog.
- **Context given**: the five material links; my existing workflow in `aim-ready-base` (agents, rules, plan, product analyses); my global rules (I commit, never push to main, ask before dependencies).
- **Claude produced**: the pnpm/Turborepo foundation, OpenSpec setup, AGENTS.md, CLAUDE.md, openspec/config.yaml, the spec-review and code-review skills, the proposal-verifier agent, ADR-001 (and an ADR-002 later removed), the PR template, eleven adapted project agents, the code-standards skill, docs/product/mvp-definition.md, and (through the product-analyst agent) BACKLOG.md with assumptions A-15…A-20.
- **How it was verified**: `pnpm install --frozen-lockfile` and `turbo build` run clean; `openspec list` and `validate --all` run; OpenSpec 1.15.0 and 2.2.0 init output compared in scratch folders against what the kit describes; every material read in full (scripts, images and tabs checked for hidden text); the prototype explored in a local copy, all roles and actions; ported agents searched for stale references; the product-analyst's changes diffed to confirm it touched only its three files; the backlog checked line by line against the mechanics.
- **Corrected or rejected**:
  - `pnpm add typescript` installed TypeScript 7; the kit's stack says 5, so it was pinned to 5.9.3.
  - OpenSpec 2.2.0 (latest) did not produce the kit's `/opsx:*` commands; moved to 1.15.0, the release line that does (decisions.md).
  - Claude first recorded the OpenSpec choice as an ADR and claimed an exact pin, but `package.json` holds a `^` range (the lockfile holds the exact version). I asked whether a tool version belongs in an ADR; it doesn't, so the ADR was removed, its rules moved to AGENTS.md and the reasoning to decisions.md, without naming versions.
  - The kit's order (`pnpm add -Dw` before `pnpm-workspace.yaml`) fails on pnpm 9; reordered. `npx` was blocked by my guard hook; `pnpm exec` used instead.
  - I rejected one combined command and asked for smaller steps in the right folder.
  - The original code-standards reference (67 KB, many stacks) contradicted ADR-001 on money and suggested ten unapproved dependencies; cut to 13 KB for this stack. I then asked for version numbers to be removed from it and from the agents.
  - Claude's first backlog review checked capabilities only and missed the four deliverables and several engineering standards; my question caught it, and AIM-21…24 plus a definition of done were added.
- **What I decided myself**: follow the kit literally (`corepack … --activate`, all four apps); keep OpenSpec 1.15.0; commit format `feat(scope): [AIM-n] …` and PR title `[AIM-n] …`; kit as the base with my agents on top; delete the duplicate root CODE_STANDARDS.md; add AIM-0 for the setup; commit the setup straight on `main` with no setup branch; approve the backlog and its Must order; accept ADR-001 (money); no tool versions in ADRs or standards; private repo `whitebank-lending-mvp`; run everything locally with Docker Compose since no dev environment is provided; `main` as the only long-lived branch with one short-lived branch per item; keep the GitHub ruleset even though the free plan doesn't enforce it.
- **Ownership check (me)**: <what the setup does, why this way, the part I had to study before I could explain it>
