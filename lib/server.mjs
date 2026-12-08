// The card UI's server: this machine only (127.0.0.1), one page, one endpoint that runs the same actions as the CLI.
// The person at the page is the owner. A random token, handed to the page alone, keeps other web pages from posting here.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { ACTIONS } from './actions.mjs';
import { p, DenError, log } from './core.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
import * as chat from './chat.mjs';
const NOT_FROM_UI = new Set(['state', 'run', 'eval.run', 'improve.test']);

export function handler(token) {
  return (req, res) => {
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    const url = new URL(req.url, 'http://127.0.0.1');
    const host = String(req.headers.host || '').split(':')[0];
    if (host !== '127.0.0.1' && host !== 'localhost') return send(403, { error: 'this page is served to this machine only' });
    if (req.method === 'GET' && url.pathname === '/api/state') {
      if (req.headers['x-den-token'] !== token) return send(403, { error: 'no token' });
      try { return send(200, ACTIONS.state.fn({})); } catch (e) { return send(500, { error: String(e.message) }); }
    }
    if (url.pathname === '/api/chat') {
      if (req.headers['x-den-token'] !== token) return send(403, { error: 'no token' });
      if (req.method === 'GET') return send(200, chat.history());
      let raw = '';
      req.on('data', (d) => { raw += d; if (raw.length > 50_000) req.destroy(); });
      req.on('end', () => {
        let m; try { m = JSON.parse(raw); } catch { return send(400, { error: 'not JSON' }); }
        if (m.reset) return send(200, chat.reset());
        chat.send(m.text, m.model).then((reply) => send(200, { ok: true, reply }), (e) => send(e instanceof DenError ? 400 : 500, { error: String(e.message) }));
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/act') {
      if (req.headers['x-den-token'] !== token) return send(403, { error: 'no token' });
      let raw = '';
      req.on('data', (d) => { raw += d; if (raw.length > 200_000) req.destroy(); });
      req.on('end', () => {
        let m; try { m = JSON.parse(raw); } catch { return send(400, { error: 'not JSON' }); }
        const name = String(m.cmd || ''), a = { ...(m.args || {}) };
        delete a.by; // (the page is the owner)
        if (name === 'run' || name === 'improve.test' || name === 'eval.run') {
          // (a run takes minutes and spends money: it goes on in its own process, the page reads the result from the ledger)
          const argv = [p('den.mjs'), ...name.split('.'), ...[a.id || a.suite].filter(Boolean).map(String)];
          const child = spawn(process.execPath, argv, { cwd: p(), detached: true, stdio: 'ignore' });
          child.unref();
          log('ui.launch', { cmd: name, target: a.id || a.suite });
          return send(200, { ok: true, started: name });
        }
        const act = ACTIONS[name];
        if (!act || NOT_FROM_UI.has(name)) return send(404, { error: `no action "${name}"` });
        try { return send(200, { ok: true, result: act.fn(a) }); }
        catch (e) { if (e instanceof DenError) return send(400, { error: e.message }); return send(500, { error: String(e.message) }); }
      });
      return;
    }
    if (req.method !== 'GET') return send(405, { error: 'GET or POST' });
    const name = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
    const f = p('ui', name);
    if (!TYPES[path.extname(name)] || !fs.existsSync(f)) return send(404, 'not found', 'text/plain');
    let body = fs.readFileSync(f, 'utf8');
    if (name === 'index.html') body = body.replace('__DEN_TOKEN__', token);
    res.writeHead(200, { 'content-type': TYPES[path.extname(name)], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'" });
    res.end(body);
  };
}

export function serve(port = 4173) {
  const token = crypto.randomBytes(24).toString('hex');
  const server = http.createServer(handler(token));
  server.listen(port, '127.0.0.1', () => console.log(`den ui: http://127.0.0.1:${port}  (Ctrl+C stops it)`));
  return server;
}
