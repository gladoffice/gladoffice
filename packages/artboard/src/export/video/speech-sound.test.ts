// SPDX-License-Identifier: Apache-2.0
// The sound a video's speech is transcribed from (docs/spec/stt.md, 4).
import { describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import * as mix from './audio-mix'
import { RATE } from './audio-mix'
import { SPEECH_RATE, speechSound } from './speech-sound'

vi.mock('./audio-mix', async (original) => {
  const real = await original<typeof import('./audio-mix')>()
  return { ...real, mixWindow: vi.fn(real.mixWindow) }
})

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
      video([clip('voice', VOICE, 0), clip('music', MUSIC, 0)]),
      decode,
    )
    expect(sound!.length).toBe(3 * SPEECH_RATE)
    expect(sound![SPEECH_RATE / 2]).toBeCloseTo(0.5, 2)
    // after the voice clip ends, nothing: the music is left out
    expect(sound![Math.round(SPEECH_RATE * 1.5)]).toBe(0)
  })

  it('takes the whole sound when there is no voice, and null when there is none', async () => {
    const sound = await speechSound(video([clip('music', MUSIC, 500)]), decode)
    expect(Math.abs(sound![SPEECH_RATE])).toBeGreaterThan(0)
    expect(await speechSound(video([]), decode)).toBeNull()
  })

  it('mixes a long video in blocks, never its whole length at once, and stops on Cancel', async () => {
    const long = video([clip('voice', VOICE, 0, 100_000)], 100_000)
    const longDecode = (src: string) => decode(src, 100)
    vi.mocked(mix.mixWindow).mockClear()
    const sound = await speechSound(long, longDecode)
    expect(sound!.length).toBe(100 * SPEECH_RATE)
    const lengths = vi.mocked(mix.mixWindow).mock.calls.map((call) => call[3])
    expect(lengths.length).toBeGreaterThan(3)
    expect(Math.max(...lengths)).toBeLessThanOrEqual(30 * RATE + 192)
    // no dip where two blocks meet
    for (const at of [30 * SPEECH_RATE - 1, 30 * SPEECH_RATE, 60 * SPEECH_RATE])
      expect(sound![at]).toBeCloseTo(0.5, 2)
    const stop = new AbortController()
    stop.abort()
    await expect(speechSound(long, longDecode, stop.signal)).rejects.toThrow()
  })
})
