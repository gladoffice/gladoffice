// SPDX-License-Identifier: Apache-2.0
// The sound a video's speech is transcribed from (docs/spec/stt.md, 4).
import { describe, expect, it, vi } from 'vitest'
import { SpeechTooLong } from '@gladoffice/stt'
import type { ArtboardDocument } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import * as mix from './audio-mix'
import { RATE } from './audio-mix'
import { decodeAudio } from './audio-decode'
import { sameSpeech, SPEECH_RATE, speechChoices, speechPlan, speechSound } from './speech-sound'

vi.mock('./audio-mix', async (original) => {
  const real = await original<typeof import('./audio-mix')>()
  return { ...real, mixWindow: vi.fn(real.mixWindow) }
})

const probe = vi.hoisted(() => ({ ms: 2000, late: 0, read: () => {} }))
vi.mock('../../media/probe', () => ({
  probeMedia: async () => {
    probe.read()
    return { audio: true, duration: probe.ms }
  },
  probeSoundStart: async () => probe.late,
}))

const limit = vi.hoisted(() => ({ ms: 3_600_000 }))
vi.mock('@gladoffice/stt', async (original) => ({
  ...(await original<typeof import('@gladoffice/stt')>()),
  get MAX_SOUND() {
    return limit.ms
  },
}))

const VOICE = 'data:audio/wav;base64,dm9pY2U='
const MUSIC = 'data:audio/wav;base64,bXVzaWM='

const clip = (track: 'voice' | 'music', src: string, start: number, duration = 1000) => ({
  id: `${track}-${start}`,
  track,
  src,
  name: track,
  start,
  duration,
  offset: 0,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  loop: false,
})

function video(clips: ReturnType<typeof clip>[], length = 3000): ArtboardDocument {
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    pages: [{ ...createPage(), advanceAfter: length }],
  }
  ;(doc as { audio?: unknown }).audio = clips
  return doc
}

/** each source a constant level: the voice 0.5, the music 0.25 */
const decode = async (src: string, seconds = 2) => ({
  sampleRate: RATE,
  channels: [new Float32Array(RATE * seconds).fill(src === VOICE ? 0.5 : 0.25)],
})

describe('speechSound', () => {
  it('mixes the Voice lane without the music, mono at 16 kHz', async () => {
    const sound = await speechSound(
      speechPlan(video([clip('voice', VOICE, 0), clip('music', MUSIC, 0)]))!,
      decode,
    )
    expect(sound!.length).toBe(3 * SPEECH_RATE)
    expect(sound![SPEECH_RATE / 2]).toBeCloseTo(0.5, 2)
    // after the voice clip ends, nothing: the music is left out
    expect(sound![Math.round(SPEECH_RATE * 1.5)]).toBe(0)
  })

  it('takes the whole sound when there is no voice, and null when there is none', async () => {
    const sound = await speechSound(speechPlan(video([clip('music', MUSIC, 500)]))!, decode)
    expect(Math.abs(sound![SPEECH_RATE])).toBeGreaterThan(0)
    expect(speechPlan(video([]))).toBeNull()
  })

  it('mixes a long video in blocks, never its whole length at once, and stops on Cancel', async () => {
    const long = speechPlan(video([clip('voice', VOICE, 0, 100_000)], 100_000))!
    const longDecode = (src: string) => decode(src, 100)
    vi.mocked(mix.mixWindow).mockClear()
    const sound = await speechSound(long, longDecode)
    expect(sound!.length).toBe(100 * SPEECH_RATE)
    const lengths = vi.mocked(mix.mixWindow).mock.calls.map((call) => call[3])
    expect(lengths.length).toBeGreaterThan(3)
    expect(Math.max(...lengths)).toBeLessThanOrEqual(30 * SPEECH_RATE)
    // the sources are held mono at 16 kHz, whatever the decoder gave
    const held = [...vi.mocked(mix.mixWindow).mock.calls[0]![1].values()]
    expect(held.map((s) => s.map((c) => c.length))).toEqual([[100 * SPEECH_RATE]])
    // no dip where two blocks meet
    for (const at of [30 * SPEECH_RATE - 1, 30 * SPEECH_RATE, 60 * SPEECH_RATE])
      expect(sound![at]).toBeCloseTo(0.5, 2)
    const stop = new AbortController()
    stop.abort()
    await expect(speechSound(long, longDecode, stop.signal)).rejects.toThrow()
    // a Cancel while a sound is decoded is a Cancel, not a video without sound
    const during = new AbortController()
    const cancelled = async () => {
      during.abort()
      throw new Error('decoding stopped')
    }
    await expect(speechSound(long, cancelled, during.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
  })

  it('takes one clip alone, at its place in the video, and says where it plays', async () => {
    const doc = video([
      clip('voice', VOICE, 0),
      clip('voice', VOICE, 1500),
      clip('music', MUSIC, 0),
    ])
    const plan = speechPlan(doc, 'voice-1500')!
    expect(plan.within).toEqual({ start: 1500, end: 2500 })
    const sound = await speechSound(plan, decode)
    expect(sound![SPEECH_RATE / 2]).toBe(0)
    expect(sound![SPEECH_RATE * 2]).toBeCloseTo(0.5, 2)
    expect(speechPlan(doc, 'gone')).toBeNull()
    expect(speechPlan(doc, 'voice')!.sounds.map((s) => s.id)).toEqual(['voice-0', 'voice-1500'])
    expect(speechPlan(video([clip('music', MUSIC, 0)]), 'voice')).toBeNull()
  })

  it('keeps a clip’s start, trim, fades and speed', async () => {
    const plan = speechPlan(video([clip('voice', VOICE, 1000)]))!
    const sounds = plan.sounds.map((s) => ({ ...s, offset: 500, fadeIn: 400, rate: 2 }))
    // two seconds at twice the speed last one: 0.75 s is left after the trim
    const ramp = async () => ({
      sampleRate: RATE,
      channels: [Float32Array.from({ length: RATE * 2 }, (_, i) => i / (RATE * 4))],
    })
    const sound = (await speechSound({ ...plan, sounds }, ramp))!
    const at = (ms: number) => sound[(ms * SPEECH_RATE) / 1000]!
    expect(at(900)).toBe(0)
    // the source's 0.5 s + 2 × 0.2 s, half faded in
    expect(at(1200)).toBeCloseTo((0.9 / 4) * 0.5, 2)
    expect(at(1600)).toBeCloseTo(1.7 / 4, 2)
    expect(at(1900)).toBe(0)
  })

  it('a file whose sound starts after its picture is heard where the video plays it', async () => {
    probe.late = 0.5
    try {
      const sound = await speechSound(speechPlan(video([clip('voice', VOICE, 0)]))!, decode)
      expect(sound![SPEECH_RATE * 0.25]).toBe(0)
      expect(sound![SPEECH_RATE * 0.75]).toBeCloseTo(0.5, 2)
    } finally {
      probe.late = 0
    }
  })

  it('refuses more than an hour of files before it decodes one', async () => {
    const decoder = vi.fn(decode)
    const plan = speechPlan(video([clip('voice', VOICE, 0), clip('voice', MUSIC, 1500)]))!
    probe.ms = 1_800_001
    try {
      await expect(speechSound(plan, decoder)).rejects.toThrow(SpeechTooLong)
      expect(decoder).not.toHaveBeenCalled()
      probe.ms = 1_800_000
      expect(await speechSound(plan, decoder)).not.toBeNull()
      // a decoder that finds the length itself (the CLI's FLAC) is heard too
      const refuse = () => Promise.reject(new SpeechTooLong())
      await expect(speechSound(plan, refuse)).rejects.toThrow(SpeechTooLong)
    } finally {
      probe.ms = 2000
    }
  })

  it('counts a recording played at two speeds once', async () => {
    const plan = speechPlan(video([clip('voice', VOICE, 0), clip('voice', VOICE, 1500)]))!
    const sounds = plan.sounds.map((s, i) => ({ ...s, rate: i + 1 }))
    limit.ms = 2500
    try {
      expect(await speechSound({ ...plan, sounds }, decode)).not.toBeNull()
    } finally {
      limit.ms = 3_600_000
    }
  })

  it('a Cancel while the lengths are read is a Cancel, however long the files are', async () => {
    const stop = new AbortController()
    probe.ms = 3_600_001
    probe.read = () => stop.abort()
    try {
      const plan = speechPlan(video([clip('voice', VOICE, 0)]))!
      await expect(speechSound(plan, decode, stop.signal)).rejects.toMatchObject({
        name: 'AbortError',
      })
    } finally {
      probe.ms = 2000
      probe.read = () => {}
    }
  })

  it('the browser decodes at the rate it is asked for', async () => {
    const rates: number[] = []
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        constructor(
          _channels: number,
          _length: number,
          readonly rate: number,
        ) {
          rates.push(rate)
        }
        decodeAudioData = async () => ({
          sampleRate: this.rate,
          numberOfChannels: 1,
          getChannelData: () => new Float32Array(4),
        })
      },
    )
    try {
      expect((await decodeAudio(VOICE, { rate: SPEECH_RATE })).sampleRate).toBe(SPEECH_RATE)
      await decodeAudio(VOICE)
      expect(rates).toEqual([SPEECH_RATE, RATE])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('offers the clips when there is more than one', () => {
    const one = video([clip('voice', VOICE, 0), clip('music', MUSIC, 0)])
    expect(speechChoices(one)).toEqual({ voice: false, clips: [] })
    const two = video([clip('voice', VOICE, 0), clip('voice', VOICE, 1500)])
    expect(speechChoices(two).clips.map((c) => c.id)).toEqual(['voice-0', 'voice-1500'])
  })

  it('tells a moved or replaced clip from an unrelated change', () => {
    const doc = video([clip('voice', VOICE, 0), clip('music', MUSIC, 0)])
    const plan = speechPlan(doc)
    expect(sameSpeech(plan, speechPlan({ ...doc, name: 'Renamed' }))).toBe(true)
    expect(sameSpeech(plan, speechPlan(video([clip('voice', VOICE, 0)])))).toBe(true)
    expect(sameSpeech(plan, speechPlan(video([clip('voice', VOICE, 500)])))).toBe(false)
    expect(sameSpeech(plan, speechPlan(video([clip('voice', MUSIC, 0)])))).toBe(false)
    expect(sameSpeech(plan, null)).toBe(false)
  })
})
