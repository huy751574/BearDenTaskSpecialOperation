// What a role has learned: one small card a lesson, under hard budgets so the memory cannot grow without end.
// A full shelf takes a new card only after one is merged or retired; a retired card is moved aside, never deleted.
import path from 'node:path';
import { p, ls, readCard, writeCard, now, slug, die, log, role, actor, limit, archive, exists, events } from './core.mjs';

export const SHARED = '_all'; // cards every role reads
const dir = (r) => p('memory', r);
const check = (r) => { if (r !== SHARED) role(r); return r; };
export const caps = () => ({ cards: limit('memory_max_cards', 12), chars: limit('memory_max_chars', 2400), card: limit('memory_card_chars', 400), stale: limit('memory_stale_tasks', 10) });

export function list(r) {
  return ls(dir(r), /\.md$/).map((f) => { const c = readCard(path.join(dir(r), f)); return { slug: f.slice(0, -3), role: r, ...c.data, text: c.body.trim(), file: c.file }; });
}
/** The cards a role's agent is built with: the most used first, then the newest, within the character budget. */
export function forAgent(r) {
  const order = (a, b) => (b.uses || 0) - (a.uses || 0) || String(b.created).localeCompare(String(a.created));
  let left = caps().chars;
  const out = [];
  for (const c of [...list(SHARED).sort(order), ...list(r).sort(order)]) {
    const cost = c.title.length + c.text.length;
    if (cost > left) continue;
    left -= cost;
    out.push(c);
  }
  return out;
}

export function add(a) {
  const r = check(a.role), by = actor(a.by), c = caps();
  if (!a.title || !a.text || a.title === true || a.text === true) die('a memory card needs --title and --text');
  const text = String(a.text).trim();
  if (text.length > c.card) die(`a card holds at most ${c.card} characters (this one: ${text.length}): keep the one fact and why`);
  const have = list(r);
  if (have.length >= c.cards && !a._replacing) {
    const least = [...have].sort((x, y) => (x.uses || 0) - (y.uses || 0)).slice(0, 3).map((x) => x.slug).join(', ');
    die(`${r} already holds ${have.length} cards (limit ${c.cards}). Merge or retire first; least used: ${least}`);
  }
  const s = slug(a.title), f = path.join(dir(r), `${s}.md`);
  if (exists(f)) die(`${r} already has a card "${s}": change that one (den improve propose) or pick another title`);
  writeCard(f, { title: a.title, kind: a.kind || 'lesson', source: a.source || '', by, created: now(), uses: 0, last_used: '' }, `${text}\n`);
  log('memory.add', { role: r, slug: s, by, source: a.source || undefined });
  return { role: r, slug: s };
}

export function use(a) {
  const r = check(a.role), f = path.join(dir(r), `${a.slug}.md`);
  if (!exists(f)) die(`no card ${r}/${a.slug}`);
  const c = readCard(f);
  writeCard(f, { ...c.data, uses: (c.data.uses || 0) + 1, last_used: now() }, c.body);
  log('memory.use', { role: r, slug: a.slug, by: actor(a.by), task: a.task === true ? undefined : a.task });
  return { role: r, slug: a.slug, uses: (c.data.uses || 0) + 1 };
}

export function retire(a) {
  const r = check(a.role), f = path.join(dir(r), `${a.slug}.md`);
  if (!exists(f)) die(`no card ${r}/${a.slug}`);
  const to = archive(f, `memory/${r}`);
  log('memory.retire', { role: r, slug: a.slug, by: actor(a.by), why: a.why === true ? undefined : a.why });
  return { role: r, slug: a.slug, moved: to };
}

/** Two cards become one: the shelf shrinks by one and keeps both cards' use count. */
export function merge(a) {
  const r = check(a.role), have = list(r);
  const x = have.find((c) => c.slug === a.a) || die(`no card ${r}/${a.a}`), y = have.find((c) => c.slug === a.b) || die(`no card ${r}/${a.b}`);
  if (x.slug === y.slug) die('merge needs two different cards');
  if (!a.title || !a.text || String(a.text).length > caps().card) die(`merge needs --title and --text of at most ${caps().card} characters`);
  archive(x.file, `memory/${r}`); archive(y.file, `memory/${r}`);
  const made = add({ role: r, title: a.title, text: a.text, kind: x.kind, source: [x.source, y.source].filter(Boolean).join('+'), by: a.by, _replacing: true });
  const f = path.join(dir(r), `${made.slug}.md`), c = readCard(f);
  writeCard(f, { ...c.data, uses: (x.uses || 0) + (y.uses || 0) }, c.body);
  log('memory.merge', { role: r, from: [x.slug, y.slug], to: made.slug, by: actor(a.by) });
  return made;
}

/** Cards that helped nobody through the role's last `memory_stale_tasks` finished tasks: candidates to retire. */
export function stale() {
  const n = caps().stale, ev = events(), out = [];
  const roleIds = [...new Set(ls(p('memory')).filter((d) => !d.startsWith('.')))];
  for (const r of roleIds) {
    const done = ev.filter((e) => e.kind === 'task.approve' && (r === SHARED || e.role === r)).slice(-n);
    if (done.length < n) continue;
    const since = done[0].at;
    for (const c of list(r)) if (String(c.created) < since && !(String(c.last_used || '') >= since)) out.push({ role: r, slug: c.slug, title: c.title, uses: c.uses || 0 });
  }
  return out;
}

const words = (s) => new Set(String(s).toLowerCase().match(/[a-z0-9]{4,}/g) || []);
/** Pairs of cards on one shelf that say much the same (shared words): candidates to merge. */
export function twins() {
  const out = [];
  for (const r of ls(p('memory')).filter((d) => !d.startsWith('.'))) {
    const cs = list(r).map((c) => ({ c, w: words(`${c.title} ${c.text}`) }));
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const both = [...cs[i].w].filter((w) => cs[j].w.has(w)).length, least = Math.min(cs[i].w.size, cs[j].w.size);
      if (least >= 4 && both / least >= 0.6) out.push({ role: r, a: cs[i].c.slug, b: cs[j].c.slug });
    }
  }
  return out;
}
