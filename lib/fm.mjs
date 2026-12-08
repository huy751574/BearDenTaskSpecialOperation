// Cards are Markdown files with a FLAT front matter: `key: value` lines, where a value is a string, a number,
// true / false, or an inline list `[a, b, c]`. Nothing nested: a card stays readable and one small parser serves all.

const scalar = (s) => {
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s.replace(/^"(.*)"$/, '$1');
};

const value = (s) => {
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    return inner ? inner.split(',').map((x) => scalar(x.trim())) : [];
  }
  return scalar(s);
};

export function parse(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { data: {}, body: text };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 1 || line.trimStart().startsWith('#')) continue;
    data[line.slice(0, i).trim()] = value(line.slice(i + 1).trim());
  }
  return { data, body: m[2] };
}

const one = (v) => String(v).replace(/[\r\n]+/g, ' ').trim();

export function stringify(data, body = '') {
  const lines = Object.entries(data)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.map((x) => one(x).replace(/,/g, ';')).join(', ')}]` : one(v)}`);
  return `---\n${lines.join('\n')}\n---\n${body.replace(/\r\n/g, '\n')}`;
}
