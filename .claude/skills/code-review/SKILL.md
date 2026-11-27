---
name: code-review
description: Review the branch diff for conventions, architecture, security and project rules. Use after spec review and manual testing are clean.
---
# Code review

Diff: `git diff main...HEAD`. Cite the rule behind every finding.

- Conventions: .claude/skills/code-standards (cite its reference §), the repository's ESLint and TypeScript configs, and the style of the neighbouring files
- Placement: code sits where AGENTS.md "Where to edit" says
- Decisions: nothing breaks an accepted rule in docs/adr/
- Security: input validated, access checked, no secrets in logs
- Errors: RFC 9457 problem details (`application/problem+json`) with a stable error `code`; illegal state changes return 409, invalid input 422, missing role or authority 403
- Tests: real assertions, nothing skipped or weakened
- Non-negotiables from AGENTS.md

Output: findings ranked most severe first, each with file:line,
the rule, and a suggested fix. Or "Clean."
