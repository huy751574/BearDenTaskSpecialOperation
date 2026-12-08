// The card UI. It shows the state the server reads from the files and sends the same actions the `den` command runs.
const TOKEN = document.querySelector('meta[name="den-token"]').content;
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TABS = ['Overview', 'Tasks', 'Agents', 'Offices', 'Relations', 'Improve', 'Timeline'];
const KINDS = { reports_to: ['reports to', '#7a8699'], hands_off_to: ['hands off to', '#2d9a5f'], reviews: ['reviews', '#d0702a'], serves: ['serves', '#9a62c4'], escalates_to: ['escalates to', '#c23a52'] };
const PALETTE = ['#5b7fd1', '#2d9a5f', '#d0702a', '#9a62c4', '#c23a52', '#1f9aa8', '#a8862a', '#6c6f7d', '#c2528f', '#4f8f3a'];
// (what each button on a task does, in the owner's words)
const MOVE = {
  assign: ['Assign', 'Give the task to a role.'], start: ['Start', 'Mark the work as begun (when a person or you do it by hand).'],
  run: ['Run agent ($)', 'The assignee works the task in Claude Code now. Spends money; then the checks run and the task goes to review.'],
  gate: ['Run checks', 'Run the office\'s gate commands. A task is sent to review only when they pass.'], submit: ['Send to review', 'The work is finished: the reviewer reads it.'],
  approve: ['Approve', 'The review found it good: the task is done.'], return: ['Send back', 'The review found a problem: back to the assignee with the reason.'],
  block: ['Block', 'The work cannot go on: say what is missing.'], unblock: ['Unblock', 'The obstacle is gone.'], escalate: ['Ask the owner', 'Put a question to the owner.'],
  resolve: ['Answered', 'The owner answered: the task goes on.'], handoff: ['Hand off', 'Give the task to another role, with what was done and what is left.'],
  cancel: ['Cancel task', 'Stop this task for good.'], reopen: ['Reopen', 'Work on it again.'], aar: ['Lesson learned', 'Write down what this task taught; optionally keep it as a memory card.'], note: ['Add note', 'Add a line to the task.'],
};
const NEXT = { inbox: ['assign', 'escalate', 'cancel'], assigned: ['run', 'start', 'assign', 'handoff', 'block', 'escalate', 'cancel'], doing: ['run', 'gate', 'submit', 'handoff', 'block', 'escalate', 'cancel'], review: ['approve', 'return', 'block', 'escalate'], blocked: ['unblock', 'handoff', 'escalate', 'cancel'], escalated: ['resolve', 'cancel'], done: ['aar', 'reopen'], cancelled: ['reopen'] };
let S = null, tab = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'Overview', hot = null, last = '';
const shown = new Set(['reports_to', 'hands_off_to']); // (the org chart alone at first: all five kinds at once is a hairball)

const say = (t, bad) => { const m = $('#msg'); m.textContent = t; m.className = bad ? 'bad' : ''; };
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'x-den-token': TOKEN, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
async function load(force) {
  const next = await api('/api/state'), sig = JSON.stringify(next);
  if (!force && sig === last) return; // (nothing changed: keep the page, its scroll and its focus as they are)
  last = sig; S = next; $('#co').textContent = S.company.name; render();
}
async function act(cmd, args, done) {
  try { const r = await api('/api/act', { cmd, args }); say(r.started ? 'Started. It runs on its own: watch the task card and the Timeline.' : 'Done.'); await load(true); if (done) done(r.result); }
  catch (e) { say(e.message, true); }
}

/** A small form in a dialog. fields: [{ k, label, type?: 'text'|'area'|'select', options?, value?, need?, hint? }] */
function ask(title, fields, okLabel = 'OK', intro = '') {
  return new Promise((resolve) => {
    const f = $('#dlgf');
    f.innerHTML = `<h3>${esc(title)}</h3>${intro ? `<p class="mute">${esc(intro)}</p>` : ''}` + fields.map((x) => `<label for="f_${x.k}">${esc(x.label)}${x.need ? ' *' : ''}</label>` + (x.type === 'select'
      ? `<select id="f_${x.k}">${x.options.map((o) => `<option${o === x.value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : x.type === 'area' ? `<textarea id="f_${x.k}" placeholder="${esc(x.hint || '')}">${esc(x.value || '')}</textarea>` : `<input id="f_${x.k}" value="${esc(x.value || '')}" placeholder="${esc(x.hint || '')}">`)).join('')
      + `<div class="row"><button class="btn go" value="ok">${esc(okLabel)}</button><button class="btn" value="cancel" formnovalidate>Cancel</button></div>`;
    const d = $('#dlg');
    d.onclose = () => {
      if (d.returnValue !== 'ok') return resolve(null);
      const out = {};
      for (const x of fields) { const v = $(`#f_${x.k}`).value.trim(); if (x.need && !v) { say(`"${x.label}" is needed`, true); return resolve(null); } if (v) out[x.k] = v; }
      resolve(out);
    };
    d.showModal();
  });
}
function show(title, html) { $('#dlgf').innerHTML = `<h3>${esc(title)}</h3>${html}<div class="row"><button class="btn" value="cancel">Close</button></div>`; $('#dlg').onclose = null; $('#dlg').showModal(); }

const roleIds = () => S.roles.map((r) => r.id);
const title = (id) => (id === 'owner' ? 'Owner' : S.roles.find((r) => r.id === id)?.title || id);
const chips = (a, cls = '') => (a || []).map((x) => `<span class="chip ${cls}">${esc(x)}</span>`).join('');
const btn = (label, a, data = {}, cls = '', tip = '') => `<button class="btn ${cls}" data-act="${a}" ${tip ? `title="${esc(tip)}"` : ''} ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${esc(label)}</button>`;
const bar = (n, max) => `<div class="bar ${n >= max ? 'full' : ''}"><i style="width:${Math.min(100, Math.round((n / max) * 100))}%"></i></div>`;
const score = (s) => (s && Object.keys(s).length ? `<p class="small mute">done ${s.done || 0} · sent back ${s.returned || 0} · blocked ${s.blocked || 0} · runs ${s.runs || 0} · $${s.cost || 0}</p>` : '<p class="small mute">no record yet</p>');
const officeColor = (id) => PALETTE[Math.max(0, S.offices.findIndex((o) => o.id === id)) % PALETTE.length];
const md = (t) => esc(t).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
const brief = (body) => String(body).split(/^## /m).filter((x) => x.trim()).map((sec) => { const [h, ...rest] = sec.split('\n'); const text = rest.join('\n').trim(); return text ? `<h4>${esc(h.trim())}</h4><div class="prose">${md(text)}</div>` : ''; }).join('');

/** What the owner could do now, most pressing first - read from the state, in plain words. */
function nextSteps() {
  const out = [];
  for (const t of S.tasks) {
    if (t.status === 'escalated') out.push([`${t.id} waits for your answer`, t.title, btn('Open', 'task', { id: t.id }, 'go')]);
    else if (t.status === 'review') out.push([`${t.id} is ready for review by ${title(t.reviewer)}`, t.title, btn('Review', 'task', { id: t.id }, 'go')]);
    else if (t.status === 'inbox') out.push([`${t.id} has nobody on it`, t.title, btn('Assign', 'move', { id: t.id, move: 'assign' })]);
    else if (t.status === 'assigned') out.push([`${t.id} is assigned to ${title(t.assignee)} and not started`, t.title, btn('Open', 'task', { id: t.id })]);
    else if (t.status === 'blocked') out.push([`${t.id} is blocked`, t.title, btn('Open', 'task', { id: t.id })]);
  }
  for (const p of S.proposals) {
    if (p.status === 'approved') out.push([`${p.id} is approved and not applied`, p.title, p.eval && typeof p.score_after !== 'number' ? btn('Open', 'go', { tab: 'Improve' }) : btn('Apply', 'papply', { id: p.id }, 'go')]);
    else if (['draft', 'tested', 'reviewed'].includes(p.status)) out.push([`${p.id} waits for a decision${p.guarded ? ' (yours: it is guarded)' : ''}`, p.title, btn('Read', 'prop', { id: p.id })]);
  }
  for (const p of S.problems) out.push(['The company does not check', p, '']);
  return out;
}

const V = {
  Overview() {
    const c = S.company, steps = nextSteps(), fresh = S.tasks.length === 0;
    return `<div class="grid wide">
      <section class="card"><h3>${esc(c.name)} ${btn('Edit', 'editCompany', {}, 'small')}</h3><p>${esc(c.mission)}</p>
        <p>${chips([`${S.offices.length} offices`, `${S.roles.length} agents`, `${S.tasks.filter((t) => !['done', 'cancelled'].includes(t.status)).length} open tasks`, `${S.tasks.filter((t) => t.status === 'done').length} done`])}</p></section>
      <section class="card ${fresh ? 'hi' : ''}"><h3>${fresh ? 'Start here' : 'How it works'}</h3><ol class="steps">
        <li><b>Give work.</b> Create a task with a goal and a "done looks like", and pick who does it. ${btn('+ New task', 'newTask', {}, fresh ? 'go' : '')}</li>
        <li><b>Let the agent work.</b> Open the task and press <i>Run agent</i>: Claude Code does it, then the office's checks run.</li>
        <li><b>Review.</b> The task lands in <i>review</i>: approve it or send it back with the reason.</li>
        <li><b>Or just say it.</b> Open the chat and describe what you want. ${btn('Open chat', 'chatToggle')}</li></ol></section>
      <section class="card"><h3>What to do next</h3>${steps.length ? steps.slice(0, 8).map(([a, b, c2]) => `<div class="todo"><div><b>${esc(a)}</b><br><span class="small mute">${esc(b)}</span></div>${c2}</div>`).join('') : '<p class="mute">Nothing is waiting. Create a task or ask the chat.</p>'}</section>
      <section class="card"><h3>Owner's switches</h3><p class="small mute">What agents may never do unless you turn it on.</p>${Object.entries(c.switches).map(([k, v]) => `<div class="todo"><span>${esc({ switch_push: 'Push to a remote', switch_deploy: 'Deploy or publish', switch_delete: 'Delete or discard', switch_send: 'Send data out' }[k] || k)} <span class="chip ${v ? 'warn' : ''}">${v ? 'ON' : 'off'}</span></span>${btn(v ? 'Turn off' : 'Turn on', 'switch', { name: k, value: v ? 'off' : 'on' })}</div>`).join('')}</section>
      <section class="card"><h3>Worth a look <span class="mute small">${S.suggestions.length}</span></h3>${S.suggestions.slice(0, 6).map((s) => `<p><span class="chip">${esc(s.kind)}</span> <b>${esc(s.target)}</b>: ${esc(s.why)}<br><span class="small mute">${esc(s.try)}</span></p>`).join('') || '<p class="mute">The records show nothing to fix.</p>'}</section>
    </div>`;
  },
  Offices() {
    return `<div class="row">${btn('+ New office', 'addOffice', {}, 'go')}</div><div class="grid" style="margin-top:10px">${S.offices.map((o) => `<section class="card" style="border-top:3px solid ${officeColor(o.id)}"><h3>${esc(o.name)}</h3><p>${esc(o.mission)}</p>
      <p class="small mute">People</p>${S.roles.filter((r) => r.office === o.id).map((r) => `<span class="chip ${r.id === o.lead ? 'ok' : ''}">${esc(r.title)}${r.id === o.lead ? ' · lead' : ''}</span>`).join('')}
      <p class="small mute">KPIs</p>${chips(o.kpis) || '<span class="mute small">none</span>'}<p class="small mute">Checks before review (gates)</p>${o.gates.length ? chips(o.gates) : '<span class="chip warn">none</span>'}
      ${score(o.score)}<div class="row">${btn('+ Role', 'addRole', { office: o.id })}${btn('+ Task', 'newTask', { office: o.id })}</div></section>`).join('')}</div>`;
  },
  Agents() {
    return `<div class="grid">${S.roles.map((r) => `<section class="card" style="border-top:3px solid ${officeColor(r.office)}"><h3>${esc(r.title)} <span class="mute small">${esc(r.id)}</span></h3>
      <p>${chips([S.offices.find((o) => o.id === r.office)?.name || r.office, r.kind, r.model])}${r.write ? '<span class="chip warn">can edit files</span>' : '<span class="chip">read-only</span>'}</p><p class="small">${esc(r.when)}</p>
      <dl class="kv">${Object.entries(r.relations).filter(([, v]) => v.length).map(([k, v]) => `<dt>${esc(KINDS[k][0])}</dt><dd>${esc(v.map(title).join(', '))}</dd>`).join('')}<dt>tools</dt><dd class="small">${esc(r.tools.join(', '))}</dd></dl>
      <p class="small mute">prompt ${r.body_chars}/${S.caps.role_max_chars} characters</p>${bar(r.body_chars, S.caps.role_max_chars)}
      <p class="small mute">memory ${r.memory}/${S.caps.cards} cards</p>${bar(r.memory, S.caps.cards)}${score(r.score)}
      <p>${r.tasks.map((id) => btn(id, 'task', { id })).join(' ') || '<span class="mute small">no open task</span>'}</p>
      <div class="row">${btn('+ Task', 'newTask', { assignee: r.id })}${btn('+ Lesson', 'memAdd', { role: r.id }, '', 'Add a memory card this agent reads on every run')}${btn('Improve', 'propose', { role: r.id, office: r.office }, '', 'Propose a change to how this agent works')}</div></section>`).join('')}</div>`;
  },
  Tasks() {
    const cols = [['inbox', 'Nobody on it yet'], ['assigned', 'Given, not started'], ['doing', 'Being worked'], ['review', 'Waiting for the reviewer'], ['blocked', 'Stuck'], ['escalated', 'Waiting for you'], ['done', 'Finished']];
    return `<div class="board">${cols.map(([c, hint]) => { const ts = S.tasks.filter((t) => t.status === c); return `<div class="col"><h3>${c} <span class="mute small">${ts.length}</span></h3><p class="small mute hint">${hint}</p>${ts.map((t) => `<div class="card click" data-act="task" data-id="${esc(t.id)}" style="border-left:3px solid ${officeColor(t.office)}"><b>${esc(t.id)}</b> ${esc(t.title)}<br>${chips([t.assignee ? title(t.assignee) : 'unassigned'])}${t.gate !== 'none' ? `<span class="chip ${t.gate === 'pass' ? 'ok' : 'bad'}">checks ${t.gate === 'pass' ? 'passed' : 'failed'}</span>` : ''}${t.returns ? `<span class="chip warn">sent back ${t.returns}×</span>` : ''}${t.depends?.length ? `<span class="chip">after ${esc(t.depends.join(', '))}</span>` : ''}${t.priority !== 'normal' ? chips([t.priority], 'warn') : ''}</div>`).join('')}</div>`; }).join('')}</div>`;
  },
  Relations() {
    // Offices are boxes with their roles inside; a relation is an arrow between two offices, one a kind and direction.
    // Two rows of offices: arrows between the rows cross the gap in the middle, arrows inside a row arc outside it, so none runs over a box.
    const ids = roleIds(), kinds = Object.keys(KINDS);
    const CW = 150, CH = 34, PAD = 12, HEAD = 26, BW = CW + PAD * 2, GAPX = 70, ARC = 120, MID = 150;
    const officeOf = (id) => S.roles.find((x) => x.id === id)?.office, zoneOf = (id) => (id === 'owner' ? '@owner' : officeOf(id));
    const nearOwner = (o) => S.edges.some((e) => (e.to === 'owner' && officeOf(e.from) === o.id) || (e.from === 'owner' && officeOf(e.to) === o.id));
    const offs = [...S.offices].sort((x, y) => nearOwner(y) - nearOwner(x));
    const per = Math.ceil(offs.length / 2) || 1, rows = [offs.slice(0, per), offs.slice(per)];
    const rolesOf = (o) => S.roles.filter((r) => r.office === o.id), boxH = (o) => HEAD + Math.max(1, rolesOf(o).length) * (CH + 8) + 6;
    const hRow = rows.map((r) => Math.max(0, ...r.map(boxH))), y0 = 14 + CH + ARC, y1 = y0 + hRow[0] + MID;
    const W = per * (BW + GAPX) - GAPX + 80, Hh = (rows[1].length ? y1 + hRow[1] : y0 + hRow[0]) + ARC;
    const zbox = { '@owner': { x1: W / 2 - CW / 2, y1: 14, x2: W / 2 + CW / 2, y2: 14 + CH, row: -1, col: 0 } }, pos = { owner: { x: W / 2 - CW / 2, y: 14 } };
    rows.forEach((r, ri) => r.forEach((o, ci) => {
      const x = 40 + (per - r.length) * (BW + GAPX) / 2 + ci * (BW + GAPX), y = ri ? y1 : y0;
      zbox[o.id] = { x1: x, y1: y, x2: x + BW, y2: y + boxH(o), row: ri, col: ci + (per - r.length) / 2 };
      rolesOf(o).forEach((role, i) => { pos[role.id] = { x: x + PAD, y: y + HEAD + i * (CH + 8) }; });
    }));
    const zname = (z) => (z === '@owner' ? 'Owner' : S.offices.find((o) => o.id === z)?.name || z);
    const drawn = kinds.filter((k) => shown.has(k)); // (the kinds switched on above, also when one card is picked)
    const between = new Map();
    for (const e of S.edges) { if (!drawn.includes(e.kind) || (hot && e.from !== hot && e.to !== hot)) continue; const fz = zoneOf(e.from), tz = zoneOf(e.to); if (!zbox[fz] || !zbox[tz] || fz === tz) continue; const k = [fz, tz, e.kind].join('|'); between.set(k, (between.get(k) || 0) + 1); }
    const arrows = [...between].map(([k, count]) => {
      const [fz, tz, kind] = k.split('|'), A = zbox[fz], B = zbox[tz], c = KINDS[kind][1], ki = kinds.indexOf(kind);
      const acx = (A.x1 + A.x2) / 2, bcx = (B.x1 + B.x2) / 2;
      let d;
      if (A.row !== B.row) { // across the gap: a straight line, fanned out along the two facing edges
        const down = B.row > A.row, f = Math.max(-1, Math.min(1, (bcx - acx) / (BW + GAPX) / 2.2)), slot = (ki - 2) * 8 + (down ? -2 : 2);
        const sx = acx + f * ((A.x2 - A.x1) / 2 - 16) + slot, ex = bcx - f * ((B.x2 - B.x1) / 2 - 16) + slot;
        d = `M${sx},${down ? A.y2 : A.y1} L${ex},${down ? B.y1 - 2 : B.y2 + 2}`;
      } else if (Math.abs(A.col - B.col) <= 1) { // neighbours: side to side
        const right = bcx > acx, y = A.y1 + 30 + ki * 8 + (right ? 0 : 4);
        d = `M${right ? A.x2 : A.x1},${y} L${right ? B.x1 - 2 : B.x2 + 2},${y}`;
      } else { // further along the same row: an arc outside the row
        const up = A.row === 0, sgn = bcx > acx ? 1 : -1, slot = (ki - 2) * 7, h = (34 + 20 * (Math.abs(A.col - B.col) - 2) + ki * 6) * (up ? -1 : 1) * 1.33;
        const sx = acx + sgn * 26 + slot, ex = bcx - sgn * 26 + slot, ya = up ? A.y1 : A.y2, yb = up ? B.y1 - 2 : B.y2 + 2;
        d = `M${sx},${ya} C${sx},${ya + h} ${ex},${yb + h} ${ex},${yb}`;
      }
      return `<path class="arrow" stroke="${c}" style="stroke-width:${count > 1 ? 2.6 : 1.5}" marker-end="url(#m-${kind})" d="${d}"><title>${esc(zname(fz))} ${KINDS[kind][0]} ${esc(zname(tz))}${count > 1 ? ` (${count} roles)` : ''}</title></path>`;
    }).join('');
    const boxes = offs.map((o) => { const z = zbox[o.id], c = officeColor(o.id); return `<rect class="zb" x="${z.x1}" y="${z.y1}" width="${BW}" height="${z.y2 - z.y1}" rx="12" style="fill:${c};stroke:${c}"/><text class="zl" x="${z.x1 + PAD}" y="${z.y1 + 17}" style="fill:${c}">${esc(o.name || o.id)}</text>`; }).join('');
    const node = (id) => { const r = S.roles.find((x) => x.id === id), q = pos[id], col = r ? officeColor(r.office) : '#444'; return `<g data-act="hot" data-id="${esc(id)}" class="node ${hot === id ? 'hot' : ''} ${hot && hot !== id && !S.edges.some((e) => (e.from === hot && e.to === id) || (e.to === hot && e.from === id)) ? 'dim' : ''}"><rect x="${q.x}" y="${q.y}" width="${CW}" height="${CH}" rx="7"/><rect x="${q.x}" y="${q.y}" width="5" height="${CH}" rx="2" fill="${col}" stroke="none"/><text class="t1" x="${q.x + 14}" y="${q.y + CH / 2 + 4}">${esc(r ? r.title : 'Owner (you)')}</text></g>`; };
    const defs = `<defs>${Object.entries(KINDS).map(([k, [, c]]) => `<marker id="m-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:${c}"/></marker>`).join('')}</defs>`;
    const mine = hot ? S.edges.filter((e) => e.from === hot || e.to === hot) : [];
    const all = ['owner', ...ids];
    const cell = (f, t) => S.edges.filter((e) => e.from === f && e.to === t).map((e) => `<i class="dot" style="background:${KINDS[e.kind][1]}" title="${esc(title(f))} ${KINDS[e.kind][0]} ${esc(title(t))}"></i>`).join('');
    return `<p class="legend">${Object.entries(KINDS).map(([k, [label, c]]) => `<button class="btn small ${shown.has(k) ? 'on' : 'offk'}" data-act="kind" data-kind="${k}"><i style="background:${c}"></i>${esc(label)} <span class="mute">${S.edges.filter((e) => e.kind === k).length}</span></button>`).join('')}<span class="mute small">Arrows run between offices; a thicker one stands for several roles. Click a kind to draw it, a card to see only its own.</span></p>
      <div class="relwrap"><svg class="rel" viewBox="0 0 ${W} ${Hh}" style="min-width:${Math.min(W, 1100)}px" role="img" aria-label="Org chart with relations">${defs}${boxes}${arrows}${all.filter((id) => pos[id]).map(node).join('')}</svg></div>
      ${hot ? `<section class="card"><h3>${esc(title(hot))} ${btn('Show everyone', 'hot', { id: hot }, 'small')}</h3>${mine.length ? mine.map((e) => `<p><i class="dot" style="background:${KINDS[e.kind][1]}"></i> <b>${esc(title(e.from))}</b> ${KINDS[e.kind][0]} <b>${esc(title(e.to))}</b></p>`).join('') : '<p class="mute">No relation recorded.</p>'}</section>` : ''}
      <h2>Every relation at a glance <span class="mute small">row → column; ${S.edges.length} in all</span></h2>
      <div class="relwrap"><table class="matrix"><tr><th></th>${all.map((t) => `<th><span>${esc(title(t))}</span></th>`).join('')}</tr>${ids.map((f) => `<tr><th>${esc(title(f))}</th>${all.map((t) => `<td class="${f === t ? 'self' : ''}">${cell(f, t)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  },
  Improve() {
    const open = (p) => !['applied', 'rejected', 'reverted'].includes(p.status);
    const unmeasured = (p) => p.eval && typeof p.score_after !== 'number';
    const measure = (p, cls) => btn('Measure ($)', 'ptest', { id: p.id }, cls, 'Replay the eval suite before and after'), reject = (p) => btn('Reject', 'pdecide', { id: p.id, d: 'reject' }, 'no');
    // (one next step at a time: approve, then measure when a suite is named, then apply)
    const pbtns = (p) => (p.status !== 'approved' ? (p.eval ? measure(p, '') : '') + btn('Approve', 'pdecide', { id: p.id, d: 'approve' }, 'go') + reject(p)
      : unmeasured(p) ? measure(p, 'go') + btn('Apply without measuring', 'papply', { id: p.id, unmeasured: 1 }) + reject(p)
      : btn('Apply', 'papply', { id: p.id }, 'go') + reject(p));
    const pnote = (p) => (p.status !== 'approved' ? '' : `<p class="small mute"><b>Approved.</b> ${unmeasured(p) ? `It names the eval suite "${esc(p.eval)}": measure it, then apply. Or apply it as it is, on your own word.` : 'Apply puts the new text in the file; Undo takes it back.'}</p>`);
    const prop = (p) => `<section class="card"><h3>${esc(p.id)} ${esc(p.title)}</h3><p>${chips([p.status], p.status === 'applied' ? 'ok' : p.status === 'rejected' ? 'bad' : '')}${p.guarded ? '<span class="chip warn">guarded: you decide</span>' : ''}</p>
      <dl class="kv"><dt>changes</dt><dd>${esc(p.file)}</dd><dt>proposed by</dt><dd>${esc(title(p.by))}</dd><dt>reviewed by</dt><dd>${esc(p.reviewed_by ? title(p.reviewed_by) : 'nobody yet')}</dd><dt>size</dt><dd>${esc(p.size_before)} → ${esc(p.size_after)} characters (${p.size_after - p.size_before >= 0 ? '+' : ''}${p.size_after - p.size_before})</dd>
      ${p.eval ? `<dt>measured on</dt><dd>${esc(p.eval)}: ${p.score_after === undefined ? 'not measured yet' : `${p.score_before} → ${p.score_after}`}</dd>` : ''}</dl>
      ${pnote(p)}<div class="row">${btn('Read', 'prop', { id: p.id })}${open(p) ? pbtns(p) : ''}${p.status === 'applied' ? btn('Undo', 'prevert', { id: p.id }, 'no') : ''}</div></section>`;
    const shelves = [...new Set(S.memory.map((m) => m.role))];
    return `<section class="card"><b>How the company gets better.</b> An agent (or another agent on its behalf) proposes one small change; someone else approves it; it can be measured and undone. Prompts and memory have size limits, so improving means replacing, not piling up. Start from an agent's card: <i>Improve</i> or <i>+ Lesson</i>.</section>
      <h2>Proposals</h2><div class="grid">${S.proposals.slice().reverse().map(prop).join('') || '<p class="mute">No proposal yet.</p>'}</div>
      <h2>Memory <span class="mute small">at most ${S.caps.cards} cards an agent, ${S.caps.card} characters a card</span></h2><div class="grid">${shelves.map((r) => { const cs = S.memory.filter((m) => m.role === r); return `<section class="card"><h3>${esc(r === '_all' ? 'Everyone' : title(r))} <span class="mute small">${cs.length}/${S.caps.cards}</span></h3>${bar(cs.length, S.caps.cards)}${cs.map((m) => `<p><b>${esc(m.title)}</b> <span class="chip">used ${m.uses || 0}×</span><br><span class="small">${esc(m.text)}</span><br><span class="small mute">${esc(m.source || '')}${m.by ? ` by ${esc(title(m.by))}` : ''}</span> ${btn('Retire', 'memRetire', { role: r, slug: m.slug }, 'small')}</p>`).join('')}</section>`; }).join('') || '<p class="mute">No memory card yet.</p>'}</div>
      <h2>Worth a look</h2>${S.suggestions.length ? `<table><tr><th>signal</th><th>about</th><th>why</th><th>try</th></tr>${S.suggestions.map((s) => `<tr><td><span class="chip">${esc(s.kind)}</span></td><td>${esc(s.target)}</td><td>${esc(s.why)}</td><td class="small">${esc(s.try)}</td></tr>`).join('')}</table>` : '<p class="mute">The records show nothing to fix.</p>'}`;
  },
  Timeline() {
    return `<table><tr><th>when</th><th>event</th><th>who</th><th>what</th></tr>${S.events.map((e) => { const { at, kind, by, role, ...rest } = e; return `<tr><td class="t">${esc(at.slice(0, 16).replace('T', ' '))}</td><td><span class="chip">${esc(kind)}</span></td><td>${esc(by || role || '')}</td><td class="small">${esc(Object.entries(rest).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' · '))}</td></tr>`; }).join('') || '<tr><td colspan="4" class="mute">Nothing has happened yet.</td></tr>'}</table>`;
  },
};

function render() {
  const badge = { Tasks: S.tasks.filter((t) => ['review', 'escalated'].includes(t.status)).length, Improve: S.proposals.filter((p) => ['draft', 'tested', 'reviewed', 'approved'].includes(p.status)).length };
  $('#tabs').innerHTML = TABS.map((t) => `<button data-tab="${t}" aria-current="${t === tab}">${t}${badge[t] ? ` <span class="badge">${badge[t]}</span>` : ''}</button>`).join('');
  $('#view').innerHTML = (V[tab] || V.Overview)();
}

function taskDialog(id) {
  const t = S.tasks.find((x) => x.id === id); if (!t) return;
  const moves = NEXT[t.status] || [], main = moves[0], needs = S.tasks.filter((x) => (x.depends || []).includes(t.id)).map((x) => x.id);
  const flow = [['asked by', t.requester], ['does it', t.assignee], ['reviews it', t.reviewer]].map(([k, v]) => `<span class="who"><span class="small mute">${k}</span><br><b>${esc(v ? title(v) : 'nobody')}</b></span>`).join('<span class="arrowr">→</span>');
  show(`${t.id} ${t.title}`, `<p>${chips([t.status], t.status === 'done' ? 'ok' : ['blocked', 'escalated'].includes(t.status) ? 'warn' : '')}${chips([S.offices.find((o) => o.id === t.office)?.name || t.office || 'no office'])}${t.gate !== 'none' ? `<span class="chip ${t.gate === 'pass' ? 'ok' : 'bad'}">checks ${t.gate === 'pass' ? 'passed' : 'failed'}</span>` : ''}</p>
    <div class="flow">${flow}</div>
    ${(t.depends || []).length || needs.length ? `<p class="small">${(t.depends || []).length ? `Waits for ${t.depends.map((d) => btn(d, 'task', { id: d }, 'small')).join(' ')} ` : ''}${needs.length ? `Needed by ${needs.map((d) => btn(d, 'task', { id: d }, 'small')).join(' ')}` : ''}</p>` : ''}
    <div class="brief">${brief(t.body) || '<p class="mute">The brief is empty.</p>'}</div>
    ${main ? `<p class="small mute"><b>${esc(MOVE[main][0])}:</b> ${esc(MOVE[main][1])}</p>` : ''}
    <div class="row">${moves.map((m, i) => btn(MOVE[m][0], 'move', { id: t.id, move: m }, i === 0 ? 'go' : ['cancel', 'return', 'block'].includes(m) ? 'no' : '', MOVE[m][1])).join('')}${btn('Add note', 'move', { id: t.id, move: 'note' })}</div>`);
}

// ---- the chat with the front desk ----
const bubble = (m) => `<div class="msg ${m.who} ${m.error ? 'err' : ''}"><div class="prose">${md(m.text)}</div>${m.who === 'desk' && (m.model || m.cost) ? `<span class="small mute">${esc([m.via === 'quick' ? 'quick answer' : '', m.model || '', m.cost ? (m.cost < 0.01 ? 'under $0.01' : `$${Number(m.cost).toFixed(2)}`) : ''].filter(Boolean).join(' · '))}</span>` : ''}</div>`;
function chatModels(h) {
  const sel = $('#chatModel'); if (sel.options.length || !h.models) return;
  const mine = localStorage.getItem('den.chatModel');
  sel.innerHTML = h.models.map((m) => `<option value="${esc(m)}">${esc(m)}${m === h.model ? ' (default)' : ''}</option>`).join('');
  sel.value = h.models.includes(mine) ? mine : h.model;
  sel.addEventListener('change', () => localStorage.setItem('den.chatModel', sel.value));
}
async function chatLoad() { try { const h = await api('/api/chat'); chatModels(h); $('#chatLog').innerHTML = h.messages.map(bubble).join('') || '<p class="mute small">Say what you want in your own words. The front desk reads the company and changes it with the same commands the buttons use. A quick model answers simple questions for about a cent; real work goes to the model you pick below and costs more. Every answer shows its cost.</p>'; $('#chatLog').scrollTop = 1e9; } catch (e) { say(e.message, true); } }
async function chatSend(text) {
  const log = $('#chatLog'), b = $('#chatSend');
  log.insertAdjacentHTML('beforeend', bubble({ who: 'owner', text }) + '<div class="msg desk wait" id="chatWait">Working…</div>'); log.scrollTop = 1e9; b.disabled = true;
  try { await api('/api/chat', { text, model: $('#chatModel').value || undefined }); } catch (e) { say(e.message, true); }
  b.disabled = false; await chatLoad(); await load(true);
}

const H = {
  task: (d) => taskDialog(d.id),
  hot: (d) => { hot = hot === d.id ? null : d.id; render(); },
  kind: (d) => { if (shown.has(d.kind)) shown.delete(d.kind); else shown.add(d.kind); render(); },
  chatToggle: () => { const c = $('#chat'); c.hidden = !c.hidden; document.body.classList.toggle('chatting', !c.hidden); if (!c.hidden) { chatLoad(); $('#chatIn').focus(); } },
  chatReset: async () => { if (confirm('Start a new conversation? The old one is kept in the archive.')) { await api('/api/chat', { reset: true }); chatLoad(); } },
  switch: (d) => { if (d.value === 'off' || confirm('Turn this ON? Agents will then be allowed to do it. Turn it off again when the work is done.')) act('switch', { name: d.name, value: d.value }); },
  async editCompany() { const v = await ask('Your company', [{ k: 'name', label: 'Name', value: S.company.name, need: true }, { k: 'mission', label: 'Mission', type: 'area', value: S.company.mission }], 'Save'); if (v) act('init', v); },
  async newTask(d) {
    const v = await ask('New task', [{ k: 'title', label: 'Title', need: true, hint: 'Add a --json flag to the report tool' }, { k: 'assignee', label: 'Who does it (empty = decide later)', type: 'select', options: ['', ...roleIds()], value: d.assignee || '' },
      { k: 'goal', label: 'Goal', type: 'area', need: true, hint: 'What should be true when this is finished?' }, { k: 'done', label: 'Done looks like', type: 'area', need: true, hint: 'How a stranger could check it: a test passes, a file exists, a number is reported…' }, { k: 'files', label: 'Files and places (optional)' }, { k: 'limits', label: 'Limits (optional)', hint: 'What must not be touched' },
      { k: 'priority', label: 'Priority', type: 'select', options: ['normal', 'high', 'low'], value: 'normal' }, { k: 'depends', label: 'Only after these tasks (optional)', hint: 'T-0001, T-0002' }], 'Create task', 'A good task says what to reach and how to tell it is reached.');
    if (v) act('task.new', { ...v, office: v.assignee ? undefined : d.office }, (t) => { tab = 'Tasks'; location.hash = tab; render(); taskDialog(t.id); });
  },
  async move(d) {
    const id = d.id, m = d.move; $('#dlg').close();
    if (m === 'assign' || m === 'handoff') { const v = await ask(`${MOVE[m][0]}: ${id}`, [{ k: 'to', label: 'To', type: 'select', options: roleIds() }, ...(m === 'handoff' ? [{ k: 'did', label: 'What was done' }, { k: 'left', label: 'What is left' }, { k: 'evidence', label: 'Evidence (files, results)' }] : [])], MOVE[m][0], MOVE[m][1]); if (v) act(`task.${m}`, { id, ...v }); }
    else if (['block', 'escalate', 'return'].includes(m)) { const v = await ask(`${MOVE[m][0]}: ${id}`, [{ k: 'reason', label: m === 'escalate' ? 'The question for the owner' : 'Reason', type: 'area', need: true }], MOVE[m][0], MOVE[m][1]); if (v) act(`task.${m}`, { id, ...v }); }
    else if (m === 'note') { const v = await ask(`Note on ${id}`, [{ k: 'text', label: 'Note', type: 'area', need: true }], 'Add'); if (v) act('task.note', { id, ...v }); }
    else if (m === 'aar') { const v = await ask(`Lesson from ${id}`, [{ k: 'expected', label: 'What was expected' }, { k: 'happened', label: 'What happened' }, { k: 'lesson', label: 'The lesson (one fact and why)', type: 'area', need: true }, { k: 'keep', label: 'Keep it as a memory card for the assignee', type: 'select', options: ['no', 'yes'], value: 'no' }], 'Save'); if (v) act('task.aar', { id, ...v, keep: v.keep === 'yes' }); }
    else if (m === 'gate') act('gate', { id }, (r) => show(`Checks of ${id}: ${r.gate === 'none' ? 'this office has none' : r.gate === 'pass' ? 'passed' : 'failed'}`, r.results.map((x) => `<p><span class="chip ${x.ok ? 'ok' : 'bad'}">${x.ok ? 'ok' : 'failed'}</span> <code>${esc(x.cmd)}</code></p><pre>${esc(x.tail)}</pre>`).join('')));
    else if (m === 'run') { if (confirm(`Run the agent on ${id}?\n\nIt calls Claude Code and spends money (the budget is in the company card). It can take a few minutes; the task moves to review when it is finished.`)) act('run', { id }); }
    else act(`task.${m}`, { id });
  },
  async addOffice() { const v = await ask('New office', [{ k: 'id', label: 'Short id', need: true, hint: 'marketing' }, { k: 'name', label: 'Name', need: true, hint: 'Marketing' }, { k: 'mission', label: 'What it is for', type: 'area' }, { k: 'kpis', label: 'KPIs (comma separated)' }], 'Create', 'An office comes with a lead. Add more roles after.'); if (v) act('add.office', v, () => act('build', {})); },
  async addRole(d) { const v = await ask(`New role in ${d.office}`, [{ k: 'id', label: 'Short id', need: true, hint: 'copywriter' }, { k: 'title', label: 'Title', need: true, hint: 'Copywriter' }, { k: 'kind', label: 'Kind of work (sets the model)', type: 'select', options: ['build', 'plan', 'lookup', 'review'], value: 'build' }, { k: 'mission', label: 'Mission', type: 'area' }, { k: 'hands_off_to', label: 'Hands off to (role ids, optional)' }, { k: 'reviews', label: 'Reviews (role ids, optional)' }], 'Create'); if (v) act('add.role', { office: d.office, ...v }, () => act('build', {})); },
  async memAdd(d) { const v = await ask(`Lesson for ${title(d.role)}`, [{ k: 'title', label: 'Title', need: true }, { k: 'text', label: `The fact and why (at most ${S.caps.card} characters)`, type: 'area', need: true }, { k: 'source', label: 'From which task (optional)' }], 'Add', 'The agent reads its cards on every run. Keep one fact a card.'); if (v) act('memory.add', { role: d.role, ...v }, () => act('build', {})); },
  memRetire: (d) => { if (confirm('Retire this card? It is moved to the archive, not deleted.')) act('memory.retire', { role: d.role, slug: d.slug }, () => act('build', {})); },
  async propose(d) { const v = await ask(`Improve ${title(d.role)}`, [{ k: 'title', label: 'Title', need: true }, { k: 'problem', label: 'The problem, from the record', type: 'area', need: true }, { k: 'old', label: 'Text to replace, exactly as in the card (empty = add at the end)', type: 'area' }, { k: 'new', label: 'New text (empty = remove)', type: 'area' }, { k: 'measure', label: 'How we will know it helped' }, { k: 'eval', label: 'Measure on an eval suite (optional)', type: 'select', options: ['', ...S.suites], value: '' }], 'Propose', 'Easier: ask the chat to write the proposal for you.'); if (v) act('improve.propose', { file: `corp/offices/${d.office}/roles/${d.role}.md`, ...v }, () => { tab = 'Improve'; location.hash = tab; render(); }); },
  async prop(d) { try { const r = await api('/api/act', { cmd: 'improve.show', args: { id: d.id } }); show(`${r.result.id} ${r.result.title}`, `<div class="brief">${brief(r.result.body)}</div>`); } catch (e) { say(e.message, true); } },
  pdecide: (d) => act('improve.decide', { id: d.id, [d.d]: true }),
  papply: (d) => { if (!d.unmeasured || confirm('Apply this change without measuring it first? You can still undo it.')) act('improve.apply', { id: d.id, unmeasured: !!d.unmeasured }, () => act('build', {})); },
  go: (d) => { location.hash = d.tab; },
  prevert: (d) => { if (confirm('Put the old text back?')) act('improve.revert', { id: d.id }, () => act('build', {})); },
  ptest: (d) => { if (confirm('Measure this proposal? It replays the eval suite twice with Claude Code and spends money.')) act('improve.test', { id: d.id }); },
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; location.hash = tab; return render(); }
  const a = e.target.closest('[data-act]');
  if (a && H[a.dataset.act]) { e.preventDefault(); H[a.dataset.act](a.dataset); }
});
$('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); const i = $('#chatIn'), text = i.value.trim(); if (text) { i.value = ''; chatSend(text); } });
$('#chatIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chatForm').requestSubmit(); } });
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS.includes(t) && t !== tab) { tab = t; render(); } });
load(true).catch((e) => say(e.message, true));
setInterval(() => { if (!$('#dlg').open) load().catch(() => {}); }, 8000);
