#!/usr/bin/env node
// Builds an issue's postage-stamp cover from its artwork. No extra packages needed.
//
//   npm run stamp -- 17
//
// Reads   stamps/art/17.svg   (the flat artwork, 328 x 428, see stamps/README.md)
// Writes  public/stamps/17.svg (cream perforated frame + artwork + the issue number)
// Then set `cover: /stamps/17.svg` in the issue's front matter.
//
// The share picture (public/og/17.png, 1200 x 630) is made by scripts/stamp-og.cjs,
// which needs Playwright. Ask Claude to run it, or install Playwright yourself.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const W = 400, H = 500, B = 36;          // stamp size and cream border
const PW = W - 2 * B, PH = H - 2 * B;   // artwork panel: 328 x 428
const CREAM = '#f5fbd9';

// Chunky rounded digits drawn as thick strokes on a 60 x 90 grid (an original digit set).
const DIGITS = {
  0: 'M30 8C12 8 9 30 9 45S12 82 30 82 51 60 51 45 48 8 30 8Z',
  1: 'M16 24L33 10V82',
  2: 'M11 27C11 14 21 8 30 8 42 8 50 16 50 28 50 42 37 52 11 82H51',
  3: 'M12 17C18 11 24 8 31 8 43 8 50 16 50 26S43 43 30 43C44 43 51 51 51 62 51 75 42 82 30 82 22 82 15 79 10 73',
  4: 'M40 82V8L9 60H53',
  5: 'M48 10H17L13 43C19 38 25 37 31 37 44 37 51 47 51 59 51 72 42 82 29 82 21 82 14 79 9 73',
  6: 'M46 14C41 10 36 8 31 8 16 8 9 26 9 49S16 82 30 82 51 72 51 60 44 39 31 39C20 39 12 46 10 54',
  7: 'M9 10H51L24 82',
  8: 'M30 43C18 43 12 36 12 26S19 8 30 8 48 15 48 26 42 43 30 43C17 43 9 51 9 62S17 82 30 82 51 74 51 62 43 43 30 43Z',
  9: 'M14 76C19 80 24 82 29 82 44 82 51 64 51 41S44 8 30 8 9 18 9 30 16 51 29 51C40 51 48 44 50 36',
};

function numberSvg(n, color) {
  const s = String(n).padStart(2, '0');
  const scale = 0.62, adv = 62;
  const width = s.length * adv * scale;
  const x0 = B + PW - width - 14, y0 = B + 16;
  const paths = [...s].map((d, i) =>
    `<path d="${DIGITS[d]}" transform="translate(${(x0 + i * adv * scale).toFixed(1)} ${y0}) scale(${scale})"/>`).join('');
  return `<g fill="none" stroke="${color}" stroke-width="15" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`;
}

function perforations() {
  // Half-circles bitten out of every edge, like a real stamp.
  const r = 11, step = 30, out = [];
  for (let x = step / 2 + 5; x < W; x += step) out.push(`<circle cx="${x}" cy="0" r="${r}"/><circle cx="${x}" cy="${H}" r="${r}"/>`);
  for (let y = step / 2 + 5; y < H; y += step) out.push(`<circle cx="0" cy="${y}" r="${r}"/><circle cx="${W}" cy="${y}" r="${r}"/>`);
  return out.join('');
}

export function buildStamp(artSvg, n) {
  const view = artSvg.match(/viewBox="([^"]+)"/)?.[1];
  if (view !== `0 0 ${PW} ${PH}`) throw new Error(`The artwork must use viewBox="0 0 ${PW} ${PH}" (found "${view}").`);
  const numberColor = artSvg.match(/data-number-color="([^"]+)"/)?.[1] ?? CREAM;
  const inner = artSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>
  <mask id="perf"><rect width="${W}" height="${H}" fill="#fff"/><g fill="#000">${perforations()}</g></mask>
  <clipPath id="panel"><rect x="${B}" y="${B}" width="${PW}" height="${PH}"/></clipPath>
</defs>
<g mask="url(#perf)"><rect width="${W}" height="${H}" fill="${CREAM}"/></g>
<g clip-path="url(#panel)"><svg x="${B}" y="${B}" width="${PW}" height="${PH}" viewBox="0 0 ${PW} ${PH}">${inner}</svg></g>
${numberSvg(n, numberColor)}
</svg>
`;
}

// Command line: npm run stamp -- <issue number> [art file name]
if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2]);
  if (!Number.isInteger(n) || n < 1) {
    console.error('Give the issue number, e.g.: npm run stamp -- 17');
    process.exit(1);
  }
  const artName = process.argv[3] ?? String(n);
  const art = await readFile(`stamps/art/${artName}.svg`, 'utf8').catch(() => {
    console.error(`stamps/art/${artName}.svg not found. Put the artwork there first (see stamps/README.md).`);
    process.exit(1);
  });
  await mkdir('public/stamps', { recursive: true });
  await writeFile(`public/stamps/${n}.svg`, buildStamp(art, n));
  console.log(`Wrote public/stamps/${n}.svg. Set "cover: /stamps/${n}.svg" in the issue's front matter.`);
}
