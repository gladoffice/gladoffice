#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Contact sheet of pixel assets (README.md in this folder): one self-contained HTML page with,
// per asset, the built SVG at 4×, the art at 1× and at the 240 px integer scale, the
// four-shade (moss-4) version, every frame, each clip playing at its fps, and a tiling
// preview for tiles; then each `.pxmap` drawn from the assets.
//   node tools/svg-assets/pixel/preview.mjs <file.px | folder>... [--map <file.pxmap>]...
//     --out <sheet.html> [--palettes dir]
// Assets with errors are listed at the top and left out. Open the page in any browser.

import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collectPx, compilePx, loadPalettes, mossLevel, paletteColours, parseGrid } from './px.mjs'
import { takeFlag } from './build.mjs'

const MOSS = paletteColours(loadPalettes()['moss-4'])

/** Parses a `.pxmap`: `cell: WxH`, `zoom: n`, `legend:` (`  a = <asset id>`), `rows:` and the rows. */
export function parsePxmap(text, name = 'map') {
  const map = { name, cell: [16, 16], zoom: 3, legend: {}, rows: [] }
  let mode = 'header'
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '')
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (line === 'legend:' || line === 'rows:') {
      mode = line.slice(0, -1)
      continue
    }
    if (mode === 'rows') map.rows.push(line.trim())
    else if (mode === 'legend') {
      const m = /^\s+(\S)\s*=\s*(\S+)$/.exec(raw)
      if (!m) throw new Error(`${name}: bad legend line "${line}"`)
      map.legend[m[1]] = m[2] === 'none' ? null : m[2]
    } else {
      const m = /^(cell|zoom):\s*(\S+)$/.exec(line)
      if (!m) throw new Error(`${name}: expected cell:, zoom:, legend: or rows:, not "${line}"`)
      if (m[1] === 'cell') map.cell = parseGrid(m[2]) ?? map.cell
      else map.zoom = Math.max(1, Number(m[2]) || 3)
    }
  }
  return map
}

/** The data the page draws: assets with their frames as colour grids, and the maps. */
export function sheetData(files, mapFiles, palettes) {
  const assets = []
  const failed = []
  for (const file of files) {
    const r = compilePx(readFileSync(file, 'utf8'), palettes, { expectId: basename(file, '.px') })
    if (!r.svg) {
      failed.push({
        file,
        errors: r.errors.map((p) => `[${p.rule}]${p.line ? ` line ${p.line}` : ''} ${p.message}`),
      })
      continue
    }
    const a = r.asset
    const colours = paletteColours(palettes[a.palette])
    const index = []
    const hex = (ref) => {
      if (ref === null) return 0
      const c = colours.get(ref)
      let i = index.indexOf(c)
      if (i === -1) i = index.push(c) - 1
      return i + 1
    }
    const frames = a.frames.map((f) => ({
      name: f.name ?? 'pixels',
      px: f.pixels.map((row) => row.map(hex)),
    }))
    assets.push({
      id: a.id,
      name: a.name,
      grid: a.grid,
      palette: a.palette,
      tile: a.tile,
      fps: a.fps,
      clips: a.clips,
      colours: index,
      moss: index.map(mossHex),
      frames,
      svg: `data:image/svg+xml;base64,${Buffer.from(r.svg).toString('base64')}`,
      bytes: Buffer.byteLength(r.svg),
      warnings: r.warnings.map((p) => `[${p.rule}] ${p.message}`),
    })
  }
  const maps = mapFiles.map((f) => parsePxmap(readFileSync(f, 'utf8'), basename(f)))
  return { assets, failed, maps }
}

function mossHex(hex) {
  return [MOSS.get('moss.deep'), MOSS.get('moss.shade'), MOSS.get('moss'), MOSS.get('moss.light')][
    mossLevel(hex)
  ]
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pixel contact sheet</title>
<style>
:root { --bg: #ecebe6; --card: #fbfaf7; --ink: #23212b; --muted: #6b6878; --line: #d6d3cb; }
body.dark { --bg: #1e1d24; --card: #2a2932; --ink: #ecebf2; --muted: #a09eae; --line: #3c3a46; }
body { margin: 0; padding: 16px; background: var(--bg); color: var(--ink); font: 13px/1.4 system-ui, sans-serif; }
h1 { font-size: 18px; margin: 0 0 8px; } h2 { font-size: 14px; margin: 0 0 4px; }
.cards { display: flex; flex-wrap: wrap; gap: 16px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 12px; max-width: 100%; box-sizing: border-box; }
.row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; margin-top: 8px; }
figure { margin: 0; } figcaption { color: var(--muted); font-size: 11px; }
canvas, img { image-rendering: pixelated; display: block; background: repeating-conic-gradient(#0000 0 25%, #8882 0 50%) 0 0 / 8px 8px; }
.meta, .warn { color: var(--muted); } .warn { color: #b3552e; } .fail { color: #c23b30; }
button { font: inherit; cursor: pointer; }
</style></head>
<body>
<h1>Pixel contact sheet</h1>
<p class="meta"><span id="count"></span> <button id="theme" type="button">Dark background</button></p>
<div id="failed"></div>
<div id="maps" class="cards"></div>
<div id="cards" class="cards" style="margin-top:16px"></div>
<script>
const DATA = __DATA__;
const byId = Object.fromEntries(DATA.assets.map((a) => [a.id, a]));
function draw(canvas, a, frame, scale, colours, ox = 0, oy = 0) {
  const g = canvas.getContext('2d');
  frame.px.forEach((row, y) => row.forEach((c, x) => {
    if (!c) return;
    g.fillStyle = colours[c - 1];
    g.fillRect(ox + x * scale, oy + y * scale, scale, scale);
  }));
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function fig(el, label) { const f = document.createElement('figure'); f.append(el); const c = document.createElement('figcaption'); c.textContent = label; f.append(c); return f; }
function sprite(a, frame, scale, colours = a.colours) { const [w, h] = a.grid; const c = canvas(w * scale, h * scale); draw(c, a, frame, scale, colours); return c; }
function tiling(a) {
  const t = a.tile; if (!t) return null;
  const p = t.piece ?? '';
  if (p === 'sheet' && a.grid[0] % 3 === 0 && a.grid[1] % 3 === 0) return nineSlice(a);
  const horiz = t.kind === 'wrap-x' || (/top|bottom|middle/.test(p) && !/left|right/.test(p)) || (t.kind === 'slice3' && p === 'middle');
  const vert = t.kind === 'strip-y' || (/left|right/.test(p) && !/top|bottom|corner/.test(p) && t.kind !== 'slice3');
  const [nx, ny] = t.kind === 'fill' || p === 'fill' ? [3, 3] : horiz ? [3, 1] : vert ? [1, 3] : [0, 0];
  if (!nx) return null;
  const s = a.grid[0] * nx > 300 ? 1 : 3; const [w, h] = a.grid;
  const c = canvas(w * nx * s, h * ny * s);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) draw(c, a, a.frames[0], s, a.colours, i * w * s, j * h * s);
  return fig(c, 'tiled ' + nx + '×' + ny);
}
function nineSlice(a) {
  // the sheet's 3×3 pieces laid out 5 wide and 4 high: corners once, edges and fill repeated
  const pw = a.grid[0] / 3, ph = a.grid[1] / 3, s = 3, nx = 5, ny = 4;
  const c = canvas(pw * nx * s, ph * ny * s);
  const g = c.getContext('2d');
  const src = sprite(a, a.frames[0], s);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const si = i === 0 ? 0 : i === nx - 1 ? 2 : 1, sj = j === 0 ? 0 : j === ny - 1 ? 2 : 1;
    g.drawImage(src, si * pw * s, sj * ph * s, pw * s, ph * s, i * pw * s, j * ph * s, pw * s, ph * s);
  }
  return fig(c, '9-slice 5×4 pieces');
}
function player(a, name, frames) {
  const [w, h] = a.grid; const s = 4; const c = canvas(w * s, h * s); let i = 0;
  const tick = () => { c.getContext('2d').clearRect(0, 0, c.width, c.height); draw(c, a, a.frames.find((f) => f.name === frames[i % frames.length]), s, a.colours); i++; };
  tick(); setInterval(tick, 1000 / (a.fps || 8));
  return fig(c, 'clip ' + name + ' @' + a.fps + 'fps');
}
function card(a) {
  const el = document.createElement('section'); el.className = 'card';
  const [w, h] = a.grid;
  el.innerHTML = '<h2></h2><div class="meta"></div>';
  el.querySelector('h2').textContent = a.id;
  el.querySelector('.meta').textContent = a.name + ' · ' + w + '×' + h + ' · ' + a.palette + ' · ' + a.frames.length + ' frame(s) · SVG ' + a.bytes + ' B' + (a.tile ? ' · tile ' + [a.tile.kind, a.tile.set, a.tile.piece].filter(Boolean).join(' ') : '');
  for (const warning of a.warnings) { const p = document.createElement('div'); p.className = 'warn'; p.textContent = warning; el.append(p); }
  const row = document.createElement('div'); row.className = 'row';
  const img = document.createElement('img'); img.src = a.svg; img.width = w * 4; img.height = h * 4; img.alt = a.id;
  row.append(fig(img, 'SVG 4×'), fig(sprite(a, a.frames[0], 1), '1×'));
  const k240 = Math.max(1, Math.floor(240 / Math.max(w, h)));
  row.append(fig(sprite(a, a.frames[0], k240), '240 px box (' + k240 + '×)'));
  row.append(fig(sprite(a, a.frames[0], 4, a.moss), 'moss-4 4×'));
  const t = tiling(a); if (t) row.append(t);
  el.append(row);
  if (a.frames.length > 1) {
    const strip = document.createElement('div'); strip.className = 'row';
    for (const f of a.frames) strip.append(fig(sprite(a, f, 4), f.name));
    el.append(strip);
    const clips = document.createElement('div'); clips.className = 'row';
    for (const [name, frames] of Object.entries(a.clips)) clips.append(player(a, name, frames));
    el.append(clips);
  }
  return el;
}
function mapCard(m) {
  const el = document.createElement('section'); el.className = 'card';
  el.innerHTML = '<h2></h2>'; el.querySelector('h2').textContent = 'map ' + m.name;
  const [cw, ch] = m.cell; const cols = Math.max(...m.rows.map((r) => r.length)); const s = m.zoom;
  const c = canvas(cols * cw * s, m.rows.length * ch * s);
  const missing = new Set();
  m.rows.forEach((row, y) => [...row].forEach((ch2, x) => {
    const id = m.legend[ch2]; if (!id) return;
    const a = byId[id]; if (!a) { missing.add(id); return; }
    draw(c, a, a.frames[0], s, a.colours, x * cw * s, y * ch * s);
  }));
  el.append(fig(c, m.zoom + '×'));
  if (missing.size) { const p = document.createElement('div'); p.className = 'warn'; p.textContent = 'not found: ' + [...missing].join(', '); el.append(p); }
  return el;
}
document.getElementById('count').textContent = DATA.assets.length + ' assets, ' + DATA.failed.length + ' with errors, ' + DATA.maps.length + ' maps.';
for (const f of DATA.failed) { const p = document.createElement('p'); p.className = 'fail'; p.textContent = 'FAIL ' + f.file + ': ' + f.errors.join('; '); document.getElementById('failed').append(p); }
for (const m of DATA.maps) document.getElementById('maps').append(mapCard(m));
for (const a of DATA.assets) document.getElementById('cards').append(card(a));
document.getElementById('theme').onclick = () => document.body.classList.toggle('dark');
</script>
</body></html>
`

export function sheetHtml(data) {
  return PAGE.replace('__DATA__', JSON.stringify(data).replace(/</g, '\\u003c'))
}

function main(argv) {
  const args = [...argv]
  const out = takeFlag(args, '--out')
  const paletteDir = takeFlag(args, '--palettes')
  const maps = []
  for (let m = takeFlag(args, '--map'); m; m = takeFlag(args, '--map')) maps.push(m)
  if (!args.length || !out) {
    console.error('usage: preview.mjs <file.px | folder>... [--map file.pxmap]... --out sheet.html')
    return 2
  }
  const data = sheetData(collectPx(args), maps, loadPalettes(paletteDir))
  writeFileSync(out, sheetHtml(data))
  console.log(
    `wrote ${out}: ${data.assets.length} assets, ${data.failed.length} with errors, ${data.maps.length} maps`,
  )
  return data.failed.length ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
