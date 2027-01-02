---
# Written by /core-skills:install. Every field is documented in the template:
# https://github.com/script-development/claude/tree/main/plugins/core-skills (references/project-context-template.md)
# Left at their defaults: issue_tracker_skill, plan_root, bug_root, worktree_dir
issue_tracker_project_id: 2
integration_branch: development
---

## Worktrees

### Gates

| Touched | Commands                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------- |
| any     | `npm run lint`, `npm run typecheck`, `npm run test`, `npm run format:check`, `npm run build`, `npm run verify:data` |

These mirror `.github/workflows/ci.yml`. Use `npm ci`, never a bare `npm install` (it rewrites the lock). `npm run test:watch` never exits; don't use it as a gate.
