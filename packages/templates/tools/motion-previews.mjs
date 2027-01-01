#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * The video templates' card pictures (packages/templates/README.md, Motion previews): for each
 * template a poster, `assets/motion/<id>.webp`, a frame at its signature moment, and a clip,
 * `assets/motion/<id>.mp4`, the 3 s from that frame, muted and looping back to it.
 *
 *   node tools/motion-previews.mjs <id…> | --all [--force]
 *
 * The moment comes from `src/motion-previews.json` (id → { t: ms, source }): `plan` (the
 * film's plan names it), `checked` (a person or a review chose it) or `auto`. A template
 * without one is scored: frames every 0.5 s, the fullest settled frame wins
 * (motion-previews-core.mjs), and a sheet of the best candidates goes to
 * .render/motion-sheets/ for a check. Existing files are kept unless --force. The frames are the video export's own, drawn by the
 * CLI (`gladoffice render --time/--every/--around`); ffmpeg encodes them.
 * --all: every template of the categories that open as videos.
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { TEMPLATES_ROOT } from './lib/browser.mjs'
import { CLI } from './lib/render-at-time.mjs'
import {
  CLIP_FPS,
  CLIP_LONG,
  CLIP_MS,
  POSTER_LONG,
  SCORE_LONG,
  SCORE_STEP,
  blendLoop,
  clipArgs,
  clipStart,
  frameDiff,
  frameStats,
  pickMoment,
  posterArgs,
  scaleFor,
} from './motion-previews-core.mjs'

/** the categories that open as videos (docs/spec/shell.md, Category groups) */
export const VIDEO_CATEGORIES = ['video', 'mobile-video', 'social-story']

const args = process.argv.slice(2)
const flag = (k) => {
  const i = args.indexOf(k)
  return i >= 0 && !!args.splice(i, 1)
}
const all = flag('--all')
const force = flag('--force')
const sheets = join(TEMPLATES_ROOT, '.render', 'motion-sheets')
const out = join(TEMPLATES_ROOT, 'assets', 'motion')
const manifestPath = join(TEMPLATES_ROOT, 'src', 'motion-previews.json')

const templateFile = (id) => join(TEMPLATES_ROOT, 'templates', `${id}.json`)
let ids = args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
if (all)
  ids = readdirSync(join(TEMPLATES_ROOT, 'templates'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .filter((id) => {
      // the category sits near the top of a template file
      const head = readFileSync(templateFile(id), 'utf8').slice(0, 400)
      const m = /"category":\s*"([^"]+)"/.exec(head)
      return !!m && VIDEO_CATEGORIES.includes(m[1])
    })
    .sort()
if (!ids.length) {
  console.error('usage: node tools/motion-previews.mjs <id…> | --all [--force]')
  process.exit(2)
}

/** @type {Record<string, { t: number, source: string }>} */
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
/** records one moment, re-reading the file so parallel runs keep each other's entries */
function record(id, entry) {
  const now = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
  now[id] = manifest[id] = entry
  const sorted = Object.fromEntries(
    Object.keys(now)
      .sort()
      .map((k) => [k, now[k]]),
  )
  writeFileSync(manifestPath, JSON.stringify(sorted, null, 1) + '\n')
}

// the browser Playwright installed, unless CHROME_PATH names another
const env = { ...process.env }
if (!env.CHROME_PATH) {
  const { chromium } = await import('playwright')
  const path = chromium.executablePath()
  if (existsSync(path)) env.CHROME_PATH = path
}

/** runs the CLI; its JSON reply */
function cli(...cmd) {
  const r = spawnSync(process.execPath, [CLI, ...cmd, '--json'], {
    encoding: 'utf8',
    env,
    maxBuffer: 64 << 20,
  })
  let reply
  try {
    reply = JSON.parse(r.stdout)
  } catch {
    reply = undefined
  }
  if (r.status !== 0)
    throw new Error(
      `gladoffice ${cmd.slice(0, 2).join(' ')}: ${reply?.message ?? (r.stderr || r.stdout).trim()}`,
    )
  return reply
}

function ffmpeg(list) {
  const r = spawnSync('ffmpeg', list, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr.trim()}`)
}

/** the PNG files a render wrote, by time */
const framesIn = (dir) =>
  readdirSync(dir)
    .flatMap((f) => {
      const m = /-t(\d+)\.png$/.exec(f)
      return m ? [{ file: join(dir, f), t: Number(m[1]) }] : []
    })
    .sort((a, b) => a.t - b.t)

/** the film's length in ms, from `design read` */
function filmLength(glad) {
  const reply = cli('design', 'read', glad)
  const length = reply?.detail?.video?.length ?? reply?.video?.length
  if (typeof length !== 'number') throw new Error('design read gave no video length')
  return length
}

/** scores the film and records the automatic moment; writes the candidates' sheet */
function autoPick(id, glad, work, size, length) {
  const dir = join(work, 'score')
  cli(
    'render',
    glad,
    '--every',
    String(SCORE_STEP),
    '--scale',
    String(scaleFor(...size, SCORE_LONG)),
    '--out',
    dir,
  )
  const frames = framesIn(dir)
  const pngs = frames.map(({ file }) => PNG.sync.read(readFileSync(file)))
  const stats = pngs.map(frameStats)
  const diffs = pngs.slice(0, -1).map((p, i) => frameDiff(p, pngs[i + 1]))
  const { t, candidates } = pickMoment(
    stats,
    diffs,
    frames.map((f) => f.t),
    length,
  )
  // the sheet: the candidates in rank order, left to right, top to bottom
  mkdirSync(sheets, { recursive: true })
  const list = candidates.map((c) => frames.find((f) => f.t === c.t)?.file ?? '')
  const inputs = list.flatMap((file) => ['-i', file])
  const tiles = list.length
  const cols = Math.min(4, tiles)
  const rows = Math.ceil(tiles / cols)
  // xstack refuses a single input, the one candidate of a very short film
  const stack =
    tiles > 1 ? `xstack=inputs=${tiles}:layout=${layout(cols, rows, tiles)}:fill=white` : 'null'
  ffmpeg([
    '-v',
    'error',
    '-y',
    ...inputs,
    '-filter_complex',
    `${list.map((_, i) => `[${i}:v]pad=iw+8:ih+8:4:4:white[p${i}]`).join(';')};${list.map((_, i) => `[p${i}]`).join('')}${stack}`,
    '-frames:v',
    '1',
    join(sheets, `${id}.png`),
  ])
  writeFileSync(join(sheets, `${id}.json`), JSON.stringify({ id, length, candidates }, null, 1))
  return t
}

/** xstack's layout for `tiles` equal tiles in `cols` columns */
function layout(cols, rows, tiles) {
  const cells = []
  for (let i = 0; i < tiles; i++) {
    const c = i % cols
    const r = Math.floor(i / cols)
    const x = c ? Array.from({ length: c }, () => 'w0').join('+') : '0'
    const y = r ? Array.from({ length: r }, () => 'h0').join('+') : '0'
    cells.push(`${x}_${y}`)
  }
  return cells.join('|')
}

/** the poster and the clip from the moment `t` */
function makeFiles(id, glad, work, size, length, t) {
  const start = clipStart(t, length)
  // the poster: the clip's first frame, larger
  const pdir = join(work, 'poster')
  cli(
    'render',
    glad,
    '--time',
    String(start),
    '--scale',
    String(scaleFor(...size, POSTER_LONG)),
    '--out',
    pdir,
  )
  const [poster] = framesIn(pdir)
  if (!poster) throw new Error('no poster frame')
  // the clip: CLIP_MS from the same moment, then its tail blended into its first frame
  const cdir = join(work, 'clip')
  const step = 1000 / CLIP_FPS
  cli(
    'render',
    glad,
    '--around',
    String(start + CLIP_MS / 2),
    '--step',
    String(step),
    '--span',
    String(CLIP_MS),
    '--scale',
    String(scaleFor(...size, CLIP_LONG)),
    '--out',
    cdir,
  )
  const frames = framesIn(cdir).filter((f) => f.t >= start && f.t < start + CLIP_MS)
  if (frames.length < CLIP_FPS) throw new Error(`only ${frames.length} clip frames`)
  const pngs = frames.map(({ file }) => PNG.sync.read(readFileSync(file)))
  blendLoop(pngs.map((p) => p.data))
  const seq = join(work, 'seq')
  mkdirSync(seq, { recursive: true })
  pngs.forEach((p, i) =>
    writeFileSync(join(seq, `${String(i).padStart(3, '0')}.png`), PNG.sync.write(p)),
  )
  mkdirSync(out, { recursive: true })
  ffmpeg(clipArgs(join(seq, '%03d.png'), join(out, `${id}.mp4`)))
  ffmpeg(posterArgs(poster.file, join(out, `${id}.webp`)))
  return {
    start,
    mp4: statSync(join(out, `${id}.mp4`)).size,
    webp: statSync(join(out, `${id}.webp`)).size,
  }
}

let failed = 0
for (const id of ids) {
  const done = existsSync(join(out, `${id}.mp4`)) && existsSync(join(out, `${id}.webp`))
  if (done && !force) {
    console.log(`= ${id}`)
    continue
  }
  const work = mkdtempSync(join(tmpdir(), 'gladoffice-motion-'))
  const began = Date.now()
  try {
    const { width, height } = JSON.parse(readFileSync(templateFile(id), 'utf8'))
    const size = /** @type {[number, number]} */ ([width, height])
    const glad = join(work, 'film.glad')
    cli('design', 'create', '--template', id, '--out', glad, '--force')
    const length = filmLength(glad)
    if (!manifest[id]) {
      record(id, { t: autoPick(id, glad, work, size, length), source: 'auto' })
    }
    const made = makeFiles(id, glad, work, size, length, manifest[id].t)
    console.log(
      `✓ ${id} t=${manifest[id].t} (${manifest[id].source}) clip ${(made.mp4 / 1024).toFixed(0)} KB poster ${(made.webp / 1024).toFixed(0)} KB, ${((Date.now() - began) / 1000).toFixed(0)} s`,
    )
  } catch (err) {
    failed++
    console.error(`✗ ${id}: ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
process.exit(failed ? 1 : 0)
