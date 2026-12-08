---
name: den-task
description: Create, assign, work, hand off and close tasks of the company with the den command. Use when asked to give work to a role, to see what is open, or to move a task along.
---
Tasks are files under `tasks/`; change them only with the command.

```
node den.mjs task new --title ".." --assignee <role> --goal ".." --done ".."   # brief = goal + "done looks like"
node den.mjs task list                      # what is open, who holds it
node den.mjs task start|submit|approve|return|block|unblock|escalate|resolve <id> [--reason ".."]
node den.mjs task handoff <id> <role> --did ".." --left ".." --evidence ".."
node den.mjs gate <id>                      # the office's checks; submit needs them green
node den.mjs run <id> [--dry]               # the assignee works the task in a bounded Claude Code run (spends money)
node den.mjs task aar <id> --lesson ".." [--keep]   # after-action; --keep makes one memory card
```

- A task without a clear "done looks like" is not ready: write it or block the task with the question.
- The reviewer is never the assignee. `return` needs the one reason that matters.
- `den status` shows what waits for the owner.
