// SPDX-License-Identifier: Apache-2.0
// A video export's mix normalised to a loudness (docs/spec/video.md, 4, Loudness).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loudness, writeWav } from '@gladoffice/audio-core'
import { truePeak } from '@gladoffice/audio-core/true-peak'
import { RATE, framesIn, mixWindow, type AudioJob, type Source } from './audio-mix'
import type { PlannedSound } from './audio-plan'
import { MASTER_CEILING, loudnessTarget, masterMix } from './audio-master'

const SECONDS = 6
const sound = (over: Partial<PlannedSound>): PlannedSound => ({
  role: 'track',
  name: 'Sound',
  src: 'music',
  start: 0,
  offset: 0,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  loop: false,
  ...over,
})

/** a quiet pad (three sines) and a voice-like burst of noise in syllables, both deterministic */
function sources(): [string, Source][] {
  const n = framesIn(SECONDS * 1000)
  const pad = new Float32Array(n).map((_, i) => {
    const t = i / RATE
    return (
      0.008 *
      (Math.sin(2 * Math.PI * 110 * t) +
        Math.sin(2 * Math.PI * 220 * t) +
        Math.sin(2 * Math.PI * 330 * t))
    )
  })
  let seed = 7
  const voice = new Float32Array(framesIn(3000)).map((_, i) => {
    seed = (seed * 1_103_515_245 + 12_345) >>> 0
    const syllable = Math.abs(Math.sin((Math.PI * i) / framesIn(250)))
    return 0.06 * syllable * (seed / 2 ** 31 - 1)
  })
  // a hit far louder than the rest: the limiter must hold it under the ceiling
  const hit = new Float32Array(framesIn(60)).map(
    (_, i) => 0.45 * Math.exp(-i / framesIn(15)) * Math.sin((2 * Math.PI * 900 * i) / RATE),
  )
  return [
    ['music', [pad, pad]],
    ['voice', [voice]],
    ['hit', [hit]],
  ]
}

const job = (): AudioJob => ({
  codec: 'opus',
  sounds: [
    sound({ src: 'music', duration: SECONDS * 1000, volume: 0.5 }),
    sound({ src: 'voice', start: 1500, lane: 'voice' }),
    sound({ src: 'hit', start: 4700, lane: 'sfx' }),
  ],
  sources: sources(),
  frames: framesIn(SECONDS * 1000),
})

/** the whole mix as the encoder takes it, a second at a time */
function mixed(j: AudioJob): [Float32Array, Float32Array] {
  const src = new Map(j.sources)
  const l = new Float32Array(j.frames)
  const r = new Float32Array(j.frames)
  for (let from = 0; from < j.frames; from += RATE) {
    const n = Math.min(RATE, j.frames - from)
    const [a, b] = mixWindow(j.sounds, src, from, n, j.frames, j.ceiling, true, j.envelope)
    l.set(a, from)
    r.set(b, from)
  }
  return [l, r]
}

const peakDb = (chs: Float32Array[]) =>
  20 * Math.log10(Math.max(...chs.map((c) => c.reduce((m, x) => Math.max(m, Math.abs(x)), 0))))

/** ffmpeg's own reading (tools/mp4-signal.mjs: ebur128 with true peak), when it is installed */
async function ffmpegReading(channels: Float32Array[]) {
  const signal = await import(new URL('../../../../../tools/mp4-signal.mjs', import.meta.url).href)
  if (!signal.hasFfmpeg()) return null
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-loudness-'))
  try {
    const file = join(dir, 'mix.wav')
    writeFileSync(file, writeWav(channels, RATE, 24))
    return signal.audioSignal(file) as { integrated: number; truePeak: number }
  } finally {
    if (dir.startsWith(join(tmpdir(), 'gladoffice-loudness-'))) rmSync(dir, { recursive: true })
  }
}

describe('loudness', () => {
  it('a normalised mix measures -14 LUFS and peaks at most -1 dBTP', async () => {
    const before = mixed(job())
    expect(loudness(before, RATE)).toBeLessThan(-20)
    const out = await masterMix(job(), -14)
    expect(out.ceiling).toBe(MASTER_CEILING)
    const after = mixed(out)
    expect(Math.abs(loudness(after, RATE) + 14)).toBeLessThan(1)
    // the hit, raised with the rest, is held under the ceiling
    expect(peakDb(before) - 14 - loudness(before, RATE)).toBeGreaterThan(0)
    expect(peakDb(after)).toBeLessThanOrEqual(-1.5 + 1e-6)
    const ff = await ffmpegReading(after)
    if (ff) {
      expect(Math.abs(ff.integrated + 14)).toBeLessThan(1)
      expect(ff.truePeak).toBeLessThanOrEqual(-1)
    }
  }, 30_000)

  it("a hot noise burst keeps the mix's true peak at most -1 dBTP", async () => {
    // a whoosh-like burst of noise far above the rest, as a transition sound over quiet music
    let seed = 11
    const burst = new Float32Array(framesIn(400)).map((_, i) => {
      seed = (seed * 1_103_515_245 + 12_345) >>> 0
      return 0.5 * Math.sin((Math.PI * i) / framesIn(400)) * (seed / 2 ** 31 - 1)
    })
    const hot: AudioJob = {
      ...job(),
      sounds: [...job().sounds, sound({ src: 'burst', start: 3000, lane: 'sfx' })],
      sources: [...sources(), ['burst', [burst, burst]]],
    }
    const after = mixed(await masterMix(hot, -14))
    expect(Math.abs(loudness(after, RATE) + 14)).toBeLessThan(1)
    expect(20 * Math.log10(truePeak(after))).toBeLessThanOrEqual(-1)
  }, 30_000)

  it('a mix without a loudness target is held under -1 dBTP and keeps its volumes', async () => {
    let seed = 5
    const burst = new Float32Array(framesIn(400)).map(() => {
      seed = (seed * 1_103_515_245 + 12_345) >>> 0
      return 1.4 * (seed / 2 ** 31 - 1)
    })
    const hot: AudioJob = {
      ...job(),
      sounds: [sound({ src: 'burst', start: 1000 })],
      sources: [['burst', [burst, burst]]],
    }
    const out = await masterMix(hot, null)
    expect(out.sounds[0]!.volume).toBe(1)
    expect(20 * Math.log10(truePeak(mixed(hot)))).toBeGreaterThan(-1)
    expect(20 * Math.log10(truePeak(mixed(out)))).toBeLessThanOrEqual(-1)
  }, 30_000)

  it('a mix that never passes -1 dBTP is exported sample for sample', async () => {
    let seed = 3
    const noise = new Float32Array(framesIn(2500)).map(() => {
      seed = (seed * 1_103_515_245 + 12_345) >>> 0
      return seed / 2 ** 31 - 1
    })
    // loud at every edge of a measured block, where cutting the sound would invent a peak
    const tone = new Float32Array(framesIn(2500)).map((_, i) =>
      Math.cos((2 * Math.PI * 1000 * i) / RATE),
    )
    for (const source of [noise, tone])
      for (const [db, held] of [
        [-1.05, false],
        [-0.95, true],
      ] as const) {
        const volume = 10 ** (db / 20) / truePeak([source])
        const plain: AudioJob = {
          ...job(),
          sounds: [sound({ src: 'loud', start: 500, volume })],
          sources: [['loud', [source]]],
          frames: framesIn(3000),
        }
        const out = await masterMix(plain, null)
        const [sum] = mixWindow(
          plain.sounds,
          new Map(plain.sources),
          0,
          RATE * 3,
          RATE * 3,
          1,
          false,
        )
        const [left] = mixed(out)
        expect(left.every((v, i) => v === sum[i])).toBe(!held)
        expect(20 * Math.log10(truePeak(mixed(out)))).toBeLessThanOrEqual(-1)
      }
  }, 30_000)

  it('a hot sound too short for a loudness is held under -1 dBTP', async () => {
    const tone = new Float32Array(framesIn(50)).map((_, i) =>
      Math.sin((2 * Math.PI * 1000 * i) / RATE),
    )
    const short: AudioJob = {
      ...job(),
      sounds: [sound({ src: 'tone', start: 1000 })],
      sources: [['tone', [tone]]],
      frames: framesIn(1050),
    }
    for (const target of [null, -14])
      expect(20 * Math.log10(truePeak(mixed(await masterMix(short, target))))).toBeLessThanOrEqual(
        -1,
      )
  })

  it('measuring gives the page back between seconds of sound, and stops on Cancel', async () => {
    const long: AudioJob = { ...job(), frames: framesIn(600_000) }
    const cancel = new AbortController()
    let ticked = false
    setTimeout(() => {
      ticked = true
      cancel.abort(new DOMException('Export cancelled', 'AbortError'))
    }, 0)
    await expect(masterMix(long, -14, cancel.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(ticked).toBe(true)
  })

  it('a mix without loudness is unchanged', async () => {
    const doc = { kind: 'video' as const, film: {} }
    expect(loudnessTarget(doc)).toBeNull()
    expect(loudnessTarget({ ...doc, film: { loudness: -14 } })).toBe(-14)
    expect(loudnessTarget({ ...doc, film: { loudness: -3 } })).toBeNull()
    expect(loudnessTarget({ kind: 'design', film: { loudness: -14 } })).toBeNull()
    // a silent mix is left as it is
    const quiet: AudioJob = { ...job(), sounds: [] }
    expect(mixed(await masterMix(quiet, -14))[0].every((v) => v === 0)).toBe(true)
  })
})
