// SPDX-License-Identifier: Apache-2.0
// The CLI's addon gives the WASM path's result (docs/spec/native-compute.md, The command line,
// Same result), each by the desktop's rule, on photo-, logo- and scan-like pictures and on
// music- and speech-like sound, through the CLI's own commands and format functions. The
// parity tests need a built addon in GLADOFFICE_NATIVE_ADDON (CI builds the Linux x64 one),
// and the AVIF one a Chrome, Chromium or Edge (the CLI's own search: CHROME_PATH, then the
// usual install places, src/browser-path.ts; cli-native.yml gives Ubuntu on Arm Playwright's
// Chromium, the other runners' images carry Chrome or Edge); without the addon they are
// skipped, and the fallback test still runs.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import type { TraceRequest, TraceResult } from '@gladoffice/trace-wasm'
import { VERSION } from '../src/cli'
import { encodeSound } from '../src/formats/audio'
import { findBrowser } from '../src/formats/diagrams'
import type { PictureBrowser } from '../src/formats/image-browser'
import { svgTracer } from '../src/formats/svg-trace'
import { installNativeHost, loadNativeAddon } from '../src/native-addon'
import type { CommandContext } from '../src/registry'
import { run, tempDir } from './helpers'

const ADDON = process.env.GLADOFFICE_NATIVE_ADDON
const addon = ADDON ? loadNativeAddon(VERSION) : null
const LINUX = process.platform === 'linux'
const LINUX_X64 = LINUX && process.arch === 'x64'
// the photos tracked in git: the fly-through's planet maps (NASA imagery, 2048 × 1024 WebP);
// the pictures in the Office fixtures are flat drawings
const BODIES = fileURLToPath(
  new URL('../../artboard/src/fly-through/space/bodies/', import.meta.url),
)
// (earth-2k's flat sea and black poles count as a graphic, which the web encoder takes)
const PHOTOS = ['mercury-2k', 'moon-2k', 'mars-2k', 'jupiter-2k']
const dir = tempDir()
const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }

/** the commands the addon ran, so a silent fallback cannot pass for native */
const calls: string[] = []
const counted =
  addon &&
  (Object.fromEntries(
    Object.entries(addon).map(([name, value]) => [
      name,
      typeof value === 'function' && name.startsWith('native_')
        ? (...args: unknown[]) => (
            calls.push(name),
            (value as (...a: unknown[]) => unknown)(...args)
          )
        : value,
    ]),
  ) as typeof addon)

const useWasm = () =>
  installNativeHost(VERSION, () =>
    loadNativeAddon(VERSION, { ...process.env, GLADOFFICE_WASM_ONLY: '1' }),
  )
const useNative = () => installNativeHost(VERSION, () => counted)

/** both paths' answers, WASM first */
async function both<T>(job: () => Promise<T>): Promise<[T, T]> {
  useWasm()
  const wasm = await job()
  useNative()
  calls.length = 0
  const native = await job()
  return [wasm, native]
}

let warned: ReturnType<typeof vi.spyOn>[] = []
beforeEach(() => {
  warned = [
    vi.spyOn(console, 'warn'),
    vi.spyOn(console, 'error'),
    vi.spyOn(process.stderr, 'write'),
  ]
})
afterEach(() => {
  // a native refusal falls back with a warning: none may have happened
  for (const spy of warned) expect(spy).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})
afterAll(() => installNativeHost(VERSION))

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** fractal value noise in 0–1, smooth over `cell` px */
function noise(seed: number, cell: number, octaves = 5) {
  const next = random(seed)
  const grid = Array.from({ length: octaves }, () => Float32Array.from({ length: 64 * 64 }, next))
  return (x: number, y: number) => {
    let sum = 0
    let weight = 0
    for (let o = 0, f = 1 / cell, a = 1; o < octaves; o++, f *= 2, a /= 2) {
      const [gx, gy] = [x * f, y * f]
      const [ix, iy] = [Math.floor(gx), Math.floor(gy)]
      const s = (t: number) => t * t * (3 - 2 * t)
      const [u, v] = [s(gx - ix), s(gy - iy)]
      const at = (i: number, j: number) => grid[o]![(((j & 63) * 64) | (i & 63)) >>> 0]!
      const top = at(ix, iy) * (1 - u) + at(ix + 1, iy) * u
      const bottom = at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u
      sum += a * (top * (1 - v) + bottom * v)
      weight += a
    }
    return sum / weight
  }
}

type Paint = (x: number, y: number) => [number, number, number, number]

function picture(width: number, height: number, paint: Paint, samples = 1) {
  const png = new PNG({ width, height })
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0]
      for (let sy = 0; sy < samples; sy++)
        for (let sx = 0; sx < samples; sx++) {
          const c = paint(x + (sx + 0.5) / samples, y + (sy + 0.5) / samples)
          for (let k = 0; k < 4; k++) sum[k]! += c[k]!
        }
      png.data.set(
        Uint8ClampedArray.from(sum, (v) => v / samples ** 2),
        (y * width + x) * 4,
      )
    }
  return new Uint8Array(PNG.sync.write(png))
}

/** a landscape: sky, a sun, hills with texture, a lake, sensor noise */
function photo(width: number, height: number) {
  const [hill, grass, cloud, grain] = [noise(1, 160), noise(2, 24), noise(3, 90), random(4)]
  return picture(width, height, (x, y) => {
    const [u, v] = [x / width, y / height]
    const ridge = 0.45 + 0.18 * hill(x, 0) - 0.05 * Math.sin(u * 7)
    const n = (grain() - 0.5) * 10
    let c: number[]
    if (v < ridge) {
      const sun = Math.max(0, 1 - Math.hypot(u - 0.72, v - 0.18) * 9)
      const sky = [70 + 120 * v, 120 + 100 * v, 210 + 30 * v]
      const white = Math.max(0, cloud(x, y * 2) - 0.55) * 2.5
      c = sky.map((s) => s + (255 - s) * Math.min(1, white + sun * sun))
    } else if (v < 0.78) {
      const g = grass(x, y)
      const shade = 0.6 + 0.4 * (1 - (v - ridge) / (0.78 - ridge))
      c = [(60 + 90 * g) * shade, (90 + 110 * g) * shade, (30 + 40 * g) * shade]
    } else {
      const ripple = 0.5 + 0.5 * Math.sin(y * 0.9 + 6 * grass(x * 0.3, y))
      c = [40 + 50 * ripple, 80 + 60 * ripple, 120 + 60 * ripple]
    }
    return [c[0]! + n, c[1]! + n, c[2]! + n, 255]
  })
}

/** flat colours on white, smooth edges: a ring, a rounded square, a triangle, a bar */
function logo(size: number) {
  return picture(
    size,
    size,
    (x, y) => {
      const [u, v] = [x / size, y / size]
      const d = Math.hypot(u - 0.3, v - 0.3)
      if (d > 0.14 && d < 0.22) return [230, 57, 70, 255]
      const [qx, qy] = [Math.abs(u - 0.7) - 0.12, Math.abs(v - 0.3) - 0.12]
      if (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) < 0.05) return [29, 53, 87, 255]
      if (v > 0.55 && v < 0.85 && Math.abs(u - 0.3) < (v - 0.55) * 0.6) return [69, 123, 157, 255]
      if (v > 0.62 && v < 0.78 && u > 0.55 && u < 0.9) return [244, 162, 97, 255]
      return [255, 255, 255, 255]
    },
    4,
  )
}

/** handwriting-like ink on paper: lines of words, an underline, a loop, paper texture and noise */
function scan(width: number, height: number) {
  const [paper, grain, ink] = [noise(5, 200, 3), random(6), noise(7, 3, 2)]
  const words = random(8)
  const strokes: [number, number, number, number][] = []
  for (let line = 0; line < 14; line++)
    for (let x = 60; x < width - 120;) {
      const w = 30 + words() * 90
      strokes.push([x, 90 + line * 70, w, 6 + words() * 4])
      x += w + 18 + words() * 14
    }
  return picture(width, height, (x, y) => {
    let dark = 0
    for (const [sx, sy, w, h] of strokes)
      if (x > sx && x < sx + w && Math.abs(y - sy - 4 * Math.sin((x - sx) / 7)) < h / 2) dark = 1
    if (Math.abs(y - (height - 120) - 10 * Math.sin(x / 40)) < 2.5 && x > 80 && x < width - 80)
      dark = 1
    if (Math.abs(Math.hypot(x - width * 0.75, y - height * 0.8) - 60) < 3) dark = 1
    const base = 238 + 12 * paper(x, y) + (grain() - 0.5) * 8
    const tone = dark ? 35 + 40 * ink(x, y) : base
    return [tone, tone, tone + (dark ? 12 : -6), 255]
  })
}

/** music: chords of decaying harmonic notes, panned, over a little noise */
function music(rate: number, seconds: number): Float32Array[] {
  const left = new Float32Array(rate * seconds)
  const right = new Float32Array(rate * seconds)
  const hiss = random(9)
  const chords = [
    [220, 277.2, 329.6],
    [196, 246.9, 293.7],
    [174.6, 220, 261.6],
    [164.8, 207.7, 246.9],
  ]
  for (let i = 0; i < left.length; i++) {
    const t = i / rate
    const beat = t % 0.5
    const notes = chords[Math.floor(t / 2) % chords.length]!
    let l = 0
    let r = 0
    notes.forEach((f, n) => {
      const env = Math.exp(-beat * 4) * 0.18
      const tone =
        Math.sin(2 * Math.PI * f * t) +
        0.5 * Math.sin(4 * Math.PI * f * t) +
        0.25 * Math.sin(6 * Math.PI * f * t)
      l += env * tone * (1 - n * 0.3)
      r += env * tone * (0.4 + n * 0.3)
    })
    const n = (hiss() - 0.5) * 0.01
    left[i] = l + n
    right[i] = r + n
  }
  return [left, right]
}

/** speech-like: a voiced buzz through moving formants, in syllables with pauses */
function speech(rate: number, seconds: number): Float32Array[] {
  const out = new Float32Array(rate * seconds)
  const breath = random(10)
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    const syllable = (t * 4) % 1
    const on = Math.floor(t * 4) % 5 !== 4 && syllable < 0.75
    const pitch = 120 + 25 * Math.sin(t * 3)
    const formant = 500 + 400 * Math.sin(t * 11)
    let v = 0
    for (let h = 1; h * pitch < rate / 2 && h < 30; h++)
      v += Math.sin(2 * Math.PI * h * pitch * t) / (1 + Math.abs(h * pitch - formant) / 150)
    out[i] = on ? 0.15 * v * Math.sin(Math.PI * (syllable / 0.75)) : (breath() - 0.5) * 0.004
  }
  return [out]
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b))
const latin = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 256)).toString('latin1')

/** the desktop's MP3 rule: byte for byte on Linux; elsewhere the length, header and Xing tag */
function expectSameMp3(wasm: Uint8Array, native: Uint8Array, what: string) {
  if (LINUX) expect(sameBytes(native, wasm), what).toBe(true)
  expect(native.length, what).toBe(wasm.length)
  expect([...native.subarray(0, 4)], what).toEqual([...wasm.subarray(0, 4)])
  expect(latin(wasm), what).toContain('Xing')
  expect(latin(native).indexOf('Xing'), what).toBe(latin(wasm).indexOf('Xing'))
}

describe.skipIf(!ADDON)(
  'native parity (skipped without a built addon in GLADOFFICE_NATIVE_ADDON)',
  () => {
    it('loads the addon named by GLADOFFICE_NATIVE_ADDON', () => {
      // a set variable must not skip silently: a stale or broken build fails here
      expect(addon, `${ADDON} did not load as version ${VERSION}`).not.toBeNull()
      expect(addon!.caps()).toMatchObject({ imageEncode: ['avif'], trace: true, mp3: true })
    })

    it('native MP3 is the WASM file', { timeout: 300_000 }, async () => {
      const wav = (name: string, channels: Float32Array[], rate: number) => {
        const path = join(dir, `${name}.wav`)
        writeFileSync(path, writeWav(channels, rate))
        return path
      }
      const sounds = [
        { name: 'music', wav: wav('music', music(44100, 8), 44100), flags: [] },
        { name: 'music-128', wav: join(dir, 'music.wav'), flags: ['--bitrate', '128'] },
        { name: 'speech', wav: wav('speech', speech(44100, 6), 44100), flags: ['--bitrate', '96'] },
        { name: 'music-48k', wav: wav('music48', music(48000, 4), 48000), flags: [] },
      ]
      for (const { name, wav: path, flags } of sounds) {
        const [wasm, native] = await both(async () => {
          const out = join(dir, `${name}-${calls.length}-${Math.random()}.mp3`)
          const r = await run(['audio', 'render', path, '--out', out, ...flags, '--json'], {
            cwd: dir,
            env,
          })
          expect(r.code, r.stdout + r.stderr).toBe(0)
          expect(r.stderr, name).toBe('')
          return new Uint8Array(readFileSync(out))
        })
        expect(calls, name).toEqual(['native_mp3_encode'])
        expectSameMp3(wasm, native, name)
      }
      // written back into itself an MP3 keeps its own rate and channels: the low MPEG-2 and
      // 2.5 rates go to the addon too (audio.md, Bitrate)
      const low = [
        { name: 'speech 22.05 kHz mono 64', channels: speech(22050, 6), rate: 22050, kbps: 64 },
        { name: 'speech 16 kHz mono 32', channels: speech(16000, 6), rate: 16000, kbps: 32 },
        { name: 'music 8 kHz stereo 24', channels: music(8000, 6), rate: 8000, kbps: 24 },
        { name: 'music 24 kHz stereo', channels: music(24000, 4), rate: 24000, kbps: 0 },
      ]
      for (const { name, channels, rate, kbps } of low) {
        const [wasm, native] = await both(() =>
          encodeSound(channels, rate, 'mp3', { kbps, inPlace: true }),
        )
        expect(calls, name).toEqual(['native_mp3_encode'])
        expectSameMp3(wasm, native, name)
      }
    })

    it("native trace has the WASM's shapes and labels", { timeout: 600_000 }, async () => {
      const ctx: CommandContext = { cwd: dir, env, log: () => {}, warn: () => {} }
      const trace = svgTracer({} as PictureBrowser, ctx)
      const href = (png: Uint8Array) =>
        `data:image/png;base64,${Buffer.from(png).toString('base64')}`
      const pictures: [string, Uint8Array, TraceRequest][] = [
        ['logo, Flat', logo(900), { preset: 'flat' }],
        ['logo, Automatic', logo(900), { preset: 'auto' }],
        ['scan, Line art', scan(1200, 1100), { preset: 'lineart' }],
        ['photo, Photo', photo(1600, 1200), { preset: 'photo' }],
        ['photo, Automatic, High', photo(1600, 1200), { preset: 'auto', quality: 'high' }],
      ]
      for (const [name, png, request] of pictures) {
        const [wasm, native] = await both(() =>
          trace(href(png), request, { width: 200, height: 200 }),
        )
        expect(calls, name).toEqual(['native_trace_run'])
        expectSameTrace(wasm, native, name)
      }
    })

    // rav1e's files of screenshots and graphics are over half larger (native-compute.md,
    // Graphics go to the web encoder)
    it('a graphic is the WASM file, with the addon too', { timeout: 120_000 }, async () => {
      const source = join(dir, 'graphic.png')
      const card: Paint = (x, y) =>
        x > 60 && x < 300 && y > 50 && y < 150 ? [255, 90, 95, 255] : [20, 40 + (y >> 2), 140, 255]
      writeFileSync(source, picture(480, 320, card))
      let files = 0
      const [wasm, native] = await both(async () => {
        const out = join(dir, `graphic-${files++}.avif`)
        const r = await run(['convert', source, '--to', 'avif', '--out', out], { cwd: dir, env })
        expect(r.code, r.stdout + r.stderr).toBe(0)
        return new Uint8Array(readFileSync(out))
      })
      expect(calls).toEqual([])
      expect(sameBytes(native, wasm)).toBe(true)
    })

    // The calibration holds for photos, so this takes real ones; the CLI reads WebP and AVIF
    // with the browser
    it("native AVIF has the WASM file's size and quality", { timeout: 600_000 }, async () => {
      expect(findBrowser(), 'install Chrome, Chromium or Edge, or set CHROME_PATH').toBeTruthy()
      let files = 0
      const convert = async (from: string, to: 'png' | 'avif', flags: string[] = []) => {
        const out = join(dir, `${files++}.${to}`)
        const r = await run(['convert', from, '--to', to, '--out', out, ...flags, '--json'], {
          cwd: dir,
          env,
        })
        expect(r.code, r.stdout + r.stderr).toBe(0)
        return out
      }
      const pixels = (png: string) => PNG.sync.read(readFileSync(png))
      const sources = []
      for (const name of PHOTOS) sources.push(await convert(join(BODIES, `${name}.webp`), 'png'))
      // the Save As card's start (60) and two finer settings; sums and means over the photos,
      // as the calibration measured them
      for (const quality of [undefined, 80, 90]) {
        const flags = quality ? ['--quality', String(quality)] : []
        const totals = { wasm: 0, native: 0, ssimWasm: 0, ssimNative: 0 }
        for (const source of sources) {
          const [wasm, native] = await both(() => convert(source, 'avif', flags))
          expect(calls).toEqual(['native_image_encode'])
          const png = pixels(source)
          totals.wasm += readFileSync(wasm).length
          totals.native += readFileSync(native).length
          totals.ssimWasm += ssim(png, pixels(await convert(wasm, 'png'))) / sources.length
          totals.ssimNative += ssim(png, pixels(await convert(native, 'png'))) / sources.length
        }
        const what = `quality ${quality ?? 'start'}: ${JSON.stringify(totals)}`
        // native-compute.md, Image encoding › Calibration: the web encoder's size within 5% over
        // 20 photos, and from 60 up about as close to the source; four photos spread wider
        // (these maps +1.2%, +4.4% and +9.8% at 60, 80 and 90, SSIM −0.0026 at 60: Measured
        // (the command line)); −0.005 is the calibration's own SSIM step at 40
        // at 90 both photo sets came out near +10% (+7.5% and +9.8%): the calibration's 16 steps
        // there run a little fine, so another runner's rav1e gets a margin
        const bound = quality === 90 ? 0.12 : 0.1
        expect.soft(Math.abs(totals.native / totals.wasm - 1), what).toBeLessThan(bound)
        expect.soft(totals.ssimNative, what).toBeGreaterThan(totals.ssimWasm - 0.005)
      }
    })

    it('an addon of another version leaves every operation on WASM, silently', async () => {
      const stale = loadNativeAddon('0.0.1-dev')
      expect(stale).toBeNull()
      installNativeHost(VERSION, () => stale)
      const sound = music(44100, 2)
      const other = await encodeSound(sound, 44100, 'mp3', {})
      useWasm()
      expect(sameBytes(other, await encodeSound(sound, 44100, 'mp3', {}))).toBe(true)
    })
  },
)

describe('a broken addon', () => {
  it('a GLADOFFICE_NATIVE_ADDON that is no addon falls back to WASM with the same file, silently', async () => {
    const fake = join(dir, 'gladoffice.node')
    writeFileSync(fake, 'not a shared library')
    const sound = join(dir, 'fallback.wav')
    writeFileSync(sound, writeWav(music(44100, 3), 44100))
    const render = async (name: string) => {
      const out = join(dir, `${name}.mp3`)
      const r = await run(['audio', 'render', sound, '--out', out, '--json'], { cwd: dir, env })
      expect(r.code, r.stdout + r.stderr).toBe(0)
      expect(r.stderr, name).toBe('')
      return new Uint8Array(readFileSync(out))
    }
    useWasm()
    const wasm = await render('wasm-only')
    const broken = [fake, join(dir, 'missing.node'), sound]
    for (const [i, path] of broken.entries()) {
      installNativeHost(VERSION, () =>
        loadNativeAddon(VERSION, { ...process.env, GLADOFFICE_NATIVE_ADDON: path }),
      )
      expect(sameBytes(await render(`broken-${i}`), wasm), path).toBe(true)
    }
  })
})

/** the desktop's trace rule: the same shapes and labels, differing outlines within 2 px */
function expectSameTrace(wasm: TraceResult, native: TraceResult, what: string) {
  expect([native.width, native.height, native.background], what).toEqual([
    wasm.width,
    wasm.height,
    wasm.background,
  ])
  expect(native.palette, what).toEqual(wasm.palette)
  expect(
    native.shapes.map((s) => s.color),
    `${what}: the same shapes, in order`,
  ).toEqual(wasm.shapes.map((s) => s.color))
  let identical = 0
  let moved = 0
  let most = 0
  native.shapes.forEach((shape, i) => {
    const theirs = wasm.shapes[i]!
    if (JSON.stringify(shape) === JSON.stringify(theirs)) return identical++
    const [a, b] = [endsBox(shape.subpaths), endsBox(theirs.subpaths)]
    const apart = Math.max(...a.map((v, k) => Math.abs(v - b[k]!)))
    most = Math.max(most, apart)
    if (apart > 2) moved++
  })
  const share = `${what}: ${identical} of ${native.shapes.length} outlines identical, ${moved} beyond 2 px (at most ${most.toFixed(2)} px)`
  console.log(share)
  // measured with glibc on x86-64 only (the scan at 90.7%, every outline within 2 px); macOS's
  // and Windows' maths libraries round elsewhere (an outline of the photo 3.46 px off on GitHub's
  // runners, 2026-12-21), so there 1% of the outlines may move further, none past 8 px
  // (native-compute.md, The command line)
  if (LINUX_X64) {
    expect(moved, share).toBe(0)
    expect(identical / native.shapes.length, share).toBeGreaterThanOrEqual(0.9)
  } else {
    expect(moved / native.shapes.length, share).toBeLessThanOrEqual(0.01)
    expect(most, share).toBeLessThanOrEqual(8)
  }
}

/** the box of the on-curve points */
function endsBox(subpaths: TraceResult['shapes'][number]['subpaths']): number[] {
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const path of subpaths)
    for (const c of path)
      if (c.type !== 'Z')
        box.splice(
          0,
          4,
          Math.min(box[0]!, c.x),
          Math.min(box[1]!, c.y),
          Math.max(box[2]!, c.x),
          Math.max(box[3]!, c.y),
        )
  return box
}

/** mean SSIM over R, G and B in 8 × 8 blocks, as the calibration's ffmpeg measured it */
function ssim(a: { width: number; height: number; data: ArrayLike<number> }, b: typeof a): number {
  expect([b.width, b.height]).toEqual([a.width, a.height])
  const [c1, c2] = [(0.01 * 255) ** 2, (0.03 * 255) ** 2]
  let sum = 0
  let blocks = 0
  for (let channel = 0; channel < 3; channel++)
    for (let by = 0; by + 8 <= a.height; by += 8)
      for (let bx = 0; bx + 8 <= a.width; bx += 8) {
        let [ma, mb, va, vb, cov] = [0, 0, 0, 0, 0]
        for (let y = by; y < by + 8; y++)
          for (let x = bx; x < bx + 8; x++) {
            const i = (y * a.width + x) * 4 + channel
            const [p, q] = [a.data[i]!, b.data[i]!]
            ma += p
            mb += q
            va += p * p
            vb += q * q
            cov += p * q
          }
        ;[ma, mb] = [ma / 64, mb / 64]
        ;[va, vb, cov] = [va / 64 - ma * ma, vb / 64 - mb * mb, cov / 64 - ma * mb]
        sum += ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2))
        blocks++
      }
  return sum / blocks
}
