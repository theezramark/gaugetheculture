#!/usr/bin/env node
// GTC Studio, offline. Start it from the repo folder:  npm run studio
// It serves the Studio page to this computer only (127.0.0.1), keeps drafts in studio/drafts/,
// writes issue files into this repo, and runs a fixed set of git commands. No internet needed,
// except for the final `git push`.
//
// Safety: it listens on 127.0.0.1 only, checks the Host header (blocks DNS-rebinding tricks),
// and every API call must carry the random token printed in the terminal, so other websites
// open in your browser cannot use it. It only writes the four kinds of issue files below.
import http from 'node:http';
import { readFile, writeFile, mkdir, readdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const DRAFTS = path.join(HERE, 'drafts');
const PORT = Number(process.env.STUDIO_PORT) || 4322;
const TOKEN = randomBytes(24).toString('hex');
const MAX_BODY = 8 * 1024 * 1024;

// The only files the Studio may write, relative to the repo.
const ALLOWED = [
  /^src\/content\/issues\/\d{1,4}-[a-z0-9-]{1,60}\.md$/,
  /^stamps\/art\/\d{1,4}\.svg$/,
  /^public\/stamps\/\d{1,4}\.svg$/,
  /^public\/og\/\d{1,4}\.png$/,
];

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function tokenOk(req) {
  const t = Buffer.from(String(req.headers['x-studio-token'] || ''));
  const want = Buffer.from(TOKEN);
  return t.length === want.length && timingSafeEqual(t, want);
}
async function body(req) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw Object.assign(new Error('Too large'), { status: 413 }); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Bad JSON'), { status: 400 }); }
}
function git(args) {
  return new Promise((resolve) => {
    const p = spawn('git', args, { cwd: REPO, shell: false });
    let out = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('error', (e) => resolve({ code: 1, out: e.message }));
    p.on('close', (code) => resolve({ code, out: out.trim() }));
  });
}

async function listDrafts() {
  await mkdir(DRAFTS, { recursive: true });
  const out = [];
  for (const f of await readdir(DRAFTS)) {
    if (!/^[a-z0-9]{1,40}\.json$/.test(f)) continue;
    try { out.push(JSON.parse(await readFile(path.join(DRAFTS, f), 'utf8'))); } catch { /* skip a broken file */ }
  }
  return out;
}

const server = http.createServer(async (req, res) => {
  try {
    const host = String(req.headers.host || '');
    if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return send(res, 403, { error: 'Wrong host' });
    const url = new URL(req.url, `http://${host}`);

    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, await readFile(path.join(HERE, 'index.html'), 'utf8'), 'text/html; charset=utf-8');
    }
    if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    if (!tokenOk(req)) return send(res, 401, { error: 'Open the link printed in the terminal (the token is missing or old).' });

    if (req.method === 'GET' && url.pathname === '/api/info') {
      return send(res, 200, { repo: REPO, drafts: await listDrafts() });
    }
    const draft = url.pathname.match(/^\/api\/drafts\/([a-z0-9]{1,40})$/);
    if (draft && req.method === 'PUT') {
      const doc = await body(req);
      if (doc.id !== draft[1]) return send(res, 400, { error: 'Draft id mismatch' });
      await mkdir(DRAFTS, { recursive: true });
      const file = path.join(DRAFTS, `${draft[1]}.json`);
      await writeFile(file + '.tmp', JSON.stringify(doc, null, 2)); await rename(file + '.tmp', file); // never leave half a file
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/save') {
      const { files } = await body(req);
      if (!Array.isArray(files) || files.length > 10) return send(res, 400, { error: 'Bad file list' });
      for (const f of files) if (!ALLOWED.some((re) => re.test(String(f.path)))) return send(res, 400, { error: `Not allowed: ${f.path}` });
      const written = [];
      for (const f of files) {
        const target = path.join(REPO, f.path);
        await mkdir(path.dirname(target), { recursive: true });
        const existed = existsSync(target);
        await writeFile(target, Buffer.from(String(f.data), f.encoding === 'base64' ? 'base64' : 'utf8'));
        written.push(`${existed ? 'Updated' : 'Wrote'} ${f.path}`);
      }
      return send(res, 200, { written });
    }
    if (req.method === 'POST' && url.pathname === '/api/git') {
      const { branch, files, message } = await body(req);
      if (!/^issue-\d{1,4}-[a-z0-9-]{1,50}$/.test(String(branch))) return send(res, 400, { error: 'Bad branch name' });
      if (!Array.isArray(files) || !files.every((f) => ALLOWED.some((re) => re.test(String(f))))) return send(res, 400, { error: 'Bad file list' });
      if (!/^Add issue \d{1,4}$/.test(String(message))) return send(res, 400, { error: 'Bad message' });
      const log = []; let committed = false;
      const run = async (args, okIfFails = false) => { log.push('> git ' + args.join(' ')); const r = await git(args); if (r.out) log.push(r.out); return r.code === 0 || okIfFails; };
      const current = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).out;
      if (current !== branch) {
        await run(['fetch', 'origin'], true); // offline: fails, then we branch from the last known main
        const exists = (await git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
        if (!(await run(exists ? ['switch', branch] : ['switch', '-c', branch, 'origin/main']))) return send(res, 200, { log, committed, pushed: false });
      }
      if (!(await run(['add', '--', ...files]))) return send(res, 200, { log, committed, pushed: false });
      const staged = (await git(['diff', '--cached', '--quiet'])).code !== 0;
      if (staged) { if (!(await run(['commit', '-m', message]))) return send(res, 200, { log, committed, pushed: false }); }
      else log.push('Nothing new to commit.');
      committed = true;
      const pushed = await run(['push', '-u', 'origin', branch]);
      return send(res, 200, { log, committed, pushed });
    }
    return send(res, 404, { error: 'Not found' });
  } catch (err) {
    return send(res, err.status || 500, { error: err.status ? err.message : 'Server error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('\nGTC Studio (offline) is running. Open this link in your browser:\n');
  console.log(`  http://127.0.0.1:${PORT}/?t=${TOKEN}\n`);
  console.log('Keep this window open while you work. Press Ctrl+C to stop.\n');
});
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Try: STUDIO_PORT=4323 npm run studio` : e.message); process.exit(1); });
