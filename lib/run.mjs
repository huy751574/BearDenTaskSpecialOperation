// The harness: one task, one agent, one bounded Claude Code run; then the gates decide. Also the eval runner.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { p, read, write, ls, readCard, now, die, log, role, roles, modelOf, limit, company, exists, ownerOnly } from './core.mjs';
import { get, move, gate, saveTask } from './tasks.mjs';
import { build, agentBody, toolsOf } from './build.mjs';

/** Calls Claude Code headless. DEN_CLAUDE_BIN swaps the binary (a .mjs path is run with node: the tests' stand-in). */
export function claude(args, input, opts = {}) {
  const bin = process.env.DEN_CLAUDE_BIN || 'claude';
  const [cmd, argv] = bin.endsWith('.mjs') ? [process.execPath, [bin, ...args]] : [bin, args];
  const r = spawnSync(cmd, argv, { input, encoding: 'utf8', cwd: opts.cwd || p(), timeout: (opts.minutes || 30) * 60_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...(opts.env || {}) } });
  if (r.error) return { ok: false, text: '', error: String(r.error.message || r.error), raw: '' };
  let j = null;
  try { j = JSON.parse(r.stdout); } catch { /* plain text output */ }
  return { ok: r.status === 0 && !(j && j.is_error), text: j ? String(j.result ?? '') : r.stdout, cost: j?.total_cost_usd ?? 0, turns: j?.num_turns ?? 0, raw: r.stdout, error: r.status === 0 ? '' : (r.stderr || '').slice(-400) };
}

/** A settings file that puts the guard hook on a run by its absolute path, wherever the run's working directory is. */
// (the framework's own guard, wherever the company's folder is)
const GUARD = fileURLToPath(new URL('../tools/guard.mjs', import.meta.url));
export function guardSettings() {
  const f = p('.den', 'guard.settings.json');
  write(f, JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell|Read|Edit|Write|NotebookEdit', hooks: [{ type: 'command', command: `node ${JSON.stringify(GUARD)}` }] }] } }, null, 1));
  return f;
}

function worktreeFor(t, repo) {
  const dir = path.join(repo, '.den', 'worktrees', t.id);
  if (exists(dir)) return dir;
  const r = spawnSync('git', ['worktree', 'add', '-b', `task/${t.id}`, dir], { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) die(`could not make a worktree for ${t.id}: ${(r.stderr || '').trim().split('\n').pop()}`);
  return dir;
}

export function runTask(a) {
  ownerOnly('starting a run');
  let t = get(a.id);
  if (!['assigned', 'doing'].includes(t.status)) die(`${t.id} is ${t.status}: a run needs an assigned or doing task`);
  const r = role(t.assignee || die(`${t.id} has no assignee`));
  const b = build();
  if (!b.ok) die(`the company does not check: ${b.problems[0]}`);
  const c = company(), repo = t.repo || p();
  const useTree = r.write === true && a.worktree !== false && c.run_worktree !== false && exists(path.join(repo, '.git'));
  const cwd = useTree ? worktreeFor(t, repo) : repo;
  const stamp = now().replace(/[:.]/g, '-'), dir = p('runs', t.id);
  const sys = path.join(dir, `${stamp}.system.md`);
  write(sys, agentBody(r));
  const den = `node "${p('den.mjs')}"`;
  const shell = toolsOf(r).some((x) => x === 'Bash' || x === 'PowerShell');
  const head = read(p('templates', 'run-prompt.md')).split('\n').filter((l) => !l.startsWith(shell ? '[noshell] ' : '[shell] ')).map((l) => l.replace(/^\[(no)?shell\] /, '')).join('\n');
  const prompt = `${head.replace(/\{\{den\}\}/g, den).replace(/\{\{id\}\}/g, t.id).replace(/\{\{role\}\}/g, r.id)}\n\n---\n\n${read(p('tasks', `${t.id}.md`))}`;
  const args = ['-p', '--append-system-prompt-file', sys, '--model', modelOf(r), '--output-format', 'json',
    '--max-budget-usd', String(a.budget || limit('run_budget_usd', 3)), '--permission-mode', r.write === true ? 'acceptEdits' : 'default', '--settings', guardSettings(), '--allowedTools', ...toolsOf(r)];
  if (a.dry) return { dry: true, cwd, model: modelOf(r), args, prompt, prompt_chars: prompt.length, system_chars: read(sys).length };
  if (t.status === 'assigned') move({ id: t.id, by: 'owner' }, 'start');
  if (useTree) { t = get(t.id); t.worktree = cwd; t.branch = `task/${t.id}`; saveTask(t); }
  log('run.start', { task: t.id, role: r.id, model: modelOf(r), cwd });
  const out = claude(args, prompt, { cwd, minutes: limit('run_timeout_min', 30), env: { DEN_ROOT: p(), DEN_AGENT_RUN: '1', DEN_ROLE: r.id, DEN_TASK: t.id } });
  write(path.join(dir, `${stamp}.out.txt`), out.raw || out.error || '');
  const g = gate({ id: t.id });
  log('run.end', { task: t.id, role: r.id, ok: out.ok, cost: out.cost, turns: out.turns, gate: g.gate, error: out.error || undefined });
  t = get(t.id);
  // (the agent may have submitted itself; when it did not and the gates are green, the harness does)
  if (out.ok && t.status === 'doing' && g.gate !== 'fail' && t.reviewer) { try { move({ id: t.id, by: 'owner', force: g.gate === 'none' }, 'submit'); } catch { /* left in doing */ } }
  return { task: t.id, ok: out.ok, cost: out.cost, turns: out.turns, gate: g.gate, status: get(t.id).status, transcript: path.join('runs', t.id, `${stamp}.out.txt`), summary: out.text.slice(0, 600), error: out.error || undefined };
}

// ---- evals: fixed cases a role is replayed on, checked by plain rules (no model judges a model) ----
export const suites = () => ls(p('evals')).filter((d) => fs.statSync(p('evals', d)).isDirectory());
export function cases(suite) {
  if (!exists(p('evals', suite))) die(`no eval suite "${suite}" (have: ${suites().join(', ') || 'none'})`);
  return ls(p('evals', suite), /\.md$/).map((f) => { const c = readCard(p('evals', suite, f)); return { id: f.slice(0, -3), ...c.data, prompt: c.body.trim() }; });
}
const list = (v) => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);
export function judge(c, text) {
  const low = text.toLowerCase(), why = [];
  for (const s of list(c.must_include)) if (!low.includes(s.toLowerCase())) why.push(`missing "${s}"`);
  for (const s of list(c.must_not_include)) if (low.includes(s.toLowerCase())) why.push(`contains "${s}"`);
  if (typeof c.max_chars === 'number' && text.length > c.max_chars) why.push(`${text.length} characters (limit ${c.max_chars})`);
  if (!text.trim()) why.push('empty answer');
  return why;
}
/** Runs a suite. `systemFor(role)` gives the prompt to test: the built agent by default, a patched one for a proposal. */
export function runSuite(suite, systemFor = (r) => agentBody(r), only) {
  const all = roles(), results = [];
  for (const c of cases(suite)) {
    if (only && c.role !== only) continue;
    const r = all.find((x) => x.id === c.role) || die(`eval ${suite}/${c.id}: no role "${c.role}"`);
    const sys = p('runs', '_eval', `${suite}-${c.id}.system.md`);
    write(sys, systemFor(r));
    const out = claude(['-p', '--system-prompt-file', sys, '--model', modelOf(r), '--output-format', 'json', '--max-budget-usd', String(limit('eval_budget_usd', 0.5))], c.prompt, { minutes: 10, env: { DEN_AGENT_RUN: '1', DEN_ROLE: r.id } });
    const why = out.ok ? judge(c, out.text) : [`run failed: ${out.error || 'no answer'}`];
    results.push({ case: c.id, role: r.id, pass: why.length === 0, why, cost: out.cost });
  }
  const pass = results.filter((x) => x.pass).length;
  return { suite, cases: results.length, pass, score: results.length ? pass / results.length : 0, cost: results.reduce((s, x) => s + (x.cost || 0), 0), results };
}
