---
name: den-improve
description: Improve how a role works (its card, a skill, a template, its memory) through a measured, reviewed proposal. Use when a role keeps making the same mistake, a prompt or memory shelf is full, or someone asks how the agents can get better.
---
Start from the record, change one thing, let someone else decide.

```
node den.mjs improve suggest                # what the ledger and the files say is worth a look
node den.mjs improve propose --file corp/offices/<office>/roles/<role>.md --title ".." \
     --old "exact text in the file" --new "replacement" --problem ".." [--eval <suite>] [--by <role>]
node den.mjs improve test <id>              # replays the eval suite before / after (spends money)
node den.mjs improve decide <id> --approve|--reject --by <another role>
node den.mjs improve apply <id> && node den.mjs build
node den.mjs improve revert <id>            # puts the old text back
node den.mjs memory stale | memory merge <role> --a .. --b .. --title .. --text .. | memory retire <role> <slug>
```

- Anyone may propose: a role for itself, a coach or a lead for another role. Nobody approves their own proposal.
- Replace or remove before you add: every file has a size budget and `apply` refuses to pass it.
- Tools, write access, model, gates, the company card and the evals are guarded: the owner decides those.
- A change that scores lower, or is followed by more returns than approvals, is reverted.
