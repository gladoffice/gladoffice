// SPDX-License-Identifier: Apache-2.0
// Synthesized sound effects on a video's Sound effects lane (docs/spec/video.md, 1,
// Synthesized sound effects): read from a file, planned, read once, previewed and written
// by HyperFrames.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { expectBudget } from '../../../../tools/testing/perf-gate.mjs'
import { readWav } from '@gladoffice/audio-core/wav'
import { renderSynthClip } from '@gladoffice/audio-core/sound-clip'
import type { ArtboardDocument, AudioClip } from '../types'
import { createDocument, createPage } from '../utils/factory'
import { RATE, framesIn, mixWindow, sourceKey } from '../export/video/audio-mix'
import { planAudio } from '../export/video/audio-plan'
import { readSources } from '../export/video/audio-read'
import { planVideo } from '../export/video/plan'
import { compositionSounds, soundFiles } from '../export/hyperframes/sounds'
import { readGlad, writeGlad } from '../export/glad-package'
import { synthClipFromOp } from '@gladoffice/audio-core/sound-clip'
import { clipSource, sanitizeAudio, validAudioClip } from './model'
import { clipSamples, previewAudio } from './preview-audio'

const HIT: AudioClip = {
  id: 'hit',
  track: 'sfx',
  src: '',
  name: 'Hit',
  start: 1000,
  duration: 400,
  synth: { recipe: 'impact', params: { freq: 80, toFreq: 40 }, seed: 3, gainDb: -6, pan: 0.5 },
}

/** a video of one 5 s scene with `audio` */
const video = (audio: AudioClip[]): ArtboardDocument => ({
  ...createDocument({ width: 640, height: 360 }),
  kind: 'video',
  pages: [{ ...createPage(), advanceAfter: 5000 }],
  audio,
})

describe('synthesized clips', () => {
  it('a synth clip survives the reader and a malformed one is dropped', () => {
    expect(validAudioClip(HIT)).toBe(true)
    const { pan: _, ...centred } = HIT.synth!
    expect(validAudioClip({ ...HIT, synth: { ...centred, params: undefined } })).toBe(true)
    const bad = (synth: unknown, more: Partial<AudioClip> = {}) =>
      validAudioClip({ ...HIT, ...more, synth })
    // the reader checks the shape only (it loads no recipe tables): a parameter the recipe
    // does not take, or a value out of range, keeps the clip and renders as silence
    expect(bad({ ...HIT.synth, params: { frq: 80 } })).toBe(true)
    expect(bad({ ...HIT.synth, params: { freq: 50_000 } })).toBe(true)
    expect(bad({ ...HIT.synth, params: [] })).toBe(false)
    expect(bad({ ...HIT.synth, recipe: 'laser' })).toBe(false)
    expect(bad({ ...HIT.synth, seed: -1 })).toBe(false)
    expect(bad({ ...HIT.synth, seed: 1.5 })).toBe(false)
    expect(bad({ ...HIT.synth, gainDb: 13 })).toBe(false)
    expect(bad({ ...HIT.synth, pan: -1.5 })).toBe(false)
    expect(bad({ ...HIT.synth, vary: 0.2 })).toBe(false)
    // the Sound effects lane only, no audio of its own and no library piece
    expect(bad(HIT.synth, { track: 'music' })).toBe(false)
    expect(bad(HIT.synth, { src: 'whoosh' })).toBe(false)
    expect(bad(HIT.synth, { piece: 'calm-01' })).toBe(false)
    expect(
      sanitizeAudio([HIT, { ...HIT, id: 'x', synth: { ...HIT.synth, gainDb: 'loud' } }]),
    ).toEqual([HIT])
  })

  it('a synth clip survives save and reopen', async () => {
    const doc = await readGlad(await writeGlad(video([HIT])))
    expect(doc.audio).toEqual([HIT])
  })

  it('a synth clip renders its recipe at its peak and pan', async () => {
    const samples = await clipSamples(HIT)
    expect(samples!.rate).toBe(48_000)
    const [left, right] = samples!.channels
    const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    expect(peak(right!)).toBeCloseTo(10 ** (-6 / 20), 5)
    expect(peak(left!)).toBeLessThan(peak(right!))
    // one render for the same sound, another for another seed
    expect(await clipSamples({ src: '', synth: { ...HIT.synth! } })).toBe(samples)
    expect(clipSource(HIT)).toBe(
      clipSource({ ...HIT, synth: { ...HIT.synth!, params: { toFreq: 40, freq: 80 } } }),
    )
    expect(clipSource(HIT)).not.toBe(clipSource({ ...HIT, synth: { ...HIT.synth!, seed: 4 } }))
    expect(clipSource({ ...HIT, synth: undefined, src: 'pop' })).toBe('pop')
  })

  it('the export reads a synth clip once for every clip that sounds it', async () => {
    const doc = video([HIT, { ...HIT, id: 'h2', start: 2500 }, { ...HIT, id: 'h3', rate: 2 }])
    const plan = planVideo(doc, { pages: [0], perPage: 5000 })
    const sounds = planAudio(doc, plan)
    expect(sounds.map((s) => [s.start, s.src])).toEqual([
      [1000, clipSource(HIT)],
      [1000, clipSource(HIT)],
      [2500, clipSource(HIT)],
    ])
    const synth = vi.fn((s, rate: number) => renderSynthClip(s, rate))
    const { sources, skipped } = await readSources(sounds, {
      decode: () => Promise.reject(new Error('no file here')),
      sfx: () => new Float32Array(0),
      synth,
    })
    expect(skipped).toEqual([])
    // once at its own rate and once for the clip played twice as fast
    expect(synth).toHaveBeenCalledTimes(2)
    const once = sources.get(sourceKey(sounds[0]!))!
    expect(once).toHaveLength(2)
    expect(sources.get(sourceKey({ src: clipSource(HIT), rate: 2 }))![0]!.length).toBeCloseTo(
      once[0]!.length / 2,
      -1,
    )
    expect(RATE).toBe(48_000)
  })

  it('HyperFrames writes a synth clip as a WAV', () => {
    const doc = video([HIT, { ...HIT, id: 'h2', start: 2500 }])
    const plan = planVideo(doc, { pages: [0], perPage: 5000 })
    const media = new Map<string, Uint8Array>()
    const fileOf = soundFiles(media, (url) => url)
    const paths = compositionSounds(doc, plan).map((s) => fileOf(s.src, s.synth))
    expect(paths).toEqual(['media/synth-1.wav', 'media/synth-1.wav'])
    const wav = readWav(media.get('media/synth-1.wav')!)
    expect(wav.sampleRate).toBe(48_000)
    expect(wav.channels).toHaveLength(2)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('the preview plays a synth clip', async () => {
    const starts: number[][] = []
    const param = { setValueAtTime() {}, linearRampToValueAtTime() {} }
    const buffers: number[] = []
    class FakeContext {
      currentTime = 10
      state = 'running'
      destination = {}
      createBuffer = (channels: number) => (buffers.push(channels), { copyToChannel() {} })
      createGain = () => ({ gain: param, connect: (n: unknown) => n, disconnect() {} })
      createBufferSource = () => ({
        connect: (n: unknown) => n,
        disconnect() {},
        stop() {},
        start: (...a: number[]) => starts.push(a),
      })
      close = async () => {}
    }
    vi.stubGlobal('AudioContext', FakeContext)
    vi.spyOn(performance, 'now').mockImplementation(() => 0)
    const audio = previewAudio()
    await audio.start([HIT, { ...HIT, id: 'h2', start: 2000 }], 0)
    expect(starts.map((s) => s[0])).toEqual([11, 12])
    // the sound rendered once, panned: one stereo buffer
    expect(buffers).toEqual([2])
    audio.close()
  })

  it('411 synth clips schedule and mix within the budget', async () => {
    // a 40 s film scored by 411 recipe ops, every one its own sound (its seed from its at)
    const recipes = [
      { recipe: 'tick', params: { freq: 3200 } },
      { recipe: 'pluck', params: { freq: 'C5' } },
      { recipe: 'noise', params: { freq: 800, toFreq: 4000, decay: 0.12 } },
      { recipe: 'impact', params: {} },
      { recipe: 'bell', params: { decay: 0.6 } },
      { recipe: 'tone', params: { freq: 660, toFreq: 1320, decay: 0.1 } },
    ]
    const audio: AudioClip[] = Array.from({ length: 411 }, (_, i) => {
      const op = { ...recipes[i % recipes.length]!, at: (i * 39.5) / 411, align: 'peak' }
      return { id: `s${i}`, track: 'sfx', src: '', ...synthClipFromOp(op) }
    })
    const doc = {
      ...video(audio),
      pages: Array.from({ length: 8 }, () => ({ ...createPage(), advanceAfter: 5000 })),
    }
    const param = { setValueAtTime() {}, linearRampToValueAtTime() {} }
    let scheduled = 0
    let late = 0
    let first = 0
    class FakeContext {
      currentTime = 0
      state = 'running'
      destination = {}
      createBuffer = () => ({ copyToChannel() {} })
      createGain = () => ({ gain: param, connect: (n: unknown) => n, disconnect() {} })
      createBufferSource = () => ({
        connect: (n: unknown) => n,
        disconnect() {},
        stop() {},
        start: (at: number) => {
          if (!scheduled++) first = performance.now()
          // started at once (the context's clock stays at 0): ready after its start
          if (at === 0) late++
        },
      })
      close = async () => {}
    }
    vi.stubGlobal('AudioContext', FakeContext)
    let t = performance.now()
    const preview = previewAudio()
    await preview.start(audio, 0)
    const previewMs = performance.now() - t
    const firstMs = first - t
    preview.close()

    t = performance.now()
    const plan = planVideo(doc, { pages: doc.pages.map((_, i) => i), perPage: 5000 })
    const sounds = planAudio(doc, plan)
    const { sources } = await readSources(sounds, {
      decode: () => Promise.reject(new Error('no file here')),
      sfx: () => new Float32Array(0),
      synth: (s, rate) => renderSynthClip(s, rate),
    })
    const readMs = performance.now() - t
    t = performance.now()
    const total = framesIn(plan.duration)
    let peak = 0
    for (let from = 0; from < total; from += RATE) {
      const [l] = mixWindow(sounds, sources, from, Math.min(RATE, total - from), total)
      peak = Math.max(peak, ...l.map(Math.abs))
    }
    const mixMs = performance.now() - t
    expect(peak).toBeGreaterThan(0.1)
    // every clip plays whole, the first at once
    expect(scheduled).toBe(411)
    expect(late).toBe(audio.filter((c) => c.start < 50).length)
    expectBudget(expect, '411 synth clips: preview first clip, ms', firstMs, 500)
    process.stderr.write(
      `411 synth clips, 40 s: all ${previewMs.toFixed(0)} ms (render + schedule), export read ${readMs.toFixed(0)} ms, mix ${mixMs.toFixed(0)} ms\n`,
    )
    // each is a few seconds at most on a laptop (measured: docs/spec/video.md, 1)
    expectBudget(
      expect,
      '411 synth clips: preview, read and mix, ms',
      previewMs + readMs + mixMs,
      30_000,
    )
  }, 60_000)
})
