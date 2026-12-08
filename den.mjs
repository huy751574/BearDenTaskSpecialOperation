#!/usr/bin/env node
// den - the one command of the framework.   den <group> <verb> [positional] [--key value]
import { ACTIONS } from './lib/actions.mjs';
import { DenError } from './lib/core.mjs';

export function parseArgs(argv) {
  const words = [], a = {};
  for (let i = 0; i < argv.length; i++) {
    const w = argv[i];
    if (w.startsWith('--')) {
      const k = w.slice(2).replace(/-/g, '_'), next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) a[k] = true;
      else { a[k] = next === 'true' ? true : next === 'false' ? false : next; i++; }
    } else words.push(w);
  }
  const two = `${words[0]}.${words[1]}`;
  const name = ACTIONS[two] ? two : words[0];
  const rest = words.slice(ACTIONS[two] ? 2 : 1);
  return { name, rest, a };
}

function help() {
  const rows = Object.entries(ACTIONS).filter(([k]) => k !== 'state').map(([k, v]) => `  den ${k.replace('.', ' ')} ${(v.pos || []).map((x) => `<${x}>`).join(' ')} ${v.help || ''}`.trimEnd());
  return `den - run a company of agents from files.\n\n${rows.join('\n')}\n  den ui [--port 4173]\n\nWho acts: --by <role> (default: owner). Inside a harness run the role is fixed.`;
}

async function main() {
  const { name, rest, a } = parseArgs(process.argv.slice(2));
  if (!name || name === 'help' || a.help) return console.log(help());
  if (name === 'ui') return (await import('./lib/server.mjs')).serve(Number(a.port) || 4173);
  const act = ACTIONS[name];
  if (!act) { console.error(`unknown command "${name}". Try: den help`); process.exit(2); }
  (act.pos || []).forEach((k, i) => { if (rest[i] !== undefined && a[k] === undefined) a[k] = rest[i]; });
  try {
    const out = act.fn(a);
    console.log(typeof out === 'string' ? out : Array.isArray(out) && out.every((x) => typeof x === 'string') ? out.join('\n') : JSON.stringify(out, null, 2));
    if (out && out.ok === false) process.exit(1);
  } catch (e) {
    if (!(e instanceof DenError)) throw e;
    console.error(`den: ${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url.toLowerCase().endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop().toLowerCase())) main();
