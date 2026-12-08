// Paths, cards, the company model and the ledger. State is files in the repository: git is the history and the rollback.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from './fm.mjs';

export class DenError extends Error {}
export const die = (m) => { throw new DenError(m); };

export const root = () => process.env.DEN_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const p = (...a) => path.join(root(), ...a);
export const exists = (f) => fs.existsSync(f);
export const read = (f) => fs.readFileSync(f, 'utf8');
export function write(f, s) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, s.replace(/\r\n/g, '\n'));
}
export const readCard = (f) => ({ file: f, ...parse(read(f)) });
export const writeCard = (f, data, body) => write(f, stringify(data, body));
export const ls = (d, re = /./) => (exists(d) ? fs.readdirSync(d).filter((x) => re.test(x)).sort() : []);
export const dirs = (d) => (exists(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('_')).map((e) => e.name).sort() : []);
export const now = () => process.env.DEN_NOW || new Date().toISOString();
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
export const arr = (v) => (Array.isArray(v) ? v.map(String) : v === undefined || v === null || v === '' || v === true ? [] : String(v).split(',').map((s) => s.trim()).filter(Boolean));
export const rel = (f) => path.relative(root(), f).replace(/\\/g, '/');

export function nextId(prefix, dir) {
  const n = ls(dir, new RegExp(`^${prefix}-\\d+\\.md$`)).map((f) => Number(f.slice(prefix.length + 1, -3)));
  return `${prefix}-${String((n.length ? Math.max(...n) : 0) + 1).padStart(4, '0')}`;
}

/** Nothing is deleted: a file that leaves is moved under .den/archive/. */
export function archive(file, sub) {
  const dest = p('.den', 'archive', sub, `${now().replace(/[:.]/g, '-')}-${path.basename(file)}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(file, dest);
  return dest;
}

export const tpl = (name, vars = {}) => read(p('templates', name)).replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ''));

/** The `- item` lines under `## <name>` of a card body (back-ticks stripped). */
export function section(body, name) {
  const out = [];
  let on = false;
  for (const line of String(body).split(/\r?\n/)) {
    if (/^## /.test(line)) on = line.slice(3).trim().toLowerCase() === name.toLowerCase();
    else if (on && /^\s*- /.test(line)) out.push(line.replace(/^\s*- /, '').replace(/^`(.*)`$/, '$1').trim());
  }
  return out;
}

// ---- the company model ----
export const OWNER = 'owner';
export const company = () => { const c = readCard(p('corp', 'company.md')); return { ...c.data, body: c.body, file: c.file }; };
export const limit = (k, d) => { const v = company()[k]; return typeof v === 'number' ? v : d; };
export const offices = () => dirs(p('corp', 'offices')).map((id) => {
  const c = readCard(p('corp', 'offices', id, 'office.md'));
  return { id, ...c.data, body: c.body, file: c.file, gates: section(c.body, 'Gates') };
});
export function roles() {
  const out = [];
  for (const o of dirs(p('corp', 'offices'))) {
    for (const f of ls(p('corp', 'offices', o, 'roles'), /\.md$/)) {
      const c = readCard(p('corp', 'offices', o, 'roles', f));
      out.push({ id: f.slice(0, -3), office: o, ...c.data, body: c.body, file: c.file });
    }
  }
  return out;
}
export const role = (id) => roles().find((r) => r.id === id) || die(`no role "${id}" (see: den status)`);
export const office = (id) => offices().find((o) => o.id === id) || die(`no office "${id}"`);
export const KINDS = ['plan', 'build', 'lookup', 'review'];
export const modelOf = (r) => r.model || company()[`model_${r.kind}`] || 'sonnet';
export const RELATIONS = ['reports_to', 'hands_off_to', 'reviews', 'serves', 'escalates_to'];

/** Who acts. Inside a harness run the role is fixed by the harness: an agent cannot speak as another role or as the owner. */
export const actor = (by) => (process.env.DEN_AGENT_RUN ? (process.env.DEN_ROLE || die('harness run without DEN_ROLE')) : (by && by !== true ? String(by) : OWNER));
export const ownerOnly = (what) => { if (process.env.DEN_AGENT_RUN) die(`${what} is the owner's: an agent run cannot do it`); };

// ---- the ledger: append-only events ----
export function log(kind, fields = {}) {
  const e = { at: now(), kind, ...fields };
  fs.mkdirSync(p('ledger'), { recursive: true });
  fs.appendFileSync(p('ledger', 'events.jsonl'), JSON.stringify(e) + '\n');
  return e;
}
const lines = (f) => read(f).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
export function events() {
  const old = ls(p('ledger', 'archive'), /\.jsonl$/).flatMap((f) => lines(p('ledger', 'archive', f)));
  return exists(p('ledger', 'events.jsonl')) ? old.concat(lines(p('ledger', 'events.jsonl'))) : old;
}
/** Moves events older than `days` into ledger/archive/<month>.jsonl; the scorecards still read them. */
export function rotate(days = 90) {
  const f = p('ledger', 'events.jsonl');
  if (!exists(f)) return { moved: 0 };
  const cut = new Date(Date.parse(now()) - days * 86400_000).toISOString();
  const all = lines(f), keep = all.filter((e) => e.at >= cut), move = all.filter((e) => e.at < cut);
  for (const e of move) { fs.mkdirSync(p('ledger', 'archive'), { recursive: true }); fs.appendFileSync(p('ledger', 'archive', `${e.at.slice(0, 7)}.jsonl`), JSON.stringify(e) + '\n'); }
  if (move.length) write(f, keep.map((e) => JSON.stringify(e)).join('\n') + (keep.length ? '\n' : ''));
  return { moved: move.length, kept: keep.length };
}
