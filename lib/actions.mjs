// Every command, once: the CLI (den.mjs) and the card UI (lib/server.mjs) call the same functions.
import { company, offices, roles, events, modelOf, arr, rotate, RELATIONS, die, p, exists, log, actor, limit } from './core.mjs';
import * as T from './tasks.mjs';
import * as M from './memory.mjs';
import * as I from './improve.mjs';
import * as S from './scaffold.mjs';
import { build, check, toolsOf, agentBody } from './build.mjs';
import { runTask, runSuite, suites } from './run.mjs';
import { scores } from './score.mjs';

/** The whole company as one object: what the cards show. */
export function state() {
  const c = company(), sc = scores(), tasks = T.list(), rs = roles();
  const edges = rs.flatMap((r) => RELATIONS.flatMap((k) => arr(r[k]).map((to) => ({ from: r.id, to, kind: k }))));
  return {
    company: { name: c.name, mission: c.mission, goals: c.body.trim(), switches: Object.fromEntries(Object.entries(c).filter(([k]) => k.startsWith('switch_'))), limits: Object.fromEntries(Object.entries(c).filter(([k, v]) => typeof v === 'number')) },
    offices: offices().map((o) => ({ id: o.id, name: o.name, lead: o.lead, kpis: arr(o.kpis), gates: o.gates, mission: o.mission || '', score: sc.offices[o.id] || {} })),
    roles: rs.map((r) => ({ id: r.id, office: r.office, title: r.title, kind: r.kind, model: modelOf(r), write: r.write === true, tools: toolsOf(r), skills: arr(r.skills), when: r.when || '',
      relations: Object.fromEntries(RELATIONS.map((k) => [k, arr(r[k])])), body_chars: r.body.length, agent_chars: agentBody(r).length, memory: M.list(r.id).length, score: sc.roles[r.id] || {},
      tasks: tasks.filter((t) => t.assignee === r.id && !['done', 'cancelled'].includes(t.status)).map((t) => t.id) })),
    tasks, edges,
    proposals: I.list().map(({ body, ...x }) => x),
    memory: [M.SHARED, ...rs.map((r) => r.id)].flatMap((r) => M.list(r).map(({ file, ...m }) => m)),
    suggestions: I.suggest(), problems: check(), suites: suites(),
    events: events().slice(-300).reverse(),
    caps: { ...M.caps(), role_max_chars: limit('role_max_chars', 3000) },
  };
}

function status() {
  const s = state(), by = (k) => s.tasks.filter((t) => t.status === k).length;
  return { company: s.company.name, offices: s.offices.length, roles: s.roles.length,
    tasks: Object.fromEntries(T.STATUSES.map((k) => [k, by(k)]).filter(([, n]) => n)), waiting_for_owner: s.tasks.filter((t) => t.status === 'escalated').map((t) => `${t.id} ${t.title}`),
    proposals_open: s.proposals.filter((x) => !['applied', 'rejected', 'reverted'].includes(x.status)).map((x) => `${x.id} ${x.status}${x.guarded ? ' (guarded)' : ''}`), problems: s.problems, suggestions: s.suggestions.length };
}

/** After-action review: what was expected, what happened, the lesson - and, with --keep, one memory card. */
function aar(a) {
  const t = T.get(a.id), by = actor(a.by);
  if (!a.lesson || a.lesson === true) die('an after-action needs --lesson');
  T.addNote({ id: a.id, by: a.by, text: `after-action — expected: ${a.expected || '-'}; happened: ${a.happened || '-'}; lesson: ${a.lesson}` });
  log('aar', { task: t.id, by, role: t.assignee });
  if (a.keep) return { task: t.id, card: M.add({ role: a.role && a.role !== true ? a.role : t.assignee, title: a.title && a.title !== true ? a.title : String(a.lesson).slice(0, 60), text: a.lesson, source: t.id, by: a.by }) };
  return { task: t.id };
}

function doctor() {
  const out = { node: process.version, root: p(), company: exists(p('corp', 'company.md')), problems: check() };
  out.ok = out.company && out.problems.length === 0 && Number(process.versions.node.split('.')[0]) >= 20;
  return out;
}

const mv = (name) => ({ pos: ['id'], fn: (a) => T.move(a, name), help: `--reason` });
export const ACTIONS = {
  'init': { fn: S.init, help: '--name --mission' },
  'doctor': { fn: doctor },
  'check': { fn: () => { const x = check(); return x.length ? { ok: false, problems: x } : { ok: true }; } },
  'build': { fn: build },
  'status': { fn: status },
  'state': { fn: state },
  'score': { fn: scores },
  'add.office': { pos: ['id'], fn: S.addOffice, help: '--name --mission --kpis a,b' },
  'add.role': { pos: ['office', 'id'], fn: S.addRole, help: '--title --kind plan|build|lookup|review --write --reports_to --hands_off_to --reviews' },
  'add.skill': { pos: ['id'], fn: S.addSkill, help: '--description' },
  'add.tool': { pos: ['id'], fn: S.addTool },
  'switch': { pos: ['name', 'value'], fn: S.setSwitch, help: '<name> on|off' },
  'task.new': { fn: T.create, help: '--title --assignee --office --goal --done --files --limits --depends T-1,T-2 --priority' },
  'task.list': { fn: () => T.list().map((t) => `${t.id}  ${t.status.padEnd(9)} ${String(t.assignee || '-').padEnd(14)} ${t.title}`) },
  'task.show': { pos: ['id'], fn: (a) => T.get(a.id) },
  'task.assign': { pos: ['id', 'to'], fn: T.assign, help: '--reviewer' },
  'task.handoff': { pos: ['id', 'to'], fn: T.handoff, help: '--did --left --evidence' },
  'task.note': { pos: ['id'], fn: T.addNote, help: '--text' },
  'task.aar': { pos: ['id'], fn: aar, help: '--expected --happened --lesson [--keep --title]' },
  ...Object.fromEntries(T.MOVE_NAMES.map((n) => [`task.${n}`, mv(n)])),
  'gate': { pos: ['id'], fn: T.gate },
  'run': { pos: ['id'], fn: runTask, help: '--dry --budget 3 --worktree false' },
  'memory.add': { pos: ['role'], fn: M.add, help: '--title --text [--source T-1]   (role "_all" = every role)' },
  'memory.list': { pos: ['role'], fn: (a) => M.list(a.role || M.SHARED).map(({ file, ...m }) => m) },
  'memory.use': { pos: ['role', 'slug'], fn: M.use, help: '--task' },
  'memory.retire': { pos: ['role', 'slug'], fn: M.retire, help: '--why' },
  'memory.merge': { pos: ['role'], fn: M.merge, help: '--a slug --b slug --title --text' },
  'memory.stale': { fn: M.stale },
  'improve.propose': { fn: I.propose, help: '--file corp/.. --title --old "exact text" --new "text" [--eval suite] --problem --measure' },
  'improve.list': { fn: () => I.list().map((x) => `${x.id}  ${x.status.padEnd(8)} ${x.guarded ? 'guarded ' : ''}${x.file}  ${x.title}`) },
  'improve.show': { pos: ['id'], fn: (a) => I.get(a.id) },
  'improve.test': { pos: ['id'], fn: I.test },
  'improve.decide': { pos: ['id'], fn: I.decide, help: '--approve | --reject  --note' },
  'improve.apply': { pos: ['id'], fn: I.apply, help: '--unmeasured (the owner only: apply a change that names an eval suite without measuring it)' },
  'improve.revert': { pos: ['id'], fn: I.revert, help: '--why' },
  'improve.suggest': { fn: I.suggest },
  'eval.run': { pos: ['suite'], fn: (a) => runSuite(a.suite || die('eval run needs a suite'), undefined, a.role === true ? undefined : a.role), help: '--role' },
  'ledger.rotate': { fn: (a) => rotate(Number(a.days) || 90), help: '--days 90' },
};
