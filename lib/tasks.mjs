// Tasks: one file a task (tasks/T-0001.md), a fixed life cycle, every step in the ledger.
import { spawnSync } from 'node:child_process';
import { p, ls, readCard, writeCard, nextId, now, tpl, die, log, role, roles, office, offices, actor, arr, exists, OWNER } from './core.mjs';

export const STATUSES = ['inbox', 'assigned', 'doing', 'review', 'blocked', 'escalated', 'done', 'cancelled'];
const OPEN = ['inbox', 'assigned', 'doing', 'review', 'blocked', 'escalated'];
const MOVES = {
  start: { from: ['assigned'], to: 'doing' },
  submit: { from: ['doing'], to: 'review' },
  approve: { from: ['review'], to: 'done' },
  return: { from: ['review'], to: 'doing' },
  block: { from: ['assigned', 'doing', 'review'], to: 'blocked' },
  unblock: { from: ['blocked'], to: '@prev' },
  escalate: { from: ['inbox', 'assigned', 'doing', 'review', 'blocked'], to: 'escalated' },
  resolve: { from: ['escalated'], to: '@prev' },
  reopen: { from: ['done', 'cancelled'], to: 'doing' },
  cancel: { from: OPEN, to: 'cancelled' },
};
export const MOVE_NAMES = Object.keys(MOVES);

const file = (id) => p('tasks', `${id}.md`);
export function get(id) {
  if (!id || !exists(file(String(id)))) die(`no task "${id}"`);
  const c = readCard(file(id));
  return { ...c.data, body: c.body };
}
export const list = () => ls(p('tasks'), /^T-\d+\.md$/).map((f) => get(f.slice(0, -3)));
function save(t) {
  const { body, ...data } = t;
  data.updated = now();
  writeCard(file(t.id), data, body);
  return t;
}
const note = (t, text) => { t.body = `${t.body.trimEnd()}\n- ${now().slice(0, 16).replace('T', ' ')} ${text}\n`; };

/** The role that reviews another's work: one whose card lists it under `reviews`, else the office lead. Never the assignee itself. */
export function reviewerFor(assignee) {
  const all = roles(), a = all.find((r) => r.id === assignee);
  if (!a) return '';
  const named = all.find((r) => r.id !== assignee && arr(r.reviews).includes(assignee));
  if (named) return named.id;
  const lead = office(a.office).lead;
  return lead && lead !== assignee ? lead : '';
}

export function create(a) {
  if (!a.title || a.title === true) die('a task needs --title');
  const by = actor(a.by);
  if (a.office) office(a.office);
  if (a.assignee) role(a.assignee);
  const id = nextId('T', p('tasks'));
  const assignee = a.assignee || '';
  const t = {
    id, title: String(a.title), status: assignee ? 'assigned' : 'inbox', office: a.office || (assignee ? role(assignee).office : ''),
    assignee, reviewer: a.reviewer || (assignee ? reviewerFor(assignee) : ''), requester: by, priority: a.priority || 'normal',
    depends: arr(a.depends), gate: 'none', returns: 0, repo: a.repo || '', created: now(),
    body: tpl('task.md', { goal: a.goal || '', done: a.done || '', files: a.files || '', ruled_out: a.ruled_out || '', limits: a.limits || '' }),
  };
  save(t);
  log('task.new', { task: id, by, title: t.title, office: t.office, assignee });
  return t;
}

export function assign(a) {
  const t = get(a.id), by = actor(a.by), to = role(a.to);
  if (!['inbox', 'assigned'].includes(t.status)) die(`${t.id} is ${t.status}: use handoff to change hands once work has begun`);
  Object.assign(t, { assignee: to.id, office: to.office, status: 'assigned', reviewer: a.reviewer || reviewerFor(to.id) });
  note(t, `assigned to ${to.id} by ${by}`);
  save(t);
  log('task.assign', { task: t.id, by, to: to.id });
  return t;
}

export function move(a, name) {
  const m = MOVES[name] || die(`unknown move "${name}"`);
  const t = get(a.id), by = actor(a.by), force = a.force && by === OWNER;
  if (!m.from.includes(t.status)) die(`${t.id} is ${t.status}: "${name}" needs ${m.from.join(' or ')}`);
  if (name === 'start') {
    const open = arr(t.depends).filter((d) => get(d).status !== 'done');
    if (open.length && !force) die(`${t.id} waits for ${open.join(', ')}`);
  }
  if (name === 'submit' && !force) {
    if (!t.reviewer) die(`${t.id} has no reviewer: set one (den task assign ${t.id} ${t.assignee} --reviewer <role>)`);
    if (office(t.office).gates.length && t.gate !== 'pass') die(`${t.id}: the gates of ${t.office} are not green (gate: ${t.gate}). Run: den gate ${t.id}`);
  }
  if ((name === 'approve' || name === 'return') && by !== OWNER) {
    if (by === t.assignee) die('nobody reviews their own work');
    if (by !== t.reviewer) die(`${t.id} is reviewed by ${t.reviewer || 'nobody'}, not ${by}`);
  }
  if (['block', 'escalate', 'return'].includes(name) && (!a.reason || a.reason === true)) die(`"${name}" needs --reason`);
  const to = m.to === '@prev' ? (t.prev || 'assigned') : m.to;
  if (m.to !== '@prev' && ['blocked', 'escalated'].includes(m.to)) t.prev = t.status;
  if (name === 'return') { t.returns = (t.returns || 0) + 1; t.gate = 'none'; }
  t.status = to;
  note(t, `${name} by ${by}${a.reason && a.reason !== true ? `: ${a.reason}` : ''}`);
  save(t);
  log(`task.${name}`, { task: t.id, by, role: t.assignee, status: to, reason: a.reason === true ? undefined : a.reason });
  return t;
}

/** A change of hands in the middle of the work, with what the next one needs to go on. */
export function handoff(a) {
  const t = get(a.id), by = actor(a.by), to = role(a.to);
  if (!['assigned', 'doing', 'blocked'].includes(t.status)) die(`${t.id} is ${t.status}: nothing to hand off`);
  if (by !== OWNER) {
    if (by !== t.assignee) die(`${t.id} is held by ${t.assignee}, not ${by}`);
    const me = role(by);
    if (!arr(me.hands_off_to).includes(to.id) && office(me.office).lead !== to.id) die(`${by} may hand off to ${arr(me.hands_off_to).join(', ') || 'nobody'} or to its office lead`);
  }
  t.body = `${t.body.trimEnd()}\n\n${tpl('handoff.md', { from: t.assignee || by, to: to.id, at: now().slice(0, 16).replace('T', ' '), did: a.did || '', left: a.left || '', evidence: a.evidence || '' })}`;
  const from = t.assignee;
  Object.assign(t, { assignee: to.id, office: to.office, reviewer: reviewerFor(to.id), gate: 'none' });
  if (t.status === 'blocked') t.prev = 'assigned'; else t.status = 'assigned';
  save(t);
  log('task.handoff', { task: t.id, by, from, to: to.id });
  return t;
}

export function addNote(a) {
  const t = get(a.id), by = actor(a.by);
  if (!a.text || a.text === true) die('a note needs --text');
  note(t, `${by}: ${a.text}`);
  save(t);
  log('task.note', { task: t.id, by });
  return t;
}

/** Runs the office's gate commands for the task. "Done" is the gates' word, not the agent's. */
export function gate(a) {
  const t = get(a.id), o = office(t.office || die(`${t.id} has no office`));
  const cwd = t.worktree || t.repo || p();
  const results = o.gates.map((cmd) => {
    const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', timeout: 20 * 60_000, env: { ...process.env, DEN_TASK: t.id } });
    return { cmd, ok: r.status === 0, tail: `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-6).join('\n') };
  });
  t.gate = results.length === 0 ? 'none' : results.every((r) => r.ok) ? 'pass' : 'fail';
  save(t);
  log('gate', { task: t.id, role: t.assignee, office: o.id, result: t.gate, failed: results.filter((r) => !r.ok).map((r) => r.cmd) });
  return { task: t.id, gate: t.gate, results };
}

export const openTasks = () => list().filter((t) => OPEN.includes(t.status));
export const officesWithGates = () => offices().filter((o) => o.gates.length).map((o) => o.id);
export { save as saveTask };
