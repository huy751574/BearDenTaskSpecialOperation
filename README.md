# Bear Den Task Special Operation

A local framework to build and run a **company of agents** from files. You describe the company (offices, roles, relations) as small cards; the framework turns them into Claude Code agents, gives them tasks, runs them inside a harness, records everything, shows it all as **cards in your browser**, and lets the company improve itself in small, measured, reversible steps.

No server to host, no database, no `npm install`: Node.js 20+, git and [Claude Code](https://claude.com/claude-code).

```powershell
.\install.ps1          # checks the machine, builds the agents      (macOS / Linux: ./install.sh)
.\den init --name "Your Company" --mission "What it is for"
.\den ui               # http://127.0.0.1:4173 - the cards
```

## What it does

| Part | What you get |
|---|---|
| **Company model** | `corp/company.md` → `corp/offices/<office>/office.md` → `roles/<role>.md`. A role card holds the mission, the kind of work, the tools, and its **relations**: reports to, hands off to, reviews, serves, escalates to. |
| **Agents, skills, tools** | `den build` generates one Claude Code agent a role (`.claude/agents/`) with the right model and tools. `den add office / role / skill / tool` creates new parts from `templates/`. A skill is a few lines pointing at a script in `tools/`. |
| **Giving and taking work** | A task is a file with a brief: goal, done looks like, files, limits. Life cycle `inbox → assigned → doing → review → done`, plus `blocked` and `escalated` (to you). Handoffs carry what was done, what is left and the evidence. The reviewer is never the assignee. |
| **Tracking** | An append-only ledger of every event, a log of your decisions, and scorecards a role and an office: done, returned, blocked, runs, cost. |
| **Harness** | `den run <task>` puts the assignee to work in a bounded Claude Code run: its own model, its own tools, a budget, a time limit, a git worktree for roles that write, a saved transcript. Then the office's **gates** run. "Done" is the gates' word, not the agent's. |
| **Guard** | A hook refuses secrets, and refuses pushing, deploying, deleting and sending data out unless you turned that switch on. In an agent run it also protects the framework's own rules, the ledger and the evals. |
| **Self-improvement** | After-action lessons become memory cards; changes to a role, a skill or a template are proposals that are reviewed, measured and undoable. See below. |
| **Card UI** | Company, offices, agents, a task board, a relations map, proposals and memory shelves, a timeline. Every button runs the same action as the command line. |

The sample company has seven offices: Owner Desk, PMO, Engineering, QA & Review, Research, Operations, Learning Office (13 roles). Change them card by card, or add your own.

## A day in the company

```powershell
.\den task new --title "Add a --json flag" --assignee builder --goal "The report prints JSON with --json" --done "A test covers it; gates green"
.\den run T-0001            # the builder works it; the gates run; it goes to review when green
.\den task approve T-0001 --by eng-lead      # or: task return T-0001 --by eng-lead --reason "no test"
.\den status                # what is open, what waits for you
.\den score                 # scorecards
```

Model by kind of work (set in `corp/company.md`): plan → opus, build → sonnet, lookup → haiku, review → sonnet.

## Growing the company

```powershell
.\den add office design --name "Design" --mission "Screens people understand" --kpis "mockups shipped"
.\den add role design illustrator --title "Illustrator" --kind build --hands_off_to design-lead
.\den add skill make-mockup --description "Use to turn a brief into a mockup file"
.\den check; .\den build
```

Then edit the new cards. `den check` keeps the company consistent: unique role ids, relations that point at real roles, read-only reviewers, sizes within budget.

## Self-improvement that does not bloat

The company learns from its own records, on purpose slowly.

- **Who may improve whom.** Any role may propose a change to its own card, or to another role's card, a skill, a template or a memory card (`den improve propose --by <role>`). So a role can improve itself, and a coach, a lead or a reviewer can improve it from outside.
- **Nobody approves their own change.** A proposal needs a decision from someone who did not write it.
- **Measured.** Name an eval suite and `den improve test` replays the role on fixed cases before and after, judged by plain rules. A change that scores lower is not applied.
- **Bounded.** Every file has a size budget (a role card 3,000 characters, a skill 2,000, a memory card 400). `apply` refuses a change that passes it: to add, take something out in the same proposal.
- **Memory has a shelf limit.** At most 12 cards a role, one fact a card. A full shelf takes a new card only after a merge or a retire. Cards count their uses; `den memory stale` and `den improve suggest` point at the unused and the near-duplicates.
- **Guarded.** What gives power or moves the measure - tools, write access, the model, gates, the company card, the evals - is decided by you, whoever proposed it.
- **Undoable.** A proposal keeps the old text: `den improve revert` puts it back. `den improve suggest` flags a change that was followed by more returns than approvals.
- **Nothing is deleted.** Retired cards and agents move to `.den/archive/`.

`den improve suggest` reads the ledger and the files (no model involved) and lists what is worth a look: roles whose work keeps coming back, failing gates, full or stale memory, oversized prompts, stuck tasks, offices that write without a gate.

## Layout

```
den.mjs  den.cmd          the command
lib/                      the framework (cards, tasks, memory, build, harness, improve, server)
tools/guard.mjs           the hook; your own tools go here too
templates/                office, role, task, handoff, skill, tool, proposal, eval case, house rules
corp/                     your company: company.md, offices/<office>/{office.md, roles/*.md}
tasks/ ledger/ memory/ proposals/ evals/      the company's records
ui/                       the card UI
.claude/agents            generated agents      .claude/skills   den-task, den-grow, den-improve + yours
tests/                    node --test
```

## Good to know

- `den run` and `den improve test` call Claude Code and cost money; budgets are in `corp/company.md`. Claude Code must be signed in (`claude`, then `/login`).
- The card UI listens on 127.0.0.1 only and treats whoever opens it as the owner.
- The guard is a strong default, not a sandbox: a determined shell command can get around a pattern. Keep the switches off unless you are there.
- Cards use a flat front matter (`key: value`, lists as `[a, b]`); values do not nest.
