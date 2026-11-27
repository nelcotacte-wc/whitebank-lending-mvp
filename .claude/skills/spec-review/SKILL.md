---
name: spec-review
description: Review an implemented OpenSpec change against its proposal, tasks and spec deltas. Use after /opsx:apply and before code review.
---
# Spec review

Input: a change id under openspec/changes/<id>/.
Cite file:line on every finding. Do not edit code.

1. Every task in tasks.md is checked and really done in the diff.
2. Every Requirement and Scenario in the spec deltas is implemented.
3. Every Scenario has a test that would fail without the change.
4. The diff does nothing the specs do not describe.
5. Docs describing the changed behavior are updated.
6. `pnpm exec openspec validate <id>` passes.

Output: findings marked blocking or non-blocking, or "Clean."
