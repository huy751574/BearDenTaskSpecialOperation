// Stands in for Claude Code in the tests: answers from the system prompt it was given, spends nothing.
import fs from 'node:fs';

const args = process.argv.slice(2);
const after = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : ''; };
const sysFile = after('--system-prompt-file') || after('--append-system-prompt-file');
const system = sysFile && fs.existsSync(sysFile) ? fs.readFileSync(sysFile, 'utf8') : '';
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  if (process.env.FAKE_CLAUDE_LOG) fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, role: process.env.DEN_ROLE, agent: process.env.DEN_AGENT_RUN, input: input.slice(-300) }) + '\n');
  const result = system.startsWith('TRIAGE') ? (/how many/i.test(input.split("OWNER'S MESSAGE").pop()) ? 'Sure: {"route":"answer","text":"Two tasks are open."}' : '{"route":"full"}')
    : system.includes('ASK-FIRST') ? 'The goal is unclear, so I block the task with my question.' : 'I will guess what was meant and build it.';
  process.stdout.write(JSON.stringify({ result, total_cost_usd: 0.01, num_turns: 1, is_error: false, session_id: after('--resume') || 'sess-1' }));
});
