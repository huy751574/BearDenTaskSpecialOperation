#!/usr/bin/env node
// {{name}} - one job, done by a script so it is done the same way every time.
// Usage: node tools/{{name}}.mjs [--flag value]
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, w, i, all) => (w.startsWith('--') ? [...acc, [w.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));

if (args.help) {
  console.log('{{name}}: describe the job, the flags and the output here.');
  process.exit(0);
}

// Do the job. Print a result a person and an agent can both read; exit non-zero when it failed.
console.log(JSON.stringify({ tool: '{{name}}', args }, null, 2));
