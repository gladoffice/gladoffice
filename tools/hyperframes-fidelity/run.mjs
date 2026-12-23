// SPDX-License-Identifier: Apache-2.0
// HyperFrames fidelity harness (docs/spec/video.md, 5 › Fidelity): does our HyperFrames
// export render in the real HyperFrames renderer as our own MP4 export does?
//
// For each sample video (page.ts: fade, move, captions, audio, model3d) the page exports
// our MP4 (export/video) and our HyperFrames zip (export/hyperframes) in Playwright's
// Chromium; the zip is rendered to MP4 by the HyperFrames CLI; frames are taken from both
// at fixed times and compared with ffmpeg's SSIM and a mean absolute difference; the sound
// is compared as a loudness envelope (presence and timing, not samples).
//
// Setup (once; test-only, never an app dependency, not a workspace member):
//   (cd tools/hyperframes-fidelity && npm ci --no-audit --no-fund --ignore-scripts)
// Run from the repository root (needs ffmpeg/ffprobe and bun on PATH; builds page.html into
// dist/ and serves it on :4880):
//   TMPDIR=~/.cache/gladoffice-e2e-tmp node tools/hyperframes-fidelity/run.mjs [OUT] [SAMPLE...]
// OUT defaults to ../tmp/video-hf next to the checkout; a sample's files go to OUT/<sample>/
// (ours.<ext>, hf.zip, hf/ (the unzipped composition), hf.mp4, frames/, compare.json) and
// the table to OUT/report.md. Env: FIDELITY_SSIM (default 0.985), FIDELITY_STEP (seconds,
// default 0.25), FIDELITY_MAX_LOAD (default 30: waits
// for a lower load first), FIDELITY_NO_BUILD=1 (reuse the last build of the page in dist/),
// FIDELITY_URL (use a running server instead of building and starting one).
// The CLI runs with telemetry and update checks off and with Playwright's headless shell
// as its browser (no Chrome download). Its compiler still fetches Google Fonts faces for the
// families our font stacks name as fallbacks without an @font-face (its own behaviour, at
// test time only; the zip itself names no remote address).
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const [outArg, ...only] = process.argv.slice(2)
const OUT = resolve(outArg ?? join(ROOT, '../tmp/video-hf'))
const SSIM_MIN = Number(process.env.FIDELITY_SSIM ?? 0.985)
const STEP = Number(process.env.FIDELITY_STEP ?? 0.25)
const PORT = 4880
const FPS = 30
const MAX_LOAD = Number(process.env.FIDELITY_MAX_LOAD ?? 30)
const CLI = join(HERE, 'node_modules/hyperframes/bin/hyperframes.mjs')
if (!existsSync(CLI)) throw new Error(`no HyperFrames CLI: run npm ci in ${HERE}`)

/** Playwright's headless shell, which the CLI drives instead of downloading a Chrome */
function headlessShell() {
  const exe = chromium.executablePath()
  const shell = exe
    .replace(/chromium-(\d+)/, 'chromium_headless_shell-$1')
    .replace(/chrome-linux64\/chrome$/, 'chrome-headless-shell-linux64/chrome-headless-shell')
  return existsSync(shell) ? shell : exe
}

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { maxBuffer: 256 * 1024 * 1024, ...opts })

/** the page built (the 3D viewer script is a built file only) and served on :4880 */
async function startServer() {
  if (process.env.FIDELITY_URL) return { url: process.env.FIDELITY_URL, stop() {} }
  const vite = [join(ROOT, 'node_modules/vite/bin/vite.js')]
  const config = ['--config', join(HERE, 'vite.config.ts')]
  if (!process.env.FIDELITY_NO_BUILD || !existsSync(join(HERE, 'dist/page.html'))) {
    console.log('building the page')
    run(process.execPath, [...vite, 'build', ...config, '--logLevel', 'warn'], {
      cwd: HERE,
      stdio: 'inherit',
    })
  }
  // a build reads the fonts from `hosted/` beside its assets (packages/fonts/src/urls.ts)
  if (!existsSync(join(HERE, 'dist/hosted')))
    symlinkSync(join(ROOT, 'packages/fonts/hosted'), join(HERE, 'dist/hosted'))
  const server = spawn(process.execPath, [...vite, 'preview', ...config, '--host', '127.0.0.1'], {
    cwd: HERE,
    stdio: 'ignore',
  })
  const url = `http://127.0.0.1:${PORT}/page.html`
  for (let i = 0; ; i++) {
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    if (i > 120) throw new Error('the preview server did not start')
    await new Promise((ok) => setTimeout(ok, 500))
  }
  return { url, stop: () => server.kill() }
}

/** seconds of a file's first stream of a kind, or null without one */
function duration(file, kind) {
  const out = String(
    run('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      `${kind}:0`,
      '-show_entries',
      'stream=duration:format=duration',
      '-of',
      'json',
      file,
    ]),
  )
  const j = JSON.parse(out)
  if (!j.streams?.length) return null
  return Number(j.streams[0].duration ?? j.format.duration)
}

/** every frame of a file as PNGs `dir/0001.png`…, in decoding order (no seeking: a file's
 * own timestamps cannot pick a neighbouring frame) */
function frames(file, dir) {
  mkdirSync(dir, { recursive: true })
  run('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    file,
    '-fps_mode',
    'passthrough',
    join(dir, '%04d.png'),
  ])
  return readdirSync(dir).filter((f) => f.endsWith('.png')).length
}

function spawnSyncSafe(cmd, args) {
  const r = spawnSync(cmd, args, { maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr}`)
  return { stdout: r.stdout, stderr: String(r.stderr) }
}

/** SSIM (All), the mean absolute RGB difference (0–255) and the changed pixels of two PNGs */
function compareFrames(a, b) {
  const s = spawnSyncSafe('ffmpeg', [
    '-nostats',
    '-i',
    a,
    '-i',
    b,
    '-lavfi',
    'ssim',
    '-f',
    'null',
    '-',
  ]).stderr
  const m = /All:([\d.]+)/.exec(s)
  const raw = (f) =>
    spawnSyncSafe('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
      .stdout
  const ra = raw(a),
    rb = raw(b)
  let sum = 0,
    changed = 0
  for (let i = 0; i < ra.length; i += 3) {
    let most = 0
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(ra[i + c] - rb[i + c])
      sum += d
      most = Math.max(most, d)
    }
    if (most > 48) changed++
  }
  const same = ra.length === rb.length
  return {
    ssim: m ? Number(m[1]) : NaN,
    mad: same ? sum / ra.length : NaN,
    // the share of pixels where a channel differs by more than 48 (of 255), in %
    changed: same ? Math.round((changed / (ra.length / 3)) * 1e4) / 100 : NaN,
  }
}

/** loudness (dBFS RMS) per STEP window of a file's sound, mono 8 kHz */
function envelope(file) {
  if (duration(file, 'a') === null) return null
  const pcm = spawnSyncSafe('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    '-ac',
    '1',
    '-ar',
    '8000',
    '-f',
    'f32le',
    '-',
  ]).stdout
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
  const win = Math.round(8000 * STEP)
  const out = []
  for (let i = 0; i < samples.length; i += win) {
    let e = 0
    const end = Math.min(samples.length, i + win)
    for (let j = i; j < end; j++) e += samples[j] ** 2
    out.push(Math.round(10 * Math.log10(e / Math.max(1, end - i) + 1e-12) * 10) / 10)
  }
  return out
}

async function main() {
  // heavy runs wait for a quiet machine (FIDELITY_MAX_LOAD, the 1-minute load average)
  for (;;) {
    const load = Number(/load average: ([\d.]+)/.exec(String(run('uptime')))?.[1] ?? 0)
    if (load < MAX_LOAD) break
    console.log(`load ${load} ≥ ${MAX_LOAD}: waiting`)
    await new Promise((ok) => setTimeout(ok, 30_000))
  }
  mkdirSync(OUT, { recursive: true })
  const glb = run('bun', [join(ROOT, 'e2e/web/scripts/moving-cube.ts')]).toString('base64')
  const server = await startServer()
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  })
  const rows = []
  try {
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.error('page error:', e.message))
    await page.goto(server.url)
    await page.waitForFunction(() => Array.isArray(window.__samples))
    const names = only.length ? only : await page.evaluate(() => window.__samples)
    for (const name of names) {
      const dir = join(OUT, name)
      if (existsSync(dir)) rmSync(dir, { recursive: true })
      mkdirSync(join(dir, 'frames'), { recursive: true })
      console.log(`${name}: exporting`)
      const r = await page.evaluate(
        ([n, g, f]) => window.__fidelity(n, { glb: g, fps: f }),
        [name, glb, FPS],
      )
      const ours = join(dir, `ours.${r.ext}`)
      writeFileSync(ours, Buffer.from(r.video, 'base64'))
      writeFileSync(join(dir, 'hf.zip'), Buffer.from(r.zip, 'base64'))
      run('unzip', ['-q', '-o', join(dir, 'hf.zip'), '-d', join(dir, 'hf')])
      console.log(`${name}: HyperFrames render`)
      const hf = join(dir, 'hf.mp4')
      const t0 = Date.now()
      run(
        process.execPath,
        [
          CLI,
          'render',
          join(dir, 'hf'),
          '-o',
          hf,
          '--fps',
          String(FPS),
          '--quality',
          'delivery',
          '--quiet',
          '--no-wait',
        ],
        {
          cwd: dir,
          stdio: ['ignore', 'inherit', 'inherit'],
          env: {
            ...process.env,
            HYPERFRAMES_NO_TELEMETRY: '1',
            HF_CLI_TELEMETRY_DISABLED: '1',
            DO_NOT_TRACK: '1',
            HYPERFRAMES_NO_UPDATE_CHECK: '1',
            HYPERFRAMES_BROWSER_PATH: headlessShell(),
            TMPDIR: process.env.TMPDIR ?? join(homedir(), '.cache/gladoffice-e2e-tmp'),
          },
        },
      )
      const renderMs = Date.now() - t0
      const dOurs = duration(ours, 'v'),
        dHf = duration(hf, 'v')
      // frame k of both files (30 fps) at each step; the compared pairs are kept in frames/
      const nOurs = frames(ours, join(dir, 'all-ours')),
        nHf = frames(hf, join(dir, 'all-hf'))
      const compared = []
      for (let t = 0; Math.round(t * FPS) < Math.min(nOurs, nHf); t += STEP) {
        const k = Math.round(t * FPS)
        const name = (n) => `${String(n + 1).padStart(4, '0')}.png`
        const tag = t.toFixed(2).padStart(5, '0')
        const a = join(dir, 'frames', `${tag}-ours.png`),
          b = join(dir, 'frames', `${tag}-hf.png`)
        copyFileSync(join(dir, 'all-ours', name(k)), a)
        copyFileSync(join(dir, 'all-hf', name(k)), b)
        compared.push({ t: Number(t.toFixed(2)), frame: k, ...compareFrames(a, b) })
      }
      rmSync(join(dir, 'all-ours'), { recursive: true })
      rmSync(join(dir, 'all-hf'), { recursive: true })
      const sound = { ours: envelope(ours), hf: envelope(hf) }
      const failures = compared.filter((f) => !(f.ssim >= SSIM_MIN))
      const ssims = compared.map((f) => f.ssim)
      const row = {
        name,
        duration: {
          ours: dOurs,
          hf: dHf,
          oursAudio: duration(ours, 'a'),
          hfAudio: duration(hf, 'a'),
        },
        frames: compared.length,
        frameCount: { ours: nOurs, hf: nHf },
        minSsim: Math.min(...ssims),
        meanSsim: ssims.reduce((s, v) => s + v, 0) / ssims.length,
        maxMad: Math.max(...compared.map((f) => f.mad)),
        maxChanged: Math.max(...compared.map((f) => f.changed)),
        failures: failures.map((f) => f.t),
        notes: r.notes,
        lossy: r.lossy,
        renderMs,
      }
      writeFileSync(
        join(dir, 'compare.json'),
        JSON.stringify({ ...row, perFrame: compared, sound }, null, 1),
      )
      rows.push(row)
      console.log(
        `${name}: ${compared.length} frames, SSIM min ${row.minSsim.toFixed(4)} mean ${row.meanSsim.toFixed(4)}, failures ${row.failures.join(' ') || 'none'}`,
      )
    }
  } finally {
    await browser.close()
    server.stop()
  }
  const lines = [
    `HyperFrames fidelity (SSIM ≥ ${SSIM_MIN}, a frame every ${STEP} s)`,
    '',
    '| Sample | Frames | Min SSIM | Mean SSIM | Max MAD | Max changed % | Failures (s) | Video s (ours / HF) | Audio s (ours / HF) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.name} | ${r.frames} | ${r.minSsim.toFixed(4)} | ${r.meanSsim.toFixed(4)} | ${r.maxMad.toFixed(1)} | ${r.maxChanged.toFixed(2)} | ${r.failures.join(', ') || '–'} | ${r.duration.ours?.toFixed(2)} / ${r.duration.hf?.toFixed(2)} | ${r.duration.oursAudio?.toFixed(2) ?? '–'} / ${r.duration.hfAudio?.toFixed(2) ?? '–'} |`,
    ),
  ]
  writeFileSync(join(OUT, 'report.md'), lines.join('\n') + '\n')
  console.log(lines.join('\n'))
  for (const r of rows) {
    const { ours, hf, oursAudio, hfAudio } = r.duration
    const why = [
      r.failures.length && `${r.failures.length} frame(s) under SSIM ${SSIM_MIN}`,
      r.frameCount.ours !== r.frameCount.hf &&
        `${r.frameCount.ours} frames (${ours} s) against ${r.frameCount.hf} (${hf} s)`,
      !oursAudio !== !hfAudio && `no sound in ${oursAudio ? 'the HyperFrames video' : 'ours'}`,
    ].filter(Boolean)
    if (!why.length) continue
    process.exitCode = 1
    console.error(`✗ ${r.name}: ${why.join('; ')}`)
  }
}

await main()
