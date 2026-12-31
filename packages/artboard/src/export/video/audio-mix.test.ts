// SPDX-License-Identifier: Apache-2.0
// The sound of a video export, mixed (docs/spec/video.md, 4. Sound in the preview and in the export).
import { describe, expect, it } from 'vitest'
import type { PlannedSound } from './audio-plan'
import { RATE, framesIn, mixWindow, softLimit, sourceKey } from './audio-mix'
import { readSources } from './audio-read'

const sound = (over: Partial<PlannedSound>): PlannedSound => ({
  role: 'track',
  name: 'Tone',
  src: 'data:a',
  start: 0,
  offset: 0,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  loop: false,
  ...over,
})

/** a source of `ms` at a constant level */
const flat = (ms: number, level = 0.5) => new Float32Array(framesIn(ms)).fill(level)

describe('mixWindow', () => {
  it('the mix places a clip at its start with its gain and fades', () => {
    const sources = new Map([['data:a', [flat(1000)]]])
    const s = sound({ start: 100, duration: 500, volume: 0.5, fadeIn: 100, fadeOut: 100 })
    const total = framesIn(1000)
    const [l, r] = mixWindow([s], sources, 0, total, total)
    const at = (ms: number) => l[framesIn(ms)]!
    expect(at(50)).toBe(0)
    // the fade in from silence, linear
    expect(at(100)).toBe(0)
    expect(at(150)).toBeCloseTo(0.5 * 0.5 * 0.5, 3)
    // full: source 0.5 × volume 0.5
    expect(at(300)).toBeCloseTo(0.25, 5)
    // the fade out to silence at its end
    expect(at(550)).toBeCloseTo(0.25 * 0.5, 3)
    expect(at(600)).toBe(0)
    // a mono source plays on both sides
    expect([...r]).toEqual([...l])
    // the same frames in two windows as in one
    const [a] = mixWindow([s], sources, 0, framesIn(300), total)
    const [b] = mixWindow([s], sources, framesIn(300), total - framesIn(300), total)
    expect([...a, ...b]).toEqual([...l])
  })

  it('a trimmed clip starts at its offset and a looped one repeats its source', () => {
    const ramp = new Float32Array(framesIn(100)).map((_, i) => i / 10_000)
    const sources = new Map([['data:a', [ramp]]])
    const total = framesIn(1000)
    const [trimmed] = mixWindow([sound({ offset: 50 })], sources, 0, total, total)
    expect(trimmed[0]).toBeCloseTo(ramp[framesIn(50)]!, 6)
    // without a loop it ends with its source
    expect(trimmed[framesIn(60)]).toBe(0)
    const [looped] = mixWindow([sound({ duration: 300, loop: true })], sources, 0, total, total)
    expect(looped[framesIn(150)]).toBeCloseTo(ramp[framesIn(50)]!, 6)
    expect(looped[framesIn(310)]).toBe(0)
  })

  it('a trimmed, looped audio-row clip repeats only what follows its offset, as the preview does', () => {
    const ramp = new Float32Array(framesIn(100)).map((_, i) => i / 10_000)
    const sources = new Map([['data:a', [ramp]]])
    const total = framesIn(1000)
    const s = sound({ offset: 40, duration: 300, loop: true })
    const [track] = mixWindow([s], sources, 0, total, total)
    // the second pass starts at the offset again, never at the trimmed intro
    expect(track[framesIn(60)]).toBeCloseTo(ramp[framesIn(40)]!, 6)
    expect(track[framesIn(70)]).toBeCloseTo(ramp[framesIn(50)]!, 6)
    // a scene's media keeps looping from its source's start
    const [media] = mixWindow([{ ...s, role: 'media' }], sources, 0, total, total)
    expect(media[framesIn(60)]).toBeCloseTo(ramp[0]!, 6)
  })

  it("the mix is cut at the video's end and never clips", () => {
    const sources = new Map([['data:a', [flat(2000, 0.9)]]])
    const total = framesIn(1000)
    const loud = [sound({}), sound({ start: 0 }), sound({ start: 0 })]
    const [l] = mixWindow(loud, sources, 0, total + 480, total)
    // past the video's end: nothing
    expect(l[total]).toBe(0)
    expect(l[total + 479]).toBe(0)
    // three sounds at 0.9 sum to 2.7: limited below full scale
    const peak = Math.max(...l.map(Math.abs))
    expect(peak).toBeLessThan(1)
    expect(peak).toBeGreaterThan(0.95)
    // quiet sums pass unchanged; the limiter keeps the order of levels
    expect(softLimit(0.5)).toBe(0.5)
    expect(softLimit(-0.5)).toBe(-0.5)
    expect(softLimit(1.2)).toBeLessThan(softLimit(1.5))
    expect(Math.abs(softLimit(-40))).toBeLessThan(1)
  })
})

describe('readSources', () => {
  it('reads each source once at 48 kHz and names the sounds that cannot be read', async () => {
    let decoded = 0
    const { sources, skipped } = await readSources(
      [
        sound({ src: 'data:a' }),
        sound({ src: 'data:a', start: 500 }),
        sound({ src: 'data:bad', name: 'Broken' }),
        sound({ src: 'blob:video', name: 'Clip', quiet: true }),
        sound({ src: 'chime', role: 'effect', name: 'chime' }),
      ],
      {
        decode: async (src) => {
          decoded++
          if (src !== 'data:a') throw new Error('cannot decode')
          // 24 kHz stereo: resampled to 48 kHz
          return { sampleRate: 24_000, channels: [new Float32Array(240), new Float32Array(240)] }
        },
        sfx: (_id, rate) => new Float32Array(rate / 10),
      },
    )
    expect(decoded).toBe(3)
    expect(sources.get('data:a')!.map((c) => c.length)).toEqual([480, 480])
    expect(sources.get('chime')![0]!.length).toBe(RATE / 10)
    expect(skipped).toEqual(['Broken'])
  })

  it('a cancelled export decodes no further sound', async () => {
    const cancel = new AbortController()
    let decoded = 0
    const read = readSources([sound({ src: 'data:a' }), sound({ src: 'data:b' })], {
      signal: cancel.signal,
      decode: async () => {
        decoded++
        cancel.abort()
        return { sampleRate: RATE, channels: [flat(10)] }
      },
      sfx: () => new Float32Array(0),
    })
    await expect(read).rejects.toMatchObject({ name: 'AbortError' })
    expect(decoded).toBe(1)
    // nor does it wait for the one being decoded
    const late = new AbortController()
    const waiting = readSources([sound({ src: 'data:a' })], {
      signal: late.signal,
      decode: () => new Promise(() => {}),
      sfx: () => new Float32Array(0),
    })
    late.abort()
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('a clip whose sound starts after its picture keeps that time, also when played faster', async () => {
    const options = {
      decode: async () => ({ sampleRate: RATE, channels: [flat(1000)] }),
      sfx: () => new Float32Array(0),
      soundStart: async () => 0.5,
    }
    const late = sound({ src: 'blob:late', quiet: true })
    const fast = { ...late, rate: 2 }
    const { sources } = await readSources([late, fast], options)
    const begins = (s: typeof late) => sources.get(sourceKey(s))![0]!.findIndex((v) => v > 0.1)
    expect(begins(late)).toBe(framesIn(500))
    expect(Math.abs(begins(fast) - framesIn(250))).toBeLessThan(20)
  })

  it('a 5.1 sound is mixed down with its centre, usually the speech', async () => {
    const quiet = () => new Float32Array(100)
    // L R C LFE Ls Rs, as decodeAudioData hands them over
    const channels = [quiet(), quiet(), new Float32Array(100).fill(0.5), quiet(), quiet(), quiet()]
    const { sources } = await readSources([sound({ src: 'data:a' })], {
      decode: async () => ({ sampleRate: RATE, channels }),
      sfx: () => new Float32Array(0),
    })
    const heard = sources.get('data:a')!
    expect(heard.map((c) => c[50]!.toFixed(3))).toEqual(['0.354', '0.354'])
  })

  it('names a clip whose sound track cannot be decoded, not a clip without sound', async () => {
    const asked: string[] = []
    const { skipped } = await readSources(
      [
        sound({ src: 'blob:silent', name: 'Silent clip', quiet: true }),
        sound({ src: 'blob:h264-aac', name: 'Interview', quiet: true }),
        sound({ src: 'blob:h264-aac', name: 'Interview', quiet: true, start: 900 }),
      ],
      {
        decode: () => Promise.reject(new Error('EncodingError')),
        sfx: () => new Float32Array(0),
        hasSound: async (src) => {
          asked.push(src)
          return src === 'blob:h264-aac'
        },
      },
    )
    expect(skipped).toEqual(['Interview'])
    // each file's container is read once
    expect(asked).toEqual(['blob:silent', 'blob:h264-aac'])
  })
})

describe('clips played faster', () => {
  it('a faster source is read resampled and its offset counted in the source', async () => {
    const { sources } = await readSources([sound({ src: 'data:a', rate: 2 })], {
      decode: async () => ({ sampleRate: RATE, channels: [flat(1000)] }),
      sfx: () => new Float32Array(0),
    })
    // played twice as fast: half the frames
    const key = sourceKey(sound({ src: 'data:a', rate: 2 }))
    expect(sources.get(key)![0]!.length).toBe(framesIn(500))
    // 400 ms into the source is 200 ms in: 300 ms of it are left
    const [left] = mixWindow(
      [sound({ src: 'data:a', rate: 2, offset: 400 })],
      sources,
      0,
      framesIn(1000),
      framesIn(1000),
    )
    expect(left[framesIn(250)]).toBeGreaterThan(0)
    expect(left[framesIn(350)]).toBe(0)
  })
})
