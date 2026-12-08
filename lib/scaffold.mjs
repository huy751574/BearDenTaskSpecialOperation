// New parts of the company from templates: an office, a role, a skill, a tool.
import path from 'node:path';
import { p, exists, write, tpl, die, log, slug, roles, office, offices, readCard, writeCard, arr, KINDS, ownerOnly, company } from './core.mjs';

const id = (v, what) => { const s = slug(v === true ? '' : v || ''); if (!s) die(`${what} needs an id (letters, digits, dashes)`); return s; };
const csv = (v) => arr(v).join(', ');

export function addRole(a) {
  ownerOnly('adding a role');
  const o = office(a.office || die('a role needs --office')), rid = id(a.id, 'a role');
  if (roles().some((r) => r.id === rid)) die(`role "${rid}" exists already: role ids are unique across offices`);
  const kind = a.kind || 'build';
  if (!KINDS.includes(kind)) die(`--kind is one of ${KINDS.join(', ')}`);
  const canWrite = a.write === true || a.write === 'true' || (a.write === undefined && kind === 'build');
  const f = p('corp', 'offices', o.id, 'roles', `${rid}.md`);
  write(f, tpl('role.md', {
    title: a.title || rid, kind, write: String(canWrite && kind !== 'review'), when: a.when || `Use for ${o.name || o.id} work.`,
    tools: csv(a.tools) || (canWrite ? 'Read, Grep, Glob, Edit, Write, Bash, PowerShell' : 'Read, Grep, Glob, Bash, PowerShell'), skills: csv(a.skills),
    reports_to: csv(a.reports_to) || (o.lead && o.lead !== rid ? o.lead : 'owner'), hands_off_to: csv(a.hands_off_to), reviews: csv(a.reviews), serves: csv(a.serves), escalates_to: csv(a.escalates_to) || o.lead || 'owner',
    mission: a.mission || `Do the ${o.name || o.id} work you are assigned, well and no further.`,
  }));
  log('add.role', { role: rid, office: o.id });
  return { role: rid, file: path.relative(p(), f), next: 'edit the card, then: den build' };
}

export function addOffice(a) {
  ownerOnly('adding an office');
  const oid = id(a.id, 'an office');
  if (offices().some((o) => o.id === oid)) die(`office "${oid}" exists already`);
  const lead = a.lead && a.lead !== true ? slug(a.lead) : `${oid}-lead`;
  write(p('corp', 'offices', oid, 'office.md'), tpl('office.md', { name: a.name || oid, lead, kpis: csv(a.kpis), mission: a.mission || '' }));
  log('add.office', { office: oid });
  const r = addRole({ office: oid, id: lead, title: a.lead_title || `${a.name || oid} Lead`, kind: 'plan', reports_to: 'owner', escalates_to: 'owner', mission: `Lead ${a.name || oid}: split the work into tasks, assign them, review what comes back.` });
  return { office: oid, lead: r.role, next: `den add role ${oid} <id>, then: den build` };
}

export function addSkill(a) {
  ownerOnly('adding a skill');
  const sid = id(a.id, 'a skill'), f = p('.claude', 'skills', sid, 'SKILL.md');
  if (exists(f)) die(`skill "${sid}" exists already`);
  write(f, tpl('skill.md', { name: sid, description: a.description || `When to use ${sid}: say it in one line.`, tool: a.tool && a.tool !== true ? a.tool : sid }));
  log('add.skill', { skill: sid });
  const out = { skill: sid, file: path.relative(p(), f) };
  if (a.tool !== false && !exists(p('tools', `${a.tool && a.tool !== true ? a.tool : sid}.mjs`))) Object.assign(out, addTool({ id: a.tool && a.tool !== true ? a.tool : sid }));
  return out;
}

export function addTool(a) {
  ownerOnly('adding a tool');
  const tid = id(a.id, 'a tool'), f = p('tools', `${tid}.mjs`);
  if (exists(f)) die(`tool "${tid}" exists already`);
  write(f, tpl('tool.mjs', { name: tid }));
  log('add.tool', { tool: tid });
  return { tool: tid, tool_file: path.relative(p(), f) };
}

/** Names the company. The sample offices stay: change them card by card. */
export function init(a) {
  ownerOnly('init');
  const c = readCard(p('corp', 'company.md'));
  writeCard(c.file, { ...c.data, name: a.name && a.name !== true ? a.name : c.data.name, mission: a.mission && a.mission !== true ? a.mission : c.data.mission }, c.body);
  log('init', { name: company().name });
  return { name: company().name, next: 'den build && den ui' };
}

const SWITCHES = /^switch_[a-z_]+$/;
export function setSwitch(a) {
  ownerOnly('a switch');
  const k = String(a.name || '').startsWith('switch_') ? a.name : `switch_${a.name}`, c = readCard(p('corp', 'company.md'));
  if (!SWITCHES.test(k) || !(k in c.data)) die(`no switch "${k}" (have: ${Object.keys(c.data).filter((x) => SWITCHES.test(x)).join(', ')})`);
  const v = a.value === true || a.value === 'on' || a.value === 'true';
  writeCard(c.file, { ...c.data, [k]: v }, c.body);
  log('switch', { name: k, value: v, by: 'owner' });
  return { [k]: v };
}
