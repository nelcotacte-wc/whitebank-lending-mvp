---
name: code-standards
description: Code standards for the WhiteBank Lending MVP stack (TypeScript, NestJS + TypeORM, Next.js App Router + React): naming, functions, enums and statuses, types and money, errors and logging, architecture in this monorepo, API, persistence, testing and security. Use before writing or changing code, and when reviewing a diff.
---
# Code standards

Core rules below; detail per section in [reference.md](reference.md). Read only the sections the work needs.

## Precedence
1. `openspec/specs/**`, the change's tasks.md, and the Non-negotiables in AGENTS.md
2. Accepted decisions in `docs/adr/` (money: ADR-001)
3. The repository's ESLint and TypeScript configs, and the style of the neighbouring files
4. These standards

Already decided by the repo: errors are RFC 9457 problem details with a stable `code` (422 invalid input, 409 illegal state change, 403 missing role or authority); money follows ADR-001; code goes where AGENTS.md "Where to edit" says; agents never stage or commit.

## Core rules
1. Meet every Scenario in the spec first. Correct beats clever; complete beats gold-plated.
2. Names say what a thing is or does, in the domain's words (reference §1). Functions are verbs, booleans questions, collections plural.
3. A function does one thing; ≤ 3 parameters (else an object); no flag arguments; guard clauses; nesting ≤ 2; no nested ternaries.
4. No magic values. Closed sets are `as const` objects with a derived union, persisted as strings; exhaustive `switch` with `never`. Status transitions live in one table.
5. Strict TypeScript: no `any`, `@ts-ignore` or unexplained `!`. Discriminated unions and value objects make illegal states unrepresentable.
6. Validate at the boundary (DTO, Server Action, adapter response); trust data inside.
7. Never swallow an error. Throw specific domain errors with `cause`; map them to HTTP in one filter.
8. Pure rule code imports no NestJS, TypeORM, HTTP or Next.js. Ports in packages/contracts; adapters implement them.
9. Controllers, route handlers and Server Actions stay thin: validate, call one service, map the result.
10. Prefer `readonly`, immutable data and pure functions; inject the clock and id generator.
11. Build only what the spec asks; abstract on the third repetition.
12. Comments explain why. No commented-out code; no TODO without an AIM key.
13. Lint and type-check pass with zero warnings; tests cover happy path, invalid input, unauthorized access and edge cases.
14. Logs are structured with a correlation id and never contain secrets, tokens or personal data.
15. No `console.log`, `debugger`, dead code, unused imports or stray scaffolding. No new dependency without asking.

## What to read in reference.md
| Work | Sections |
|---|---|
| Any new code | §1 Naming, §2 Functions |
| Statuses, roles, reason codes | §3 |
| Types, DTOs, money, dates | §4 |
| Errors and logging | §5 |
| Where code goes inside a feature | §6 |
| API endpoints | §7, §9 |
| Database, migrations, transactions | §8 |
| NestJS (apps/api, packages/base, packages/core) | §9 |
| Next.js (apps/backoffice, apps/admin, apps/web, packages/ui) | §10 |
| Tests | §11 |
| Security-sensitive changes | §12 |
| Dependencies and tooling | §13 |
| Reviewing a diff | §14 |

## When reviewing
Cite the section for each finding (for example "reference §3: status persisted as an ordinal"), give file:line, and suggest a fix.
