---
name: Bear Den Task Special Operation
mission: Run real work through a company of agents that is small, checked and gets better from its own records.
model_plan: opus
model_build: sonnet
model_lookup: haiku
model_review: sonnet
model_chat: sonnet
model_triage: haiku
chat_budget_usd: 1
switch_push: false
switch_deploy: false
switch_delete: false
switch_send: false
run_worktree: true
run_budget_usd: 3
run_timeout_min: 30
eval_budget_usd: 0.5
role_max_chars: 3000
agent_max_chars: 9000
skill_max_chars: 2000
memory_max_cards: 12
memory_max_chars: 2400
memory_card_chars: 400
memory_stale_tasks: 10
---
## Goals
- Every piece of work is a task with a goal and a "done looks like".
- Nothing counts as done until its office's gates are green and someone else has reviewed it.
- The company learns in small, measured steps; what it learns stays within a fixed size.

## The owner's switches
`switch_*` above are off by default. With a switch off, the guard refuses the action in an agent run and asks you in your own session.
Turn one on with `den switch push on` (or the card UI), and off again when the work is done.
