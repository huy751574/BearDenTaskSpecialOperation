// The front desk: the owner chats in the card UI, Claude Code (headless) reads the company and changes it with den commands.
// One conversation at a time, resumed by its session id; the history is kept in .den/chat.json (this machine only).
import { spawn } from 'node:child_process';
import { p, read, write, exists, now, company, limit, log, DenError } from './core.mjs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { guardSettings } from './run.mjs';
import { check, build } from './build.mjs';

/** `node den.mjs ..` must work in the company's folder, also when the framework lives elsewhere (DEN_ROOT): a one-line stand-in. */
function denHere() {
  const real = fileURLToPath(new URL('../den.mjs', import.meta.url));
  if (!exists(p('den.mjs'))) write(p('den.mjs'), `// Stand-in written by the chat: the framework is at ${real}\nimport ${JSON.stringify(pathToFileURL(real).href)};\n`);
}

const file = () => p('.den', 'chat.json');
export const history = () => (exists(file()) ? JSON.parse(read(file())) : { session: '', messages: [] });
const save = (h) => write(file(), JSON.stringify(h, null, 1));
let busy = false;

export function reset() {
  const h = history();
  if (h.messages.length) write(p('.den', 'archive', 'chat', `${now().replace(/[:.]/g, '-')}.json`), JSON.stringify(h, null, 1));
  save({ session: '', messages: [] });
  return { ok: true };
}

/** Sends one message of the owner and resolves with the reply. Does not block the server while Claude works. */
export function send(text) {
  const msg = String(text || '').trim();
  if (!msg) return Promise.reject(new DenError('say something first'));
  if (msg.length > 8000) return Promise.reject(new DenError('that message is too long (8,000 characters at most)'));
  if (busy) return Promise.reject(new DenError('the front desk is still answering the last message'));
  busy = true;
  denHere();
  const h = history(), sys = p('.den', 'chat.system.md');
  write(sys, read(p('templates', 'chat-prompt.md')).replace(/\{\{company\}\}/g, company().name));
  const args = ['-p', '--append-system-prompt-file', sys, '--model', String(company().model_chat || 'sonnet'), '--output-format', 'json',
    '--max-budget-usd', String(limit('chat_budget_usd', 1)), '--permission-mode', 'acceptEdits', '--settings', guardSettings(),
    '--allowedTools', 'Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash(node den.mjs:*)', 'Bash(node ./den.mjs:*)', 'PowerShell(node den.mjs:*)', 'PowerShell(node .\\den.mjs:*)'];
  if (h.session) args.push('--resume', h.session);
  const bin = process.env.DEN_CLAUDE_BIN || 'claude';
  const [cmd, argv] = bin.endsWith('.mjs') ? [process.execPath, [bin, ...args]] : [bin, args];
  h.messages.push({ who: 'owner', text: msg, at: now() });
  save(h);
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { cwd: p(), env: { ...process.env, DEN_ROOT: p(), DEN_CHAT: '1' } });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill(), limit('chat_timeout_min', 10) * 60_000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { err += String(e.message || e); });
    child.on('close', (code) => {
      clearTimeout(timer); busy = false;
      let j = null;
      try { j = JSON.parse(out); } catch { /* not JSON */ }
      const ok = code === 0 && j && !j.is_error;
      const reply = { who: 'desk', at: now(), text: j ? String(j.result || '') : (err.trim().split('\n').pop() || 'Claude Code gave no answer. Is it installed and signed in (claude, then /login)?'), cost: j?.total_cost_usd || 0, error: !ok };
      // (the desk may have edited cards: say at once when the company no longer checks, and keep the agents in step when it does)
      try { const bad = check(); const list = Array.isArray(bad) ? bad : bad.problems || []; if (list.length) reply.text += `\n\nThe company does not check now: ${list.slice(0, 5).join('; ')}`; else build(); } catch (e) { reply.text += `\n\nCould not check the company: ${e.message}`; }
      const cur = history();
      if (j?.session_id && ok) cur.session = j.session_id;
      cur.messages.push(reply);
      save(cur);
      log('chat', { ok, cost: reply.cost, turns: j?.num_turns });
      resolve(reply);
    });
    child.stdin.end(msg);
  });
}
