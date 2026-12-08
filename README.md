# Bear Den Task Special Operation

A local framework to build and run a **company of agents** from files. You describe the company (offices, roles, relations) as small cards; the framework turns them into Claude Code agents, gives them tasks, runs them inside a harness, records everything, shows it all as **cards in your browser**, and lets the company improve itself in small, measured, reversible steps.

No server to host, no database, no `npm install`: Node.js 20+, git and [Claude Code](https://claude.com/claude-code).

![Overview: the company, how it works, what to do next, the owner's switches](docs/img/overview.jpg)

## Start in three steps

```powershell
.\install.ps1          # checks the machine, builds the agents      (macOS / Linux: ./install.sh)
.\den init --name "Your Company" --mission "What it is for"
.\den ui               # opens http://127.0.0.1:4173
```

Claude Code must be signed in once (`claude`, then `/login`). After that you can do everything from the page; the command line does the same things for scripts.

## Using it: the page

The **Overview** tab tells you what waits for you ("What to do next") and holds the owner's switches. The usual round:

1. **Give work.** Press **+ New task**: a title, who does it, the goal, and what "done" looks like.
2. **Let the agent work.** Open the task and press **Run agent**. Claude Code works it as that role, with that role's model and tools, inside a budget. Then the office's checks ("gates") run.
3. **Review.** The task lands in *review*. Open it: **Approve**, or **Send back** with the reason. The reviewer is never the one who did the work.

![A task: who asked, who does it, who reviews it, the brief, and the next moves in plain words](docs/img/task.jpg)

### Or just say it: the chat

Press **Chat** and write what you want in your own words, in any language. The front desk is Claude Code running on your machine: it reads the company and changes it with the same commands the buttons use, behind the same guard. It asks before anything that spends more money (running an agent), and after every answer the framework checks that the company is still consistent.

![The chat drawer: questions answered by the quick model for a cent, a change done by the picked model, the model box next to Send](docs/img/chat.jpg)

Things to try:

- "What is waiting for me?"
- "Add a Marketing office with a copywriter, and give the copywriter a task to write the launch post."
- "The builder keeps forgetting tests. Propose a change to its card."
- "Make the reviewer stricter about missing evidence." (a wording change to a role card)

**What a message costs.** A small model (`model_triage`, haiku) reads every message first, with a short snapshot of the company and no tools. A simple question ("what is open?", "who reviews the builder?") it answers by itself: about $0.01 in our trials, marked *quick answer*. Anything else - a change, a run, something that needs a file, or a doubt - goes to Claude Code with den commands on the model you pick in the box next to **Send** (the default is `model_chat` in `corp/company.md`): about $0.15 to $0.25 a message on sonnet in our trials. Every answer shows the model and the cost. With a Claude subscription these figures are what the usage is worth at API prices, not a separate bill. **New chat** starts a fresh conversation; the old one is archived.

### Who relates to whom

The **Relations** tab draws every office as a box with its roles inside, and the relations as arrows **between offices**: reports to, hands off to, reviews, serves, escalates to. A thicker arrow stands for several roles. Click a kind to draw or hide it, click a role to see only its own relations listed one by one; the table under the picture shows every single relation, role by role.

![Relations: offices as boxes, arrows between offices, one colour a kind](docs/img/relations.jpg)

## Using it: the command line

The same round, as it ran on a sample company (a real run, 5 turns, $0.15):

```powershell
.\den task new --title "Say which file holds the company mission" --assignee scout --goal "Name the file that holds the company mission" --done "One line with the path"
# -> T-0004, status assigned
.\den run T-0004               # the scout (a lookup role: haiku, read-only tools) works it
# -> { ok: true, gate: "pass", status: "review", cost: 0.148, turns: 5 }
.\den task approve T-0004 --by reviewer     # or: task return T-0004 --by reviewer --reason "no path given"
.\den status                   # what is open, what waits for you
.\den score                    # scorecards a role and an office
.\den help                     # every command and its flags
```

Model by kind of work (set in `corp/company.md`): plan → opus, build → sonnet, lookup → haiku, review → sonnet.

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
| **Card UI and chat** | Overview, a task board, agents, offices, the relations picture, proposals and memory shelves, a timeline, and a chat with Claude Code. Every button runs the same action as the command line. |

The sample company has seven offices: Owner Desk, PMO, Engineering, QA & Review, Research, Operations, Learning Office (13 roles). Change them card by card, or add your own.

## Growing the company

In the chat: "Add a Design office with an illustrator who hands off to the design lead." Or by hand:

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
- **Measured.** Name an eval suite and `den improve test` replays the role on fixed cases before and after, judged by plain rules. A change that scores lower is not applied. A proposal that names a suite is measured before it is applied; only you can waive that (**Apply without measuring**, or `den improve apply <id> --unmeasured`), and the ledger records it.
- **Bounded.** Every file has a size budget (a role card 3,000 characters, a skill 2,000, a memory card 400). `apply` refuses a change that passes it: to add, take something out in the same proposal.
- **Memory has a shelf limit.** At most 12 cards a role, one fact a card. A full shelf takes a new card only after a merge or a retire. Cards count their uses; `den memory stale` and `den improve suggest` point at the unused and the near-duplicates.
- **Guarded.** What gives power or moves the measure - tools, write access, the model, gates, the company card, the evals - is decided by you, whoever proposed it.
- **Undoable.** A proposal keeps the old text: `den improve revert` puts it back. `den improve suggest` flags a change that was followed by more returns than approvals.
- **Nothing is deleted.** Retired cards and agents move to `.den/archive/`.

`den improve suggest` reads the ledger and the files (no model involved) and lists what is worth a look: roles whose work keeps coming back, failing gates, full or stale memory, oversized prompts, stuck tasks, offices that write without a gate. The Overview shows the same list under "Worth a look".

## Layout

```
den.mjs  den.cmd          the command
lib/                      the framework (cards, tasks, memory, build, harness, improve, chat, server)
tools/guard.mjs           the hook; your own tools go here too
templates/                office, role, task, handoff, skill, tool, proposal, eval case, house rules, run and chat prompts
corp/                     your company: company.md, offices/<office>/{office.md, roles/*.md}
tasks/ ledger/ memory/ proposals/ evals/      the company's records
ui/                       the card UI
.claude/agents            generated agents      .claude/skills   den-task, den-grow, den-improve + yours
tests/                    node --test
```

## Good to know

- `den run`, `den improve test` and the chat call Claude Code and cost money; budgets are in `corp/company.md`. If a run answers "401" or "token has expired", sign in again: `claude`, then `/login`.
- The card UI listens on 127.0.0.1 only and treats whoever opens it as the owner. The chat history stays on this machine (`.den/chat.json`).
- The guard is a strong default, not a sandbox: a determined shell command can get around a pattern. Keep the switches off unless you are there.
- Cards use a flat front matter (`key: value`, lists as `[a, b]`); values do not nest.
