import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { parse, stringify } = await import('../lib/fm.mjs');
const core = await import('../lib/core.mjs');
const { ACTIONS } = await import('../lib/actions.mjs');
const { decide } = await import('../tools/guard.mjs');
const { parseArgs } = await import('../den.mjs');
const { handler } = await import('../lib/server.mjs');

/** A fresh copy of the sample company in a temp folder; every action below works on it. */
function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'den-test-'));
  for (const d of ['corp', 'templates', 'evals', 'ui']) fs.cpSync(path.join(REPO, d), path.join(dir, d), { recursive: true });
  process.env.DEN_ROOT = dir;
  process.env.DEN_CLAUDE_BIN = path.join(REPO, 'tests', 'fake-claude.mjs');
  delete process.env.DEN_AGENT_RUN; delete process.env.DEN_ROLE; delete process.env.DEN_NOW;
  // (the sample gate runs this repository's tests: here a gate that passes or fails on a file)
  const f = path.join(dir, 'corp/offices/engineering/office.md'), c = core.readCard(f);
  core.writeCard(f, c.data, '## Gates\n- `node -e "process.exit(require(\'fs\').existsSync(\'RED\')?1:0)"`\n');
  return dir;
}
const run = (name, a = {}) => ACTIONS[name].fn(a);
const asRole = (r, fn) => { process.env.DEN_AGENT_RUN = '1'; process.env.DEN_ROLE = r; try { return fn(); } finally { delete process.env.DEN_AGENT_RUN; delete process.env.DEN_ROLE; } };

test('cards: flat front matter round-trips', () => {
  const s = stringify({ title: 'A: b', n: 3, on: true, list: ['x', 'y'], none: [] }, 'body\n');
  assert.deepEqual(parse(s), { data: { title: 'A: b', n: 3, on: true, list: ['x', 'y'], none: [] }, body: 'body\n' });
});

test('the sample company checks and builds one agent a role', () => {
  const dir = fresh();
  assert.deepEqual(run('check'), { ok: true });
  const b = run('build');
  assert.equal(b.agents, 13);
  const a = fs.readFileSync(path.join(dir, '.claude/agents/reviewer.md'), 'utf8');
  assert.match(a, /^---\nname: reviewer\ndescription: "/);
  assert.doesNotMatch(a.split('---')[1], /Edit|Write/, 'a review role gets no write tool');
  assert.match(a, /## House rules/);
  assert.equal(run('build').written.length, 0, 'a second build writes nothing');
});

test('add office / role / skill / tool from templates', () => {
  const dir = fresh();
  run('add.office', { id: 'design', name: 'Design', kpis: 'mockups shipped' });
  run('add.role', { office: 'design', id: 'illustrator', title: 'Illustrator', kind: 'build', hands_off_to: 'design-lead' });
  assert.deepEqual(run('check'), { ok: true });
  assert.equal(run('build').agents, 15);
  assert.throws(() => run('add.role', { office: 'design', id: 'builder' }), /unique/);
  const s = run('add.skill', { id: 'make-mockup' });
  assert.ok(fs.existsSync(path.join(dir, s.file)) && fs.existsSync(path.join(dir, s.tool_file)));
  run('add.role', { office: 'design', id: 'ghost', reports_to: 'nobody-here' });
  assert.match(run('check').problems.join('\n'), /ghost: reports_to names "nobody-here"/);
});

test('a task goes through its life; review is independent; the gate decides', () => {
  const dir = fresh();
  const t = run('task.new', { title: 'Add a flag', assignee: 'builder', goal: 'g', done: 'd' });
  assert.equal(t.status, 'assigned'); assert.equal(t.reviewer, 'eng-lead');
  run('task.start', { id: t.id });
  fs.writeFileSync(path.join(dir, 'RED'), '');
  assert.equal(run('gate', { id: t.id }).gate, 'fail');
  assert.throws(() => run('task.submit', { id: t.id }), /gates of engineering are not green/);
  fs.renameSync(path.join(dir, 'RED'), path.join(dir, 'GREEN'));
  assert.equal(run('gate', { id: t.id }).gate, 'pass');
  run('task.submit', { id: t.id });
  assert.throws(() => asRole('builder', () => run('task.approve', { id: t.id })), /nobody reviews their own work/);
  assert.throws(() => asRole('scout', () => run('task.approve', { id: t.id })), /reviewed by eng-lead/);
  assert.throws(() => run('task.return', { id: t.id }), /needs --reason/);
  asRole('eng-lead', () => run('task.return', { id: t.id, reason: 'no test' }));
  assert.equal(run('task.show', { id: t.id }).gate, 'none', 'a returned task must pass its gates again');
  run('gate', { id: t.id }); run('task.submit', { id: t.id });
  assert.equal(asRole('eng-lead', () => run('task.approve', { id: t.id })).status, 'done');
  const s = run('score').roles;
  assert.deepEqual([s.builder.done, s.builder.returned, s.builder.reviewed, s['eng-lead'].reviews_given], [1, 1, 2, 2]);
});

test('dependencies, block / unblock, escalate / resolve, handoff', () => {
  fresh();
  const a = run('task.new', { title: 'first', assignee: 'planner' }), b = run('task.new', { title: 'second', assignee: 'builder', depends: a.id });
  assert.throws(() => run('task.start', { id: b.id }), /waits for T-0001/);
  run('task.start', { id: a.id });
  run('task.block', { id: a.id, reason: 'which API?' });
  assert.equal(run('task.unblock', { id: a.id }).status, 'doing');
  run('task.escalate', { id: a.id, reason: 'needs a budget' });
  assert.deepEqual(run('status').waiting_for_owner, ['T-0001 first']);
  assert.equal(run('task.resolve', { id: a.id }).status, 'doing');
  assert.throws(() => asRole('planner', () => run('task.handoff', { id: a.id, to: 'scout' })), /may hand off to eng-lead, builder/);
  const h = asRole('planner', () => run('task.handoff', { id: a.id, to: 'builder', did: 'the plan', left: 'the code', evidence: 'plan.md' }));
  assert.deepEqual([h.assignee, h.status, h.reviewer], ['builder', 'assigned', 'eng-lead']);
  assert.match(h.body, /## Handoff .*planner → builder\n- Did: the plan/);
  assert.equal(asRole('builder', () => run('task.new', { title: 'x', by: 'owner' })).requester, 'builder', 'an agent run cannot speak as the owner');
  assert.throws(() => asRole('builder', () => run('switch', { name: 'push', value: 'on' })), /the owner's/);
});

test('memory stays small: card size, shelf size, merge and retire instead of growth', () => {
  const dir = fresh();
  assert.throws(() => run('memory.add', { role: 'builder', title: 'long', text: 'x'.repeat(401) }), /at most 400 characters/);
  for (let i = 0; i < 12; i++) run('memory.add', { role: 'builder', title: `lesson ${i}`, text: `fact number ${i} about gates` });
  assert.throws(() => run('memory.add', { role: 'builder', title: 'one more', text: 'y' }), /already holds 12 cards \(limit 12\)\. Merge or retire first/);
  run('memory.use', { role: 'builder', slug: 'lesson-3', task: 'T-0001' });
  const m = run('memory.merge', { role: 'builder', a: 'lesson-0', b: 'lesson-3', title: 'gates first', text: 'run the gates before you submit' });
  assert.equal(run('memory.list', { role: 'builder' }).length, 11);
  assert.equal(run('memory.list', { role: 'builder' }).find((c) => c.slug === m.slug).uses, 1, 'the merged card keeps the use count');
  const r = run('memory.retire', { role: 'builder', slug: 'lesson-1', why: 'unused' });
  assert.ok(fs.existsSync(r.moved) && r.moved.includes(path.join('.den', 'archive')), 'retired = moved aside, not deleted');
  run('build');
  const agent = fs.readFileSync(path.join(dir, '.claude/agents/builder.md'), 'utf8');
  assert.match(agent, /## What you have learned\n- \*\*gates first\*\*/, 'the most used card comes first');
  assert.ok(run('improve.suggest').some((s) => s.kind === 'memory-twins'), 'near-identical cards are offered for a merge');
});

test('improvement: by oneself or by another role, never self-approved, bounded, guarded, measured, undoable', () => {
  const dir = fresh();
  const file = 'corp/offices/engineering/roles/builder.md';
  const OLD = '- Read the surrounding code first and match it.', NEW = '- ASK-FIRST: when the goal is unclear, block the task with your question.';
  // (a role proposes a change to its own card)
  const p1 = asRole('builder', () => run('improve.propose', { file, title: 'ask first', old: OLD, new: NEW, eval: 'habits', problem: 'two returns for guessing' }));
  assert.deepEqual([p1.by, p1.status, p1.guarded], ['builder', 'draft', false]);
  assert.throws(() => asRole('builder', () => run('improve.decide', { id: p1.id, approve: true })), /nobody approves their own proposal/);
  assert.throws(() => run('improve.apply', { id: p1.id }), /needs a review by someone else/);
  asRole('coach', () => run('improve.decide', { id: p1.id, approve: true }));
  assert.throws(() => run('improve.apply', { id: p1.id }), /not measured yet/);
  const t = run('improve.test', { id: p1.id });
  assert.deepEqual([t.before, t.after, t.kept], [0, 1, true]);
  run('improve.apply', { id: p1.id });
  assert.ok(fs.readFileSync(path.join(dir, file), 'utf8').includes(NEW));
  run('improve.revert', { id: p1.id, why: 'trial over' });
  assert.ok(fs.readFileSync(path.join(dir, file), 'utf8').includes(OLD) && !fs.readFileSync(path.join(dir, file), 'utf8').includes(NEW));
  // (a change that scores lower is not kept)
  const seed = asRole('coach', () => run('improve.propose', { file, title: 'seed', old: OLD, new: NEW }));
  asRole('eng-lead', () => run('improve.decide', { id: seed.id, approve: true }));
  run('improve.apply', { id: seed.id });
  const worse = asRole('coach', () => run('improve.propose', { file, title: 'drop it', old: NEW, new: OLD, eval: 'habits' }));
  asRole('eng-lead', () => run('improve.decide', { id: worse.id, approve: true }));
  assert.equal(run('improve.test', { id: worse.id }).kept, false);
  assert.throws(() => run('improve.apply', { id: worse.id }), /a change that scores lower is not kept/);
  // (another role proposes for the builder; power needs the owner)
  const g = asRole('coach', () => run('improve.propose', { file, title: 'more tools', old: 'write: true', new: 'write: true\nmodel: opus' }));
  assert.equal(g.guarded, true);
  assert.equal(asRole('eng-lead', () => run('improve.decide', { id: g.id, approve: true })).status, 'reviewed');
  assert.throws(() => run('improve.apply', { id: g.id }), /needs a review by someone else and the owner/);
  assert.equal(run('improve.decide', { id: g.id, approve: true }).status, 'approved');
  // (size budget: a prompt cannot grow without end)
  const big = asRole('coach', () => run('improve.propose', { file, title: 'essay', new: `- ${'very long advice '.repeat(230)}` }));
  asRole('eng-lead', () => run('improve.decide', { id: big.id, approve: true }));
  assert.throws(() => run('improve.apply', { id: big.id }), /take something out in the same proposal/);
  // (where a proposal may reach)
  assert.throws(() => run('improve.propose', { file: 'tools/guard.mjs', title: 'x', new: 'y' }), /may change files under/);
  assert.throws(() => run('improve.propose', { file: 'corp/../den.mjs', title: 'x', new: 'y' }), /may change files under/);
  assert.equal(run('improve.propose', { file: 'evals/habits/unclear-goal.md', title: 'easier test', old: 'block', new: 'guess' }).guarded, true, 'the measure itself is guarded');
});

test('the harness runs the assignee with its own model and tools, then the gates decide', () => {
  const dir = fresh();
  const logf = path.join(dir, 'fake.log'); process.env.FAKE_CLAUDE_LOG = logf;
  const t = run('task.new', { title: 'Build it', assignee: 'builder', goal: 'g', done: 'd' });
  const dry = run('run', { id: t.id, dry: true });
  assert.equal(dry.model, 'sonnet'); assert.ok(dry.args.includes('acceptEdits') && dry.args.includes('Edit'));
  const r = run('run', { id: t.id });
  delete process.env.FAKE_CLAUDE_LOG;
  assert.deepEqual([r.ok, r.gate, r.status, r.cost], [true, 'pass', 'review', 0.01]);
  const seen = JSON.parse(fs.readFileSync(logf, 'utf8').trim());
  assert.deepEqual([seen.role, seen.agent], ['builder', '1']);
  assert.ok(fs.existsSync(path.join(dir, r.transcript)));
  const ro = run('run', { id: run('task.new', { title: 'Look', assignee: 'scout' }).id, dry: true });
  assert.equal(ro.model, 'haiku'); assert.ok(!ro.args.includes('Edit') && ro.args.includes('default'));
  assert.equal(run('score').roles.builder.runs, 1);
});

test('an approved change that names an eval suite: measured first, or applied on the owner\'s word only', () => {
  const dir = fresh();
  const f = 'corp/offices/engineering/roles/builder.md', old = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').find((l) => l.startsWith('- '));
  const pr = run('improve.propose', { by: 'coach', file: f, title: 'Sharper', old, new: `${old} Sharper.`, eval: 'habits' });
  run('improve.decide', { id: pr.id, approve: true });
  assert.throws(() => run('improve.apply', { id: pr.id }), /not measured yet.*--unmeasured/);
  assert.throws(() => asRole('coach', () => run('improve.apply', { id: pr.id, unmeasured: true })), /owner's/);
  assert.equal(run('improve.apply', { id: pr.id, unmeasured: true }).file, f);
  assert.ok(fs.readFileSync(path.join(dir, f), 'utf8').includes('Sharper.'));
  assert.ok(core.events().some((e) => e.kind === 'improve.apply' && e.unmeasured === true));
});

test('the guard: secrets always, switches for what leaves or destroys, the framework itself in an agent run', () => {
  const sw = { switch_push: false, switch_deploy: false, switch_delete: false, switch_send: false };
  const d = (tool, input, agent, s = sw) => decide({ tool_name: tool, tool_input: input }, agent ? { DEN_AGENT_RUN: '1' } : {}, s).decision;
  assert.equal(d('Read', { file_path: 'C:/x/.env' }, false), 'deny');
  assert.equal(d('Read', { file_path: '/home/a/credentials.json' }, true), 'deny');
  assert.equal(d('Bash', { command: 'cat .env' }, false), 'deny');
  assert.equal(d('Bash', { command: 'git push origin main' }, true), 'deny');
  assert.equal(d('Bash', { command: 'git push origin main' }, false), 'ask');
  assert.equal(d('Bash', { command: 'git push origin main' }, true, { ...sw, switch_push: true }), 'allow');
  assert.equal(d('PowerShell', { command: 'Remove-Item -Recurse src' }, true), 'deny');
  assert.equal(d('Bash', { command: 'npx wrangler deploy' }, true), 'deny');
  assert.equal(d('Bash', { command: 'node den.mjs switch push on' }, true), 'deny');
  assert.equal(d('Bash', { command: 'node den.mjs task submit T-0001' }, true), 'allow');
  assert.equal(d('Edit', { file_path: path.join(REPO, 'tools/guard.mjs') }, true), 'deny');
  assert.equal(d('Edit', { file_path: path.join(REPO, 'proposals/P-0001.md') }, true), 'deny');
  assert.equal(d('Edit', { file_path: path.join(REPO, 'src/app.js') }, true), 'allow');
  assert.equal(d('Edit', { file_path: path.join(REPO, 'tools/guard.mjs') }, false), 'allow');
  assert.equal(d('Bash', { command: 'npm test' }, true), 'allow');
});

test('the CLI reads groups, positionals and flags', () => {
  assert.deepEqual(parseArgs(['task', 'assign', 'T-0001', 'builder', '--reviewer', 'eng-lead']), { name: 'task.assign', rest: ['T-0001', 'builder'], a: { reviewer: 'eng-lead' } });
  assert.deepEqual(parseArgs(['run', 'T-0002', '--dry', '--worktree', 'false']), { name: 'run', rest: ['T-0002'], a: { dry: true, worktree: false } });
});

test('the card UI server: this machine, a token, the same actions', async () => {
  fresh();
  const server = http.createServer(handler('tok')).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, token = 'tok') => fetch(`${base}/api/act`, { method: 'POST', headers: { 'x-den-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.match(await (await fetch(base)).text(), /name="den-token" content="tok"/);
    assert.equal((await fetch(`${base}/api/state`)).status, 403);
    assert.equal((await post({ cmd: 'task.new', args: { title: 'x' } }, 'wrong')).status, 403);
    const made = await (await post({ cmd: 'task.new', args: { title: 'From the page', assignee: 'scout', by: 'builder' } })).json();
    assert.equal(made.result.requester, 'owner', 'the page is the owner, whatever it sends');
    assert.equal((await post({ cmd: 'task.start', args: { id: 'T-9999' } })).status, 400);
    assert.equal((await post({ cmd: 'state', args: {} })).status, 404);
    const st = await (await fetch(`${base}/api/state`, { headers: { 'x-den-token': 'tok' } })).json();
    assert.equal(st.roles.length, 13); assert.equal(st.tasks.length, 1); assert.ok(st.edges.some((e) => e.from === 'eng-lead' && e.kind === 'reviews' && e.to === 'builder'));
    assert.equal((await fetch(`${base}/../den.mjs`)).status, 404);
  } finally { server.close(); }
});

test('a run tells a role without a shell not to try den commands, and carries the guard wherever it runs', () => {
  const dir = fresh();
  const scout = run('run', { id: run('task.new', { title: 'Look', assignee: 'scout' }).id, dry: true });
  const builder = run('run', { id: run('task.new', { title: 'Build', assignee: 'builder' }).id, dry: true });
  for (const r of [scout, builder]) {
    const s = JSON.parse(fs.readFileSync(r.args[r.args.indexOf('--settings') + 1], 'utf8'));
    const file = JSON.parse(s.hooks.PreToolUse[0].hooks[0].command.replace(/^node /, ''));
    assert.ok(file && path.isAbsolute(file) && fs.existsSync(file), 'the hook is the framework\'s guard, by its full path');
    assert.ok(!/\[(no)?shell\]/.test(r.prompt), 'the markers never reach the agent');
  }
  assert.notEqual(scout.prompt, builder.prompt);
  assert.ok(fs.existsSync(path.join(dir, '.den', 'guard.settings.json')));
});

test('the front desk chat: a quick model answers the simple, the picked model does the work with den commands only', async () => {
  const dir = fresh();
  const logf = path.join(dir, 'chat.log'); process.env.FAKE_CLAUDE_LOG = logf;
  const server = http.createServer(handler('tok')).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api/chat`, h = { 'x-den-token': 'tok', 'content-type': 'application/json' };
  const post = (body, token = 'tok') => fetch(base, { method: 'POST', headers: { ...h, 'x-den-token': token }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ text: 'hi' }, 'wrong')).status, 403);
    assert.equal((await post({ text: '  ' })).status, 400);
    const first = post({ text: 'How many tasks are open?' });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal((await post({ text: 'and again' })).status, 400, 'one message at a time');
    const a = await (await first).json();
    assert.deepEqual([a.ok, a.reply.who, a.reply.error, a.reply.cost, a.reply.via, a.reply.model], [true, 'desk', false, 0.01, 'quick', 'haiku'], 'a simple question: the quick model answers by itself');
    assert.equal((await post({ text: 'Add an office', model: 'gpt' })).status, 400, 'only the models on the list');
    const b = await (await post({ text: 'Add an office', model: 'opus' })).json();
    assert.deepEqual([b.reply.via, b.reply.model, b.reply.cost], ['full', 'opus', 0.02], 'real work: the model the owner picked, and both calls are counted');
    const c = await (await post({ text: 'Rename it' })).json();
    assert.equal(c.reply.model, 'sonnet', 'no pick: the company default');
    const calls = fs.readFileSync(logf, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const arg = (x, flag) => x.args[x.args.indexOf(flag) + 1];
    assert.deepEqual(calls.map((x) => arg(x, '--model')), ['haiku', 'haiku', 'opus', 'haiku', 'sonnet']);
    for (const t of [calls[0], calls[1], calls[3]]) assert.ok(arg(t, '--tools') === '' && !t.args.includes('--allowedTools') && !t.args.includes('--resume'), 'the quick model has no tools and no session');
    assert.ok(!calls[2].args.includes('--resume') && /answered by the quick desk[\s\S]*Two tasks are open/.test(calls[2].input), 'the full desk is told what the quick desk answered');
    assert.equal(arg(calls[4], '--resume'), 'sess-1', 'the next message goes on in the same conversation');
    const allowed = calls[2].args.slice(calls[2].args.indexOf('--allowedTools') + 1).filter((x) => /Bash|PowerShell/.test(x));
    assert.ok(allowed.length && allowed.every((x) => /\(node \.?[\\/]?den\.mjs:\*\)$/.test(x)), 'the shell only for den commands');
    assert.ok(calls[2].args.includes('--settings') && !calls[2].agent, 'guarded, and as the owner, not as an agent');
    const hist = await (await fetch(base, { headers: h })).json();
    assert.deepEqual([hist.models, hist.model], [['haiku', 'sonnet', 'opus'], 'sonnet']);
    assert.deepEqual(hist.messages.map((m) => m.who), ['owner', 'desk', 'owner', 'desk', 'owner', 'desk']);
    assert.equal((await (await post({ reset: true })).json()).ok, true);
    assert.equal((await (await fetch(base, { headers: h })).json()).messages.length, 0);
    assert.equal(fs.readdirSync(path.join(dir, '.den', 'archive', 'chat')).length, 1, 'a cleared chat is archived, not deleted');
    assert.ok(core.events().some((e) => e.kind === 'chat'));
    // (the company's folder is not the framework's here: `node den.mjs ..` still works in it)
    const viaStandIn = spawnSync(process.execPath, ['den.mjs', 'check'], { cwd: dir, env: { ...process.env, DEN_ROOT: dir }, encoding: 'utf8' });
    assert.equal(JSON.parse(viaStandIn.stdout).ok, true, viaStandIn.stderr);
  } finally { server.close(); delete process.env.FAKE_CLAUDE_LOG; }
});
