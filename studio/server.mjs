#!/usr/bin/env node
// GTC Studio, offline. Start it from the repo folder:  npm run studio
// It serves the Studio page to this computer only (127.0.0.1), keeps drafts in studio/drafts/,
// writes issue files into this repo, and runs a fixed list of git, gh and curl commands. No internet needed,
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

// Drafts are readable files: <number>-<slug>.md and <number>-<slug>.stamp.svg. Published ones move to Published/.
const DRAFT_NAME = /^\d{1,4}-[a-z0-9-]{1,70}\.(md|stamp\.svg)$/;
async function listDrafts() {
  await mkdir(DRAFTS, { recursive: true });
  const files = [];
  for (const f of await readdir(DRAFTS)) if (DRAFT_NAME.test(f)) files.push({ name: f, text: await readFile(path.join(DRAFTS, f), 'utf8') });
  return files;
}
// The only commands the page may run (same list the desktop app uses). Nothing you type ends up in them.
const SLUG = '[a-z0-9-]{1,70}', BR = 'issue-[a-z0-9-]{1,55}';
const FILE = String.raw`(src/content/issues/\d{1,4}-[a-z0-9-]{1,60}\.md|stamps/art/\d{1,4}\.svg|public/stamps/\d{1,4}\.svg|public/og/\d{1,4}\.png)`;
const NODE = 'source ~/.nvm/nvm.sh >/dev/null 2>&1; node';
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COMMANDS = [
  `git status --porcelain --branch`, `gh auth status`, `${esc(NODE)} --version`,
  `git fetch origin`, `git switch -c (${BR}) origin/main \\|\\| git switch \\1`, `git add --( ${FILE})+`,
  `git diff --cached --quiet \\|\\| git commit -m 'Add issue \\d{1,4}'`, `git push -u origin ${BR}`,
  `gh pr view ${BR} --json url --jq \\.url`, `gh pr create --base main --head ${BR} --title 'Issue \\d{1,4}' --body 'Published from GTC Studio\\.'`,
  `gh pr checks ${BR}`, `gh pr merge ${BR} --squash --delete-branch`,
  `curl -s -o /dev/null -w '%\\{http_code\\}' https://gaugetheculture\\.com/issues/${SLUG}/`,
  `${esc(NODE)} scripts/create-broadcast\\.mjs ${SLUG} --yes --from-live`, `git switch main && git pull --ff-only`,
].map((c) => new RegExp(`^${c}$`));
function run(cmd, input) {
  return new Promise((resolve) => {
    const p = spawn('bash', ['-lc', cmd], { cwd: REPO, shell: false });
    let out = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('error', (e) => resolve({ code: 1, out: e.message }));
    p.on('close', (code) => resolve({ code, out: out.trim() }));
    if (input) p.stdin.write(input); p.stdin.end();
  });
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

    if (req.method === 'GET' && url.pathname === '/api/drafts') return send(res, 200, { files: await listDrafts() });
    const dname = url.pathname.match(/^\/api\/drafts\/([^/]+)$/);
    if (dname && req.method === 'PUT') {
      const name = decodeURIComponent(dname[1]); if (!DRAFT_NAME.test(name)) return send(res, 400, { error: 'Bad draft name' });
      const { text } = await body(req); await mkdir(DRAFTS, { recursive: true });
      const file = path.join(DRAFTS, name); await writeFile(file + '.tmp', String(text)); await rename(file + '.tmp', file); // never half a file
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/drafts-rename') {
      const { from, to } = await body(req); if (!DRAFT_NAME.test(String(from)) || !DRAFT_NAME.test(String(to))) return send(res, 400, { error: 'Bad draft name' });
      if (existsSync(path.join(DRAFTS, from))) await rename(path.join(DRAFTS, from), path.join(DRAFTS, to));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/drafts-archive') {
      const { names } = await body(req); if (!Array.isArray(names) || !names.every((n) => DRAFT_NAME.test(String(n)))) return send(res, 400, { error: 'Bad draft name' });
      await mkdir(path.join(DRAFTS, 'Published'), { recursive: true });
      for (const n of names) if (existsSync(path.join(DRAFTS, n))) await rename(path.join(DRAFTS, n), path.join(DRAFTS, 'Published', n));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/run') {
      const { cmd, input } = await body(req);
      if (!COMMANDS.some((re) => re.test(String(cmd)))) return send(res, 400, { error: 'That command is not on the allowed list.' });
      return send(res, 200, await run(String(cmd), input ? String(input) : ''));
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
