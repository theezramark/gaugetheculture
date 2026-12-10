#!/usr/bin/env node
// Makes an issue's share picture: public/og/<number>.png (1200 x 630).
// Needs Playwright (https://playwright.dev). Run AFTER `npm run stamp -- <number>`:
//
//   node scripts/stamp-og.cjs 17 "The horse in the mirror" Television [font-folder]
//
// font-folder (optional) holds InstrumentSerif-Regular.ttf and InstrumentSans-Regular.ttf.
// Without it the picture falls back to Georgia and Arial.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const [n, title, topic, fontDir] = process.argv.slice(2);
if (!/^\d+$/.test(n || '') || !title || !topic) {
  console.error('Usage: node scripts/stamp-og.cjs <number> "<title>" <topic> [font-folder]');
  process.exit(1);
}
const stamp = path.resolve('public/stamps', `${n}.svg`);
if (!fs.existsSync(stamp)) { console.error(`${stamp} not found. Run npm run stamp -- ${n} first.`); process.exit(1); }
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const font = (file, name) => fontDir && fs.existsSync(path.join(fontDir, file))
  ? `@font-face{font-family:${name};src:url("file://${path.resolve(fontDir, file)}")}` : '';
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${font('InstrumentSerif-Regular.ttf', 'GSerif')}${font('InstrumentSans-Regular.ttf', 'GSans')}
html,body{margin:0}body{width:1200px;height:630px;background:#150e2e;color:#f5fbd9;display:flex;align-items:center;gap:64px;padding:0 80px;box-sizing:border-box;position:relative;overflow:hidden}
img{width:330px;flex:none;transform:rotate(-4deg)}
.t{flex:1;min-width:0}
.label{font:26px GSans,Arial,sans-serif;color:#ff8a3d;margin:0 0 18px}
h1{font:400 ${title.length > 40 ? 72 : 88}px/1 GSerif,Georgia,serif;letter-spacing:-.02em;margin:0}
p{font:26px GSans,Arial,sans-serif;color:rgba(245,251,217,.72);margin:28px 0 0}
.bar{position:absolute;left:0;right:0;bottom:0;height:12px;background:#ff8a3d}
</style></head><body>
<img src="file://${stamp}" alt="">
<div class="t"><p class="label">No. ${n} · ${esc(topic)}</p><h1>${esc(title)}</h1><p>Gauge the Culture · gaugetheculture.com</p></div>
<div class="bar"></div></body></html>`;
(async () => {
  const tmp = path.resolve(`.og-${n}.html`);
  fs.writeFileSync(tmp, html);
  fs.mkdirSync('public/og', { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.goto(`file://${tmp}`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `public/og/${n}.png` });
  await b.close();
  fs.unlinkSync(tmp);
  console.log(`Wrote public/og/${n}.png`);
})();
