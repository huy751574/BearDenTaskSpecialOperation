// The card UI. It shows the state the server reads from the files and sends the same actions the `den` command runs.
const TOKEN = document.querySelector('meta[name="den-token"]').content;
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TABS = ['Overview', 'Offices', 'Agents', 'Tasks', 'Relations', 'Improve', 'Timeline'];
const EDGE = { reports_to: '#5b7fd1', hands_off_to: '#2d9a5f', reviews: '#c9632b', serves: '#9a62c4', escalates_to: '#c23a52' };
const NEXT = { inbox: ['assign', 'escalate', 'cancel'], assigned: ['start', 'run', 'assign', 'handoff', 'block', 'escalate', 'cancel'], doing: ['gate', 'submit', 'run', 'handoff', 'block', 'escalate', 'cancel'], review: ['approve', 'return', 'block', 'escalate'], blocked: ['unblock', 'handoff', 'escalate', 'cancel'], escalated: ['resolve', 'cancel'], done: ['aar', 'reopen'], cancelled: ['reopen'] };
let S = null, tab = location.hash.slice(1) || 'Overview', hot = null;

const say = (t, bad) => { const m = $('#msg'); m.textContent = t; m.className = bad ? 'bad' : ''; };
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'x-den-token': TOKEN, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
let last = '';
async function load(force) {
  const next = await api('/api/state'), sig = JSON.stringify(next);
  if (!force && sig === last) return; // (nothing changed: keep the page, its scroll and its focus as they are)
  last = sig; S = next; $('#co').textContent = S.company.name; render();
}
async function act(cmd, args, done) {
  try { const r = await api('/api/act', { cmd, args }); say(r.started ? `${cmd} started: it runs on its own, watch the Timeline` : `${cmd}: done`); await load(true); if (done) done(r.result); }
  catch (e) { say(e.message, true); }
}

/** A small form in a dialog. fields: [{ k, label, type?: 'text'|'area'|'select', options?, value?, need? }] */
function ask(title, fields, okLabel = 'OK') {
  return new Promise((resolve) => {
    const f = $('#dlgf');
    f.innerHTML = `<h3>${esc(title)}</h3>` + fields.map((x) => `<label for="f_${x.k}">${esc(x.label)}${x.need ? ' *' : ''}</label>` + (x.type === 'select'
      ? `<select id="f_${x.k}">${x.options.map((o) => `<option${o === x.value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : x.type === 'area' ? `<textarea id="f_${x.k}">${esc(x.value || '')}</textarea>` : `<input id="f_${x.k}" value="${esc(x.value || '')}">`)).join('')
      + `<div class="row"><button class="btn go" value="ok">${esc(okLabel)}</button><button class="btn" value="cancel" formnovalidate>Cancel</button></div>`;
    const d = $('#dlg');
    d.onclose = () => {
      if (d.returnValue !== 'ok') return resolve(null);
      const out = {};
      for (const x of fields) { const v = $(`#f_${x.k}`).value.trim(); if (x.need && !v) { say(`${x.label} is needed`, true); return resolve(null); } if (v) out[x.k] = v; }
      resolve(out);
    };
    d.showModal();
  });
}
function show(title, html) { $('#dlgf').innerHTML = `<h3>${esc(title)}</h3>${html}<div class="row"><button class="btn" value="cancel">Close</button></div>`; $('#dlg').onclose = null; $('#dlg').showModal(); }

const roleIds = () => S.roles.map((r) => r.id);
const chips = (a, cls = '') => (a || []).map((x) => `<span class="chip ${cls}">${esc(x)}</span>`).join('');
const btn = (label, act_, data = {}, cls = '') => `<button class="btn ${cls}" data-act="${act_}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${esc(label)}</button>`;
const bar = (n, max) => `<div class="bar ${n >= max ? 'full' : ''}"><i style="width:${Math.min(100, Math.round((n / max) * 100))}%"></i></div>`;
const score = (s) => (s && Object.keys(s).length ? `<p class="small mute">done ${s.done || 0} · returned ${s.returned || 0} · blocked ${s.blocked || 0} · runs ${s.runs || 0} · $${s.cost || 0}</p>` : '<p class="small mute">no record yet</p>');

const V = {
  Overview() {
    const c = S.company, need = [
      ...S.tasks.filter((t) => t.status === 'escalated').map((t) => `<li>${btn(t.id, 'task', { id: t.id })} escalated: ${esc(t.title)}</li>`),
      ...S.proposals.filter((p) => p.guarded && ['draft', 'tested', 'reviewed'].includes(p.status)).map((p) => `<li>${btn(p.id, 'prop', { id: p.id })} guarded proposal: ${esc(p.title)}</li>`),
      ...S.problems.map((p) => `<li class="chip bad">${esc(p)}</li>`)];
    return `<div class="grid">
      <section class="card"><h3>${esc(c.name)}</h3><p>${esc(c.mission)}</p><pre>${esc(c.goals)}</pre></section>
      <section class="card"><h3>Needs you</h3>${need.length ? `<ul>${need.join('')}</ul>` : '<p class="mute">Nothing waits for the owner.</p>'}</section>
      <section class="card"><h3>Owner's switches</h3><p class="small mute">Off: the guard refuses the action in an agent run.</p>${Object.entries(c.switches).map(([k, v]) => `<div class="row"><span class="chip ${v ? 'warn' : ''}">${esc(k.replace('switch_', ''))}: ${v ? 'ON' : 'off'}</span>${btn(v ? 'Turn off' : 'Turn on', 'switch', { name: k, value: v ? 'off' : 'on' })}</div>`).join('')}</section>
      <section class="card"><h3>Limits</h3><dl class="kv">${Object.entries(c.limits).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>
      <section class="card"><h3>Worth a look (${S.suggestions.length})</h3>${S.suggestions.slice(0, 8).map((s) => `<p><span class="chip">${esc(s.kind)}</span> <b>${esc(s.target)}</b>: ${esc(s.why)}<br><span class="small mute">${esc(s.try)}</span></p>`).join('') || '<p class="mute">The records show nothing to fix.</p>'}</section>
    </div>`;
  },
  Offices() {
    return `<div class="row">${btn('+ Office', 'addOffice', {}, 'go')}</div><div class="grid" style="margin-top:10px">${S.offices.map((o) => `<section class="card"><h3>${esc(o.name)} <span class="mute small">${esc(o.id)}</span></h3><p>${esc(o.mission)}</p>
      <p class="small mute">Lead</p>${chips([o.lead], 'ok')}<p class="small mute">Members</p>${chips(S.roles.filter((r) => r.office === o.id).map((r) => r.id))}
      <p class="small mute">KPIs</p>${chips(o.kpis) || '<span class="mute small">none</span>'}<p class="small mute">Gates</p>${o.gates.length ? chips(o.gates) : '<span class="chip warn">no gate</span>'}
      ${score(o.score)}<p class="small mute">open tasks: ${S.tasks.filter((t) => t.office === o.id && !['done', 'cancelled'].includes(t.status)).length}</p>
      <div class="row">${btn('+ Role', 'addRole', { office: o.id })}${btn('+ Task', 'newTask', { office: o.id })}</div></section>`).join('')}</div>`;
  },
  Agents() {
    return `<div class="grid">${S.roles.map((r) => `<section class="card"><h3>${esc(r.title)} <span class="mute small">${esc(r.id)}</span></h3>
      <p>${chips([r.office, r.kind, r.model])}${r.write ? '<span class="chip warn">writes</span>' : '<span class="chip">read-only</span>'}</p><p class="small">${esc(r.when)}</p>
      <dl class="kv"><dt>tools</dt><dd>${esc(r.tools.join(', '))}</dd>${r.skills.length ? `<dt>skills</dt><dd>${esc(r.skills.join(', '))}</dd>` : ''}
      ${Object.entries(r.relations).filter(([, v]) => v.length).map(([k, v]) => `<dt>${esc(k.replace(/_/g, ' '))}</dt><dd>${esc(v.join(', '))}</dd>`).join('')}</dl>
      <p class="small mute">prompt ${r.body_chars}/${S.caps.role_max_chars} characters</p>${bar(r.body_chars, S.caps.role_max_chars)}
      <p class="small mute">memory ${r.memory}/${S.caps.cards} cards</p>${bar(r.memory, S.caps.cards)}${score(r.score)}
      <p>${r.tasks.map((id) => btn(id, 'task', { id })).join(' ') || '<span class="mute small">no open task</span>'}</p>
      <div class="row">${btn('+ Task', 'newTask', { assignee: r.id })}${btn('+ Memory', 'memAdd', { role: r.id })}${btn('Propose change', 'propose', { role: r.id, office: r.office })}</div></section>`).join('')}</div>`;
  },
  Tasks() {
    const cols = ['inbox', 'assigned', 'doing', 'review', 'blocked', 'escalated', 'done'];
    return `<div class="row">${btn('+ Task', 'newTask', {}, 'go')}</div><div class="board" style="margin-top:10px">${cols.map((c) => { const ts = S.tasks.filter((t) => t.status === c); return `<div class="col"><h3>${c} <span class="mute small">${ts.length}</span></h3>${ts.map((t) => `<div class="card click" data-act="task" data-id="${esc(t.id)}"><b>${esc(t.id)}</b> ${esc(t.title)}<br>${chips([t.assignee || 'unassigned'])}${t.gate !== 'none' ? `<span class="chip ${t.gate === 'pass' ? 'ok' : 'bad'}">gate ${esc(t.gate)}</span>` : ''}${t.returns ? `<span class="chip warn">returned ${t.returns}</span>` : ''}${t.priority !== 'normal' ? chips([t.priority], 'warn') : ''}</div>`).join('')}</div>`; }).join('')}</div>`;
  },
  Relations() {
    const W = 190, H = 34, GX = 60, GY = 14, pos = {}; let maxY = 0;
    const cols = S.offices.map((o, i) => { const rs = S.roles.filter((r) => r.office === o.id); rs.forEach((r, j) => { pos[r.id] = { x: 20 + i * (W + GX), y: 46 + j * (H + GY) }; }); maxY = Math.max(maxY, rs.length); return o; });
    const width = 40 + cols.length * (W + GX), height = 70 + maxY * (H + GY);
    const paths = S.edges.filter((e) => pos[e.from] && pos[e.to]).map((e) => { const a = pos[e.from], b = pos[e.to], same = a.x === b.x, x1 = a.x + (b.x >= a.x ? W : 0), x2 = b.x + (b.x > a.x ? 0 : W), y1 = a.y + H / 2, y2 = b.y + H / 2, bend = same ? 34 : (x2 - x1) / 2;
      return `<path class="${hot && e.from !== hot && e.to !== hot ? 'dim' : ''}" stroke="${EDGE[e.kind]}" d="M${x1},${y1} C${x1 + (same ? bend : bend)},${y1} ${x2 + (same ? bend : -bend)},${y2} ${x2},${y2}"><title>${esc(e.from)} ${esc(e.kind.replace(/_/g, ' '))} ${esc(e.to)}</title></path>`; }).join('');
    const nodes = S.roles.map((r) => `<g data-act="hot" data-id="${esc(r.id)}" style="cursor:pointer"><rect class="${hot === r.id ? 'hot' : ''}" x="${pos[r.id].x}" y="${pos[r.id].y}" width="${W}" height="${H}" rx="7"/><text x="${pos[r.id].x + 10}" y="${pos[r.id].y + 21}">${esc(r.id)}</text></g>`).join('');
    const owner = S.edges.filter((e) => e.to === 'owner').map((e) => `${e.from} ${e.kind.replace(/_/g, ' ')} owner`);
    return `<p class="legend small">${Object.entries(EDGE).map(([k, c]) => `<span><i style="background:${c}"></i>${esc(k.replace(/_/g, ' '))}</span>`).join('')} <span class="mute">click a card to isolate its relations</span></p>
      <svg class="rel" viewBox="0 0 ${width} ${height}" role="img" aria-label="Relations between roles">${cols.map((o, i) => `<text class="off" x="${20 + i * (W + GX)}" y="26">${esc(o.name)}</text>`).join('')}${paths}${nodes}</svg>
      <p class="small mute">To the owner: ${esc(owner.join(' · ') || 'none')}</p>
      <table><tr><th>from</th><th>relation</th><th>to</th></tr>${S.edges.filter((e) => !hot || e.from === hot || e.to === hot).map((e) => `<tr><td>${esc(e.from)}</td><td><span class="chip">${esc(e.kind.replace(/_/g, ' '))}</span></td><td>${esc(e.to)}</td></tr>`).join('')}</table>`;
  },
  Improve() {
    const open = (p) => !['applied', 'rejected', 'reverted'].includes(p.status);
    const prop = (p) => `<section class="card"><h3>${esc(p.id)} ${esc(p.title)}</h3><p>${chips([p.status], p.status === 'applied' ? 'ok' : p.status === 'rejected' ? 'bad' : '')}${p.guarded ? '<span class="chip warn">guarded: owner decides</span>' : ''}</p>
      <dl class="kv"><dt>file</dt><dd>${esc(p.file)}</dd><dt>by</dt><dd>${esc(p.by)}</dd><dt>reviewed by</dt><dd>${esc(p.reviewed_by || '-')}</dd><dt>size</dt><dd>${esc(p.size_before)} → ${esc(p.size_after)} (${p.size_after - p.size_before >= 0 ? '+' : ''}${p.size_after - p.size_before})</dd>
      ${p.eval ? `<dt>eval ${esc(p.eval)}</dt><dd>${p.score_after === undefined ? 'not measured' : `${p.score_before} → ${p.score_after}`}</dd>` : ''}</dl>
      <div class="row">${btn('Read', 'prop', { id: p.id })}${open(p) ? `${p.eval ? btn('Measure', 'ptest', { id: p.id }) : ''}${btn('Approve', 'pdecide', { id: p.id, d: 'approve' }, 'go')}${btn('Reject', 'pdecide', { id: p.id, d: 'reject' }, 'no')}${p.status === 'approved' ? btn('Apply', 'papply', { id: p.id }, 'go') : ''}` : ''}${p.status === 'applied' ? btn('Revert', 'prevert', { id: p.id }, 'no') : ''}</div></section>`;
    const shelves = [...new Set(S.memory.map((m) => m.role))];
    return `<h2>Proposals</h2><div class="grid">${S.proposals.slice().reverse().map(prop).join('') || '<p class="mute">No proposal yet. A role proposes a change for itself or for another role; someone else reviews it.</p>'}</div>
      <h2>Memory shelves <span class="mute small">at most ${S.caps.cards} cards a role, ${S.caps.card} characters a card</span></h2><div class="grid">${shelves.map((r) => { const cs = S.memory.filter((m) => m.role === r); return `<section class="card"><h3>${esc(r === '_all' ? 'everyone' : r)} <span class="mute small">${cs.length}/${S.caps.cards}</span></h3>${bar(cs.length, S.caps.cards)}${cs.map((m) => `<p><b>${esc(m.title)}</b> <span class="chip">used ${m.uses || 0}</span><br><span class="small">${esc(m.text)}</span><br><span class="small mute">${esc(m.source || '')} by ${esc(m.by || '')}</span> ${btn('Retire', 'memRetire', { role: r, slug: m.slug })}</p>`).join('')}</section>`; }).join('') || '<p class="mute">No memory card yet.</p>'}</div>
      <h2>Worth a look</h2><table><tr><th>signal</th><th>target</th><th>why</th><th>try</th></tr>${S.suggestions.map((s) => `<tr><td><span class="chip">${esc(s.kind)}</span></td><td>${esc(s.target)}</td><td>${esc(s.why)}</td><td class="small">${esc(s.try)}</td></tr>`).join('')}</table>`;
  },
  Timeline() {
    return `<table><tr><th>when</th><th>event</th><th>who</th><th>what</th></tr>${S.events.map((e) => { const { at, kind, by, role, ...rest } = e; return `<tr><td class="t">${esc(at.slice(0, 16).replace('T', ' '))}</td><td><span class="chip">${esc(kind)}</span></td><td>${esc(by || role || '')}</td><td class="small">${esc(Object.entries(rest).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' · '))}</td></tr>`; }).join('')}</table>`;
  },
};

function render() {
  $('#tabs').innerHTML = TABS.map((t) => `<button data-tab="${t}" aria-current="${t === tab}">${t}</button>`).join('');
  $('#view').innerHTML = (V[tab] || V.Overview)();
}

function taskDialog(id) {
  const t = S.tasks.find((x) => x.id === id); if (!t) return;
  show(`${t.id} ${t.title}`, `<p>${chips([t.status, t.office, `assignee: ${t.assignee || '-'}`, `reviewer: ${t.reviewer || '-'}`, `gate: ${t.gate}`])}</p><pre>${esc(t.body)}</pre>
    <div class="row">${(NEXT[t.status] || []).map((m) => btn(m, 'move', { id: t.id, move: m }, ['approve', 'submit', 'start', 'resolve', 'unblock'].includes(m) ? 'go' : ['cancel', 'return', 'block'].includes(m) ? 'no' : '')).join('')}${btn('note', 'move', { id: t.id, move: 'note' })}</div>`);
}

const H = {
  task: (d) => taskDialog(d.id),
  hot: (d) => { hot = hot === d.id ? null : d.id; render(); },
  switch: (d) => { if (d.value === 'off' || confirm(`Turn ${d.name} ON? Agents will then be allowed to do it.`)) act('switch', { name: d.name, value: d.value }); },
  async newTask(d) {
    const v = await ask('New task', [{ k: 'title', label: 'Title', need: true }, { k: 'assignee', label: 'Assignee (empty = inbox)', type: 'select', options: ['', ...roleIds()], value: d.assignee || '' },
      { k: 'goal', label: 'Goal', type: 'area', need: true }, { k: 'done', label: 'Done looks like', type: 'area', need: true }, { k: 'files', label: 'Files and places' }, { k: 'limits', label: 'Limits' },
      { k: 'priority', label: 'Priority', type: 'select', options: ['normal', 'high', 'low'], value: 'normal' }, { k: 'depends', label: 'Depends on (T-0001, T-0002)' }], 'Create');
    if (v) act('task.new', { ...v, office: v.assignee ? undefined : d.office });
  },
  async move(d) {
    const id = d.id, m = d.move; $('#dlg').close();
    if (m === 'assign' || m === 'handoff') { const v = await ask(`${m} ${id}`, [{ k: 'to', label: 'To', type: 'select', options: roleIds() }, ...(m === 'handoff' ? [{ k: 'did', label: 'Did' }, { k: 'left', label: 'Left to do' }, { k: 'evidence', label: 'Evidence' }] : [])]); if (v) act(`task.${m}`, { id, ...v }); }
    else if (['block', 'escalate', 'return'].includes(m)) { const v = await ask(`${m} ${id}`, [{ k: 'reason', label: 'Reason', type: 'area', need: true }]); if (v) act(`task.${m}`, { id, ...v }); }
    else if (m === 'note') { const v = await ask(`Note on ${id}`, [{ k: 'text', label: 'Note', type: 'area', need: true }]); if (v) act('task.note', { id, ...v }); }
    else if (m === 'aar') { const v = await ask(`After-action ${id}`, [{ k: 'expected', label: 'Expected' }, { k: 'happened', label: 'Happened' }, { k: 'lesson', label: 'Lesson (one fact and why)', type: 'area', need: true }, { k: 'keep', label: 'Keep as a memory card', type: 'select', options: ['no', 'yes'], value: 'no' }]); if (v) act('task.aar', { id, ...v, keep: v.keep === 'yes' }); }
    else if (m === 'gate') act('gate', { id }, (r) => show(`Gates of ${id}: ${r.gate}`, r.results.map((x) => `<p><span class="chip ${x.ok ? 'ok' : 'bad'}">${x.ok ? 'ok' : 'failed'}</span> ${esc(x.cmd)}</p><pre>${esc(x.tail)}</pre>`).join('') || '<p class="mute">This office has no gate.</p>'));
    else if (m === 'run') { if (confirm(`Run the agent on ${id}? It calls Claude Code and spends money (budget in the company card).`)) act('run', { id }); }
    else act(`task.${m}`, { id });
  },
  async addOffice() { const v = await ask('New office', [{ k: 'id', label: 'Id (letters, dashes)', need: true }, { k: 'name', label: 'Name', need: true }, { k: 'mission', label: 'Mission', type: 'area' }, { k: 'kpis', label: 'KPIs (comma separated)' }], 'Create'); if (v) act('add.office', v, () => act('build', {})); },
  async addRole(d) { const v = await ask(`New role in ${d.office}`, [{ k: 'id', label: 'Id', need: true }, { k: 'title', label: 'Title', need: true }, { k: 'kind', label: 'Kind', type: 'select', options: ['build', 'plan', 'lookup', 'review'], value: 'build' }, { k: 'mission', label: 'Mission', type: 'area' }, { k: 'hands_off_to', label: 'Hands off to (role ids)' }, { k: 'reviews', label: 'Reviews (role ids)' }], 'Create'); if (v) act('add.role', { office: d.office, ...v }, () => act('build', {})); },
  async memAdd(d) { const v = await ask(`Memory card for ${d.role}`, [{ k: 'title', label: 'Title', need: true }, { k: 'text', label: `The fact and why (at most ${S.caps.card} characters)`, type: 'area', need: true }, { k: 'source', label: 'Source (task id)' }], 'Add'); if (v) act('memory.add', { role: d.role, ...v }, () => act('build', {})); },
  memRetire: (d) => { if (confirm(`Retire the card ${d.role}/${d.slug}? It is moved to the archive, not deleted.`)) act('memory.retire', { role: d.role, slug: d.slug }, () => act('build', {})); },
  async propose(d) { const v = await ask(`Propose a change to ${d.role}`, [{ k: 'title', label: 'Title', need: true }, { k: 'problem', label: 'Problem (from the record)', type: 'area', need: true }, { k: 'old', label: 'Old text, exactly as in the card (empty = add at the end)', type: 'area' }, { k: 'new', label: 'New text (empty = remove)', type: 'area' }, { k: 'measure', label: 'How we will know it helped' }, { k: 'eval', label: 'Eval suite', type: 'select', options: ['', ...S.suites], value: '' }], 'Propose'); if (v) act('improve.propose', { file: `corp/offices/${d.office}/roles/${d.role}.md`, ...v }); },
  async prop(d) { try { const r = await api('/api/act', { cmd: 'improve.show', args: { id: d.id } }); show(`${r.result.id} ${r.result.title}`, `<pre>${esc(r.result.body)}</pre>`); } catch (e) { say(e.message, true); } },
  pdecide: (d) => act('improve.decide', { id: d.id, [d.d]: true }),
  papply: (d) => act('improve.apply', { id: d.id }, () => act('build', {})),
  prevert: (d) => { if (confirm(`Put the old text of ${d.id} back?`)) act('improve.revert', { id: d.id }, () => act('build', {})); },
  ptest: (d) => { if (confirm(`Measure ${d.id}? It replays the eval suite twice with Claude Code and spends money.`)) act('improve.test', { id: d.id }); },
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; location.hash = tab; return render(); }
  const a = e.target.closest('[data-act]');
  if (a && H[a.dataset.act]) { e.preventDefault(); H[a.dataset.act](a.dataset); }
});
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS.includes(t) && t !== tab) { tab = t; render(); } });
load(true).catch((e) => say(e.message, true));
setInterval(() => { if (!$('#dlg').open) load().catch(() => {}); }, 15000);
