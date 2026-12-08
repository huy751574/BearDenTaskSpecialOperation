// Self-improvement under control. A change to a role, a skill, a template or a memory card is a PROPOSAL:
//   - written by the role itself or by any other role (a coach, a lead, a reviewer);
//   - reviewed by someone who is not its author - nobody approves their own change;
//   - measured on an eval suite when one is named: kept only when the score does not fall;
//   - bounded: the changed file must stay inside its size budget, so a prompt cannot grow without end;
//   - guarded: what gives power (tools, write access, model, gates, the company card, the evals themselves) needs the owner;
//   - undoable: the proposal keeps the old text, `den improve revert` puts it back.
import path from 'node:path';
import { p, ls, read, write, readCard, writeCard, nextId, now, tpl, die, log, role, roles, actor, limit, rel, exists, events, offices, OWNER, ownerOnly } from './core.mjs';
import { parse } from './fm.mjs';
import { agentBody } from './build.mjs';
import { runSuite } from './run.mjs';
import { list as tasks } from './tasks.mjs';
import { stale, twins, list as memList, caps } from './memory.mjs';
import { scores } from './score.mjs';

const ALLOWED = ['corp/', '.claude/skills/', 'templates/', 'memory/', 'evals/'];
const POWER = /^(tools|write|model|kind|lead)\s*:/m;
const file = (id) => p('proposals', `${id}.md`);
const block = (body, name) => { const m = new RegExp(`^## ${name}[^\\n]*\\n\`\`\`[^\\n]*\\n([\\s\\S]*?)\\n?\`\`\``, 'm').exec(body); return m ? m[1] : null; };

export function get(id) {
  if (!id || !exists(file(String(id)))) die(`no proposal "${id}"`);
  const c = readCard(file(id));
  return { ...c.data, body: c.body, old: block(c.body, 'Old') ?? '', new: block(c.body, 'New') ?? '' };
}
export const list = () => ls(p('proposals'), /^P-\d+\.md$/).map((f) => get(f.slice(0, -3)));
const save = (x) => { const { body, old, new: _n, ...data } = x; writeCard(file(x.id), data, body); return x; };

function target(f) {
  const clean = String(f).replace(/\\/g, '/').replace(/^\.\//, '');
  if (clean.includes('..') || !ALLOWED.some((a) => clean.startsWith(a))) die(`a proposal may change files under ${ALLOWED.join(', ')} - not ${clean}`);
  return clean;
}
/** Does the change touch something that gives power or moves the measure? Then the owner decides. */
function guarded(f, oldText, newText) {
  if (f === 'corp/company.md' || f.startsWith('evals/') || f === 'templates/house-rules.md') return true;
  if (f.endsWith('/office.md')) return true; // (gates and the lead)
  return f.startsWith('corp/') && (POWER.test(oldText) || POWER.test(newText));
}
function budget(f) {
  if (/^corp\/offices\/[^/]+\/roles\//.test(f)) return limit('role_max_chars', 3000) + 600; // (the card's front matter rides along)
  if (f.startsWith('.claude/skills/')) return limit('skill_max_chars', 2000);
  if (f.startsWith('memory/')) return caps().card + 300;
  return 0;
}
function patched(x) {
  const f = p(x.file), cur = exists(f) ? read(f) : '';
  if (!x.old) return { cur, next: cur + (cur && !cur.endsWith('\n') ? '\n' : '') + x.new + '\n' };
  const n = cur.split(x.old).length - 1;
  if (n !== 1) die(`${x.id}: the Old text is found ${n} times in ${x.file} (it must be there exactly once)`);
  return { cur, next: cur.replace(x.old, () => x.new) };
}

export function propose(a) {
  const by = actor(a.by), f = target(a.file || die('a proposal needs --file'));
  if (!a.title || a.title === true) die('a proposal needs --title');
  const oldText = a.old && a.old !== true ? String(a.old) : '', newText = a.new && a.new !== true ? String(a.new) : '';
  if (!oldText && !newText) die('a proposal needs --old and/or --new (the exact text to replace, the text to put)');
  const id = nextId('P', p('proposals'));
  const x = { id, title: String(a.title), file: f, by, status: 'draft', guarded: guarded(f, oldText, newText), eval: a.eval && a.eval !== true ? String(a.eval) : '', created: now(),
    body: tpl('proposal.md', { problem: a.problem || '', measure: a.measure || '', old: oldText, new: newText }) };
  save(x);
  const { cur, next } = patched(get(id)); // (refuses a patch that does not apply)
  x.size_before = cur.length; x.size_after = next.length;
  save(x);
  log('improve.propose', { proposal: id, by, file: f, guarded: x.guarded, delta: next.length - cur.length });
  return get(id);
}

/** Replays the eval suite with the file as it is and as it would be. Only a role card can be measured this way. */
export function test(a) {
  const x = get(a.id);
  if (!x.eval) die(`${x.id} names no eval suite: it is decided by review alone`);
  const m = /^corp\/offices\/[^/]+\/roles\/([^/]+)\.md$/.exec(x.file) || die(`${x.id}: only a change to a role card can be measured on an eval suite`);
  const r = role(m[1]), next = parse(patched(x).next);
  const before = runSuite(x.eval, undefined, r.id), after = runSuite(x.eval, (q) => agentBody(q, q.id === r.id ? { body: next.body } : {}), r.id);
  Object.assign(x, { score_before: before.score, score_after: after.score, tested: now(), status: x.status === 'draft' ? 'tested' : x.status });
  save(x);
  log('improve.test', { proposal: x.id, suite: x.eval, before: before.score, after: after.score, cases: before.cases, cost: before.cost + after.cost });
  return { proposal: x.id, before: before.score, after: after.score, cases: before.cases, kept: after.score >= before.score, failing: after.results.filter((c) => !c.pass) };
}

export function decide(a) {
  const x = get(a.id), by = actor(a.by), ok = a.approve === true, no = a.reject === true;
  if (ok === no) die('decide needs --approve or --reject');
  if (['applied', 'reverted', 'rejected'].includes(x.status)) die(`${x.id} is ${x.status}`);
  if (by === x.by && by !== OWNER) die('nobody approves their own proposal: ask another role (a lead, the coach) or the owner');
  if (by !== OWNER) role(by);
  if (no) x.status = 'rejected';
  else if (by === OWNER) { x.owner_ok = true; x.reviewed_by = x.reviewed_by || OWNER; x.status = 'approved'; }
  else { x.reviewed_by = by; x.status = x.guarded && !x.owner_ok ? 'reviewed' : 'approved'; }
  save(x);
  log('improve.decide', { proposal: x.id, by, decision: no ? 'reject' : 'approve', note: a.note === true ? undefined : a.note });
  return get(x.id);
}

export function apply(a) {
  const x = get(a.id);
  if (x.status !== 'approved') die(`${x.id} is ${x.status}: it needs a review by someone else${x.guarded ? ' and the owner (it is guarded)' : ''}`);
  if (x.guarded && !x.owner_ok) die(`${x.id} is guarded: the owner decides (den improve decide ${x.id} --approve, as the owner)`);
  if (x.eval) {
    // (measured first; only the owner may waive that, in so many words, and it is recorded)
    if (typeof x.score_after !== 'number') { if (!a.unmeasured) die(`${x.id} names the eval suite "${x.eval}" and is not measured yet: measure it first (den improve test ${x.id}), or apply it on the owner's word (den improve apply ${x.id} --unmeasured)`); ownerOnly('applying an unmeasured change'); }
    else if (x.score_after < x.score_before) die(`${x.id} scored ${x.score_after} after and ${x.score_before} before: a change that scores lower is not kept`);
  }
  const { cur, next } = patched(x), max = budget(x.file);
  if (max && next.length > max && next.length > cur.length) die(`${x.file} would be ${next.length} characters (budget ${max}): take something out in the same proposal`);
  write(p(x.file), next);
  Object.assign(x, { status: 'applied', applied: now(), size_before: cur.length, size_after: next.length });
  save(x);
  log('improve.apply', { proposal: x.id, by: actor(a.by), file: x.file, delta: next.length - cur.length, unmeasured: x.eval && typeof x.score_after !== 'number' ? true : undefined });
  return { proposal: x.id, file: x.file, delta: next.length - cur.length, next: 'den build' };
}

export function revert(a) {
  const x = get(a.id);
  if (x.status !== 'applied') die(`${x.id} is ${x.status}: only an applied proposal is reverted`);
  const f = p(x.file), cur = read(f);
  const back = x.old ? (cur.split(x.new).length - 1 === 1 ? cur.replace(x.new, () => x.old) : null) : (cur.endsWith(`${x.new}\n`) ? cur.slice(0, -x.new.length - 1) : null);
  if (back === null) die(`${x.file} changed since ${x.id} was applied: the New text is not there exactly once. Revert by hand (git).`);
  write(f, back);
  Object.assign(x, { status: 'reverted', reverted: now() });
  save(x);
  log('improve.revert', { proposal: x.id, by: actor(a.by), file: x.file, why: a.why === true ? undefined : a.why });
  return { proposal: x.id, file: x.file, next: 'den build' };
}

/** What the records say is worth a look - computed from the ledger and the files, no model involved. */
export function suggest() {
  const out = [], roleMax = limit('role_max_chars', 3000), c = caps(), sc = scores().roles, ev = events();
  for (const r of roles()) {
    const s = sc[r.id] || {};
    if ((s.reviewed || 0) >= 3 && s.returned / s.reviewed >= 0.34) out.push({ kind: 'returns', target: r.id, why: `${s.returned} of ${s.reviewed} reviewed tasks came back`, try: `read the return reasons, then propose one change to ${rel(r.file)} (by ${r.id} itself or its reviewer)` });
    if ((s.gates || 0) >= 3 && s.gate_fail / s.gates >= 0.5) out.push({ kind: 'gates', target: r.id, why: `${s.gate_fail} of ${s.gates} gate runs failed`, try: 'add the gate command to the role\'s "before you submit" line' });
    if (r.body.length > roleMax * 0.85) out.push({ kind: 'size', target: r.id, why: `the card body is ${r.body.length} of ${roleMax} characters`, try: 'propose a cut: an old rule a memory card or a gate already covers' });
    const n = memList(r.id).length;
    if (n >= c.cards) out.push({ kind: 'memory-full', target: r.id, why: `${n} of ${c.cards} memory cards`, try: `den memory merge ${r.id} --a .. --b ..  or  den memory retire ${r.id} <slug>` });
    const applied = list().filter((x) => x.status === 'applied' && x.file === rel(r.file)).pop();
    if (applied) {
      const after = ev.filter((e) => e.at > applied.applied && e.role === r.id), back = after.filter((e) => e.kind === 'task.return').length, okd = after.filter((e) => e.kind === 'task.approve').length;
      if (back + okd >= 3 && back > okd) out.push({ kind: 'regressed', target: r.id, why: `since ${applied.id}: ${back} returns, ${okd} approvals`, try: `den improve revert ${applied.id}` });
    }
  }
  for (const s of stale()) out.push({ kind: 'memory-stale', target: `${s.role}/${s.slug}`, why: `"${s.title}" helped nobody in the last ${c.stale} finished tasks`, try: `den memory retire ${s.role} ${s.slug}` });
  for (const t of twins()) out.push({ kind: 'memory-twins', target: `${t.role}/${t.a}+${t.b}`, why: 'two cards say much the same', try: `den memory merge ${t.role} --a ${t.a} --b ${t.b} --title .. --text ..` });
  const day = 86400_000, t0 = Date.parse(now());
  for (const t of tasks()) {
    if (['blocked', 'escalated'].includes(t.status) && t0 - Date.parse(t.updated) > 3 * day) out.push({ kind: 'stuck', target: t.id, why: `${t.status} for ${Math.floor((t0 - Date.parse(t.updated)) / day)} days`, try: t.status === 'escalated' ? 'the owner decides' : 'unblock, hand off or cancel' });
    if ((t.returns || 0) >= 2 && t.status !== 'done') out.push({ kind: 'ping-pong', target: t.id, why: `returned ${t.returns} times`, try: 'the brief is unclear or the task is too big: rewrite "Done looks like" or split it' });
  }
  for (const x of list()) if (['draft', 'tested', 'reviewed'].includes(x.status) && t0 - Date.parse(x.created) > 7 * day) out.push({ kind: 'proposal-waiting', target: x.id, why: `${x.status} for over a week`, try: 'decide it: approve or reject' });
  for (const o of offices()) if (!o.gates.length && roles().some((r) => r.office === o.id && r.write === true)) out.push({ kind: 'no-gate', target: o.id, why: 'an office that writes has no gate', try: `add a command under "## Gates" in ${rel(o.file)} (a guarded proposal)` });
  return out;
}
