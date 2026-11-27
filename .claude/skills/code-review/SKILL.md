---
name: code-review
description: Review the branch diff for conventions, code quality, architecture, security, leaked secrets (gitleaks) and project rules. Use after spec review and manual testing are clean.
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
- Code quality (code-standards reference §14): intention-revealing names in the domain's words, small single-purpose functions, nesting ≤ 2, no magic values, no duplicated logic, no dead or commented-out code, no `console.log`, no unexplained `any` or `!`, comments only where they explain why, the same pattern for the same problem
- Secrets (gitleaks, read-only): both scans report "no leaks found"; any finding is blocking until it is shown to be a false positive
  - branch commits: `gitleaks git --log-opts="main..HEAD" --redact --no-banner`
  - files not yet committed (tracked and new, ignoring git-ignored build output):
    `rm -rf /tmp/wlm-gitleaks && mkdir -p /tmp/wlm-gitleaks && git ls-files -co --exclude-standard | rsync -a --files-from=- . /tmp/wlm-gitleaks && gitleaks dir /tmp/wlm-gitleaks --redact --no-banner`

Output: findings ranked most severe first, each with file:line,
the rule, and a suggested fix. Or "Clean."
