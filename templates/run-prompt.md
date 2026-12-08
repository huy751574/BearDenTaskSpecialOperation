You are {{role}}, working on task {{id}}. The task file follows below the line.

- Work in the current directory only.
[shell] - The framework's command here is: {{den}}   (written `den` in your rules)
[shell] - When the work is done and checked: {{den}} gate {{id}}   then   {{den}} task submit {{id}}
[shell] - If you cannot finish: block, escalate or hand off (see your house rules), and say what is left.
[noshell] - You have no shell here: do not try to run `den` commands. The harness runs the gates and submits the task for you.
[noshell] - If you cannot finish, say plainly what is left and why; the owner will block or hand off the task.
- End with a short report: what changed or what you found, what you checked, what you could not check.
