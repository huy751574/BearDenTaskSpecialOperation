#!/usr/bin/env node
// PreToolUse hook (.claude/settings.json). The rules that must hold are enforced here, not asked for in a prompt:
//   - secrets are never read or written;
//   - what leaves the machine or cannot be undone (push, deploy, publish, delete) needs the owner's switch;
//   - inside a harness run an agent cannot edit the framework's own guards, the company card, the ledger, the evals,
//     or the task / memory / proposal files by hand: those change through den commands, which check the rules.
// In a harness run (DEN_AGENT_RUN=1) a hit is DENIED; in the owner's own session it is put to the owner (ASK).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.DEN_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = /(^|[\\/])(\.env(\.[\w.-]+)?|\.dev\.vars|credentials[\w.-]*\.(json|enc)|id_(rsa|ed25519)[\w.]*|[\w.-]+\.(pem|key|pfx|p12))$/i;
const GUARDED = [/^tools\/guard\.mjs$/, /^\.claude\/settings(\.local)?\.json$/, /^corp\/company\.md$/, /^den\.mjs$/, /^lib\//, /^ledger\//, /^evals\//, /^proposals\//, /^memory\//, /^tasks\//, /^templates\/house-rules\.md$/];
const COMMANDS = [
  { sw: 'switch_push', re: /\bgit\s+(-\S+\s+)*push\b|\bgh\s+pr\s+(create|merge)\b/i, what: 'pushing to a remote' },
  { sw: 'switch_deploy', re: /\b(wrangler|vercel|netlify|firebase|flyctl)\s+(deploy|publish)\b|\bnpm\s+publish\b|\bdeploy[\w.-]*\.(mjs|js|sh|ps1)\b/i, what: 'deploying or publishing' },
  { sw: 'switch_delete', re: /\brm\s+-[a-z]*[rf]|\bRemove-Item\b|\brmdir\b|\bdel\s+\/|\bgit\s+(reset\s+--hard|clean\s+-|branch\s+-D|worktree\s+remove)\b|\bDROP\s+TABLE\b|\bDELETE\s+FROM\b/i, what: 'deleting or discarding' },
  { sw: 'switch_send', re: /\bcurl\b[^|;&]*\s(-X\s*(POST|PUT|DELETE)|-d\s|--data|-F\s)|\bInvoke-(WebRequest|RestMethod)\b[^|;&]*-Method\s+(Post|Put|Delete)/i, what: 'sending data out' },
];
const OWNER_ONLY = /\bden(\.mjs)?["']?\s+(switch|init|add|run)\b/i;

export function decide(input, env = process.env, switches = readSwitches()) {
  const tool = input.tool_name || '', ti = input.tool_input || {}, agent = env.DEN_AGENT_RUN === '1';
  const hit = (why) => ({ decision: agent ? 'deny' : 'ask', why });
  const file = ti.file_path || ti.path || ti.notebook_path || '';
  if (file && SECRET.test(file)) return { decision: 'deny', why: `${path.basename(file)} looks like a secret: it is never opened by an agent` };
  if (tool === 'Bash' || tool === 'PowerShell') {
    const cmd = String(ti.command || '');
    if (/(^|[\s"'\\/=])(\.env|\.dev\.vars|credentials[\w.-]*\.json)\b/i.test(cmd) && /\b(cat|type|Get-Content|more|less|head|tail|printenv|env)\b/i.test(cmd)) return { decision: 'deny', why: 'the command reads a secret file' };
    for (const c of COMMANDS) if (c.re.test(cmd) && switches[c.sw] !== true) return hit(`${c.what} is off (${c.sw}: false in corp/company.md): the owner turns it on`);
    if (agent && OWNER_ONLY.test(cmd)) return { decision: 'deny', why: 'that den command is the owner\'s' };
    if (agent && /(guard\.mjs|company\.md|settings(\.local)?\.json|events\.jsonl|proposals[\\/]P-)/i.test(cmd) && /(>|Set-Content|Out-File|Add-Content|sed\s+-i|\btee\b|\bmv\b|\bcp\b|Move-Item|Copy-Item)/i.test(cmd)) return { decision: 'deny', why: 'the command writes a guarded file' };
  }
  if (agent && file && ['Edit', 'Write', 'NotebookEdit'].includes(tool)) {
    const r = path.relative(root, path.resolve(file)).replace(/\\/g, '/');
    if (GUARDED.some((g) => g.test(r))) return { decision: 'deny', why: `${r} is guarded: change it through a proposal (den improve propose), which the owner decides` };
  }
  return { decision: 'allow' };
}

function readSwitches() {
  try {
    const out = {};
    for (const m of fs.readFileSync(path.join(root, 'corp', 'company.md'), 'utf8').matchAll(/^(switch_[a-z_]+):\s*(true|false)\s*$/gm)) out[m[1]] = m[2] === 'true';
    return out;
  } catch { return {}; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let raw = '';
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('end', () => {
    let input = {};
    try { input = JSON.parse(raw.replace(/^\uFEFF/, '').trim() || '{}'); } catch { /* nothing to judge */ }
    const d = decide(input);
    if (d.decision !== 'allow') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: d.decision, permissionDecisionReason: `den guard: ${d.why}` } }));
    process.exit(0);
  });
}
