// The front desk: the owner chats in the card UI.
// A small model reads the message first with a snapshot of the company and no tools: a simple question it answers itself, for a fraction of a cent.
// Anything else (a change, a run, a file to read, a doubt) goes to Claude Code with den commands, on the model the owner picked in the chat.
// One conversation at a time, resumed by its session id; the history is kept in .den/chat.json (this machine only).
import { spawn } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { p, read, write, exists, now, company, limit, log, DenError } from './core.mjs';
import { guardSettings } from './run.mjs';
import { check, build } from './build.mjs';
import { ACTIONS } from './actions.mjs';

export const MODELS = ['haiku', 'sonnet', 'opus'];
const file = () => p('.den', 'chat.json');
const stored = () => (exists(file()) ? JSON.parse(read(file())) : { session: '', messages: [] });
const save = (h) => write(file(), JSON.stringify(h, null, 1));
const defaultModel = () => { const m = String(company().model_chat || 'sonnet'); return MODELS.includes(m) ? m : 'sonnet'; };
const triageModel = () => String(company().model_triage || 'haiku');
/** What the page needs: the messages, the models to pick from and the company's default. */
export const history = () => ({ ...stored(), models: MODELS, model: defaultModel(), triage: triageModel() });
let busy = false;

export function reset() {
  const h = stored();
  if (h.messages.length) write(p('.den', 'archive', 'chat', `${now().replace(/[:.]/g, '-')}.json`), JSON.stringify(h, null, 1));
  save({ session: '', messages: [] });
  return { ok: true };
}

/** `node den.mjs ..` must work in the company's folder, also when the framework lives elsewhere (DEN_ROOT): a one-line stand-in. */
function denHere() {
  const real = fileURLToPath(new URL('../den.mjs', import.meta.url));
  if (!exists(p('den.mjs'))) write(p('den.mjs'), `// Stand-in written by the chat: the framework is at ${real}\nimport ${JSON.stringify(pathToFileURL(real).href)};\n`);
}

/** One headless Claude Code call; never rejects. */
function call(args, input, minutes) {
  const bin = process.env.DEN_CLAUDE_BIN || 'claude';
  const [cmd, argv] = bin.endsWith('.mjs') ? [process.execPath, [bin, ...args]] : [bin, args];
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { cwd: p(), env: { ...process.env, DEN_ROOT: p(), DEN_CHAT: '1' } });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill(), minutes * 60_000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { err += String(e.message || e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let j = null;
      try { j = JSON.parse(out); } catch { /* not JSON */ }
      resolve({ ok: code === 0 && !!j && !j.is_error, j, cost: j?.total_cost_usd || 0, text: j ? String(j.result || '') : (err.trim().split('\n').pop() || 'Claude Code gave no answer. Is it installed and signed in (claude, then /login)?') });
    });
    child.stdin.end(input);
  });
}

/** The company in a few hundred words: what the quick desk may answer from. */
function snapshot() {
  const s = ACTIONS.state.fn({}), open = s.tasks.filter((t) => !['done', 'cancelled'].includes(t.status));
  const title = (id) => s.roles.find((r) => r.id === id)?.title || id || 'nobody';
  return [
    `Company: ${s.company.name}. Mission: ${s.company.mission || '-'}`,
    `Switches (what agents may do): ${Object.entries(s.company.switches).map(([k, v]) => `${k.replace('switch_', '')}=${v ? 'on' : 'off'}`).join(', ')}`,
    `Offices (${s.offices.length}): ${s.offices.map((o) => `${o.name || o.id} [${s.roles.filter((r) => r.office === o.id).map((r) => `${r.title} (${r.id}, ${r.kind}, ${r.model})`).join('; ') || 'no role'}]`).join(' | ')}`,
    `Open tasks (${open.length}):`, ...open.slice(0, 40).map((t) => `- ${t.id} "${t.title}" status=${t.status} assignee=${title(t.assignee)} reviewer=${title(t.reviewer)} checks=${t.gate}${t.depends?.length ? ` after=${t.depends.join(',')}` : ''}`),
    `Waiting for the owner: ${[...open.filter((t) => t.status === 'escalated').map((t) => `${t.id} "${t.title}" (escalated: needs the owner's answer)`), ...s.proposals.filter((x) => !['applied', 'rejected', 'reverted'].includes(x.status)).map((x) => `${x.id} "${x.title}" (proposal, ${x.status})`)].join('; ') || 'nothing'}. A task in review waits for its reviewer, not for the owner.`,
    `Finished or cancelled tasks:${s.tasks.length - open.length}`,
    `Proposals: ${s.proposals.map((x) => `${x.id} "${x.title}" ${x.status}`).join('; ') || 'none'}`,
  ].join('\n');
}

/** The quick desk: { text, cost } when it answered, { cost } when the message must go on to the full desk. */
async function triage(msg, h) {
  const sys = p('.den', 'chat.triage.md');
  write(sys, read(p('templates', 'chat-triage.md')).replace(/\{\{company\}\}/g, company().name));
  const recent = h.messages.slice(-7, -1).map((m) => `${m.who === 'owner' ? 'Owner' : 'Desk'}: ${m.text.slice(0, 400)}`).join('\n');
  const r = await call(['-p', '--system-prompt-file', sys, '--model', triageModel(), '--output-format', 'json', '--tools', '', '--no-session-persistence', '--max-budget-usd', String(limit('triage_budget_usd', 0.05))],
    `SNAPSHOT\n${snapshot()}\n\nRECENT CHAT\n${recent || '(none)'}\n\nOWNER'S MESSAGE\n${msg}`, 2);
  if (!r.ok) return { cost: r.cost };
  let v = null;
  try { v = JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1)); } catch { /* not the agreed shape: the full desk takes it */ }
  return v && v.route === 'answer' && String(v.text || '').trim() ? { text: String(v.text).trim(), cost: r.cost } : { cost: r.cost };
}

async function full(msg, h, model) {
  denHere();
  const sys = p('.den', 'chat.system.md');
  write(sys, read(p('templates', 'chat-prompt.md')).replace(/\{\{company\}\}/g, company().name));
  const args = ['-p', '--append-system-prompt-file', sys, '--model', model, '--output-format', 'json',
    '--max-budget-usd', String(limit('chat_budget_usd', 1)), '--permission-mode', 'acceptEdits', '--settings', guardSettings(),
    '--allowedTools', 'Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash(node den.mjs:*)', 'Bash(node ./den.mjs:*)', 'PowerShell(node den.mjs:*)', 'PowerShell(node .\\den.mjs:*)'];
  if (h.session) args.push('--resume', h.session);
  // (what the quick desk answered since the full desk last spoke is not in its conversation: hand it over)
  const missed = []; for (let i = h.messages.length - 2; i >= 0 && !(h.messages[i].who === 'desk' && h.messages[i].via !== 'quick'); i--) missed.unshift(h.messages[i]);
  const lead = missed.length ? `Earlier in this chat, answered by the quick desk:\n${missed.map((m) => `${m.who === 'owner' ? 'Owner' : 'Quick desk'}: ${m.text.slice(0, 600)}`).join('\n')}\n\nThe owner now writes:\n` : '';
  const r = await call(args, lead + msg, limit('chat_timeout_min', 10));
  let text = r.text;
  // (the desk may have edited cards: say at once when the company no longer checks, and keep the agents in step when it does)
  try { const bad = check(); const list = Array.isArray(bad) ? bad : bad.problems || []; if (list.length) text += `\n\nThe company does not check now: ${list.slice(0, 5).join('; ')}`; else build(); } catch (e) { text += `\n\nCould not check the company: ${e.message}`; }
  return { ...r, text };
}

/** Sends one message of the owner and resolves with the reply. Does not block the server while Claude works. */
export async function send(text, model) {
  const msg = String(text || '').trim();
  if (!msg) throw new DenError('say something first');
  if (msg.length > 8000) throw new DenError('that message is too long (8,000 characters at most)');
  if (model && !MODELS.includes(model)) throw new DenError(`the model is one of ${MODELS.join(', ')}`);
  if (busy) throw new DenError('the front desk is still answering the last message');
  busy = true;
  try {
    const h = stored(), pick = model || defaultModel();
    h.messages.push({ who: 'owner', text: msg, at: now() });
    save(h);
    const quick = await triage(msg, h);
    let reply;
    if (quick.text) reply = { who: 'desk', at: now(), text: quick.text, cost: quick.cost, model: triageModel(), via: 'quick', error: false };
    else {
      const r = await full(msg, h, pick);
      reply = { who: 'desk', at: now(), text: r.text, cost: quick.cost + r.cost, model: pick, via: 'full', error: !r.ok };
      if (r.ok && r.j?.session_id) h.session = r.j.session_id;
    }
    const cur = stored();
    cur.session = h.session; cur.messages.push(reply);
    save(cur);
    log('chat', { ok: !reply.error, via: reply.via, model: reply.model, cost: reply.cost });
    return reply;
  } finally { busy = false; }
}
