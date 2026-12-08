// Scorecards, read from the ledger: what each role and each office did, what came back, what it cost.
import { events, roles } from './core.mjs';

const blank = () => ({ assigned: 0, done: 0, returned: 0, reviewed: 0, blocked: 0, runs: 0, cost: 0, gates: 0, gate_fail: 0, reviews_given: 0, proposals: 0 });

export function scores() {
  const byRole = {}, byOffice = {}, officeOf = Object.fromEntries(roles().map((r) => [r.id, r.office]));
  const at = (id) => (byRole[id] ||= blank());
  for (const e of events()) {
    const r = e.role || (e.kind === 'task.assign' ? e.to : null);
    if (e.kind === 'task.assign' || (e.kind === 'task.new' && e.assignee)) at(e.to || e.assignee).assigned++;
    else if (e.kind === 'task.handoff') at(e.to).assigned++;
    else if (e.kind === 'task.approve' && r) { at(r).done++; at(r).reviewed++; if (e.by) at(e.by).reviews_given++; }
    else if (e.kind === 'task.return' && r) { at(r).returned++; at(r).reviewed++; if (e.by) at(e.by).reviews_given++; }
    else if (e.kind === 'task.block' && r) at(r).blocked++;
    else if (e.kind === 'run.end' && r) { at(r).runs++; at(r).cost += e.cost || 0; }
    else if (e.kind === 'gate' && r) { at(r).gates++; if (e.result === 'fail') at(r).gate_fail++; }
    else if (e.kind === 'improve.propose' && e.by) at(e.by).proposals++;
  }
  for (const [id, s] of Object.entries(byRole)) {
    s.cost = Math.round(s.cost * 100) / 100;
    const o = officeOf[id];
    if (!o) continue;
    const t = (byOffice[o] ||= blank());
    for (const k of Object.keys(s)) t[k] = Math.round((t[k] + s[k]) * 100) / 100;
  }
  return { roles: byRole, offices: byOffice };
}
