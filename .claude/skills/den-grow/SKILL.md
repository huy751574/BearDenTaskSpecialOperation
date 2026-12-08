---
name: den-grow
description: Add an office, a role, a skill or a tool to the company from templates. Use when the company needs a new department, a new kind of agent, or a repeated job turned into a script.
---
Cards are the source; agents are built from them.

```
node den.mjs add office <id> --name ".." --mission ".." --kpis "a,b"     # makes the office and its lead
node den.mjs add role <office> <id> --title ".." --kind plan|build|lookup|review \
     [--hands_off_to a,b] [--reviews a,b] [--reports_to a]
node den.mjs add skill <id> --description "when to use it"                # .claude/skills/<id>/SKILL.md + tools/<id>.mjs
node den.mjs add tool <id>                                                # tools/<id>.mjs from the template
node den.mjs check && node den.mjs build                                  # consistency, then the agents
```

- Then edit the new card: Mission, How you work, Before you submit. Keep it short; `check` enforces the size.
- kind sets the model (plan → opus, build → sonnet, lookup → haiku, review → sonnet; change in `corp/company.md`).
- A review role is read-only. An office that writes should have a gate (`## Gates` in its `office.md`).
- A skill is a few lines that point at a tool. Put the work in the script, not in the prose.
