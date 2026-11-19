// SPDX-License-Identifier: Apache-2.0
// Audio clips on a video's lanes (docs/spec/video.md, 3. Audio rows): making, adding,
// changing and removing them within the model's limits.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, AudioClip } from '../types'
import { createDocument } from '../utils/factory'
import {
  addClip,
  audioDataUrl,
  clipFromAudio,
  clipFromPiece,
  clipFromSound,
  fitClip,
  removeClip,
  updateClip,
} from './clips'
import { CLIP_MAX_BYTES, MAX_CLIPS, VIDEO_MAX, validAudioClip } from './model'

const WAV = 'data:audio/wav;base64,UklGRg=='
const video = (audio?: AudioClip[]): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'video',
  ...(audio ? { audio } : {}),
})
const clip = (over: Partial<AudioClip> = {}): AudioClip => ({
  id: 'c',
  track: 'sfx',
  src: 'pop',
  name: 'Pop',
  start: 0,
  duration: 150,
  ...over,
})

describe('making clips', () => {
  it('an upload or a recording is a clip at the playhead as long as its audio', () => {
    const made = clipFromAudio(video(), {
      lane: 'voice',
      name: 'Take 1',
      src: WAV,
      seconds: 2.5,
      at: 1200,
    })
    expect(made.ok).toBe(true)
    if (!made.ok) return
    expect(made.clip).toMatchObject({
      track: 'voice',
      name: 'Take 1',
      src: WAV,
      start: 1200,
      duration: 2500,
    })
    expect(made.clip.volume).toBeUndefined()
    expect(made.clip.id).toBeTruthy()
    expect(validAudioClip(made.clip)).toBe(true)
  })

  it('a clip over 50 MB, past the 64th or not audio is refused with a reason', () => {
    const big = `data:audio/wav;base64,${'A'.repeat(Math.ceil((CLIP_MAX_BYTES * 4) / 3) + 8)}`
    expect(
      clipFromAudio(video(), { lane: 'music', name: 'x', src: big, seconds: 1, at: 0 }),
    ).toEqual({ ok: false, reason: 'too-big' })
    const full = video(Array.from({ length: MAX_CLIPS }, (_, i) => clip({ id: `c${i}` })))
    expect(clipFromAudio(full, { lane: 'sfx', name: 'x', src: WAV, seconds: 1, at: 0 })).toEqual({
      ok: false,
      reason: 'too-many',
    })
    expect(
      clipFromAudio(video(), {
        lane: 'sfx',
        name: 'x',
        src: 'data:image/png;base64,AAAA',
        seconds: 1,
        at: 0,
      }),
    ).toEqual({ ok: false, reason: 'not-audio' })
    expect(clipFromAudio(video(), { lane: 'sfx', name: 'x', src: WAV, seconds: 0, at: 0 })).toEqual(
      { ok: false, reason: 'not-audio' },
    )
    // at the 30-minute end there is no room left
    expect(
      clipFromAudio(video(), { lane: 'sfx', name: 'x', src: WAV, seconds: 1, at: VIDEO_MAX }),
    ).toEqual({ ok: false, reason: 'past-end' })
  })

  it('a clip never runs past the 30-minute limit', () => {
    const made = clipFromAudio(video(), {
      lane: 'music',
      name: 'Long',
      src: WAV,
      seconds: 600,
      at: VIDEO_MAX - 1000,
    })
    expect(made.ok && made.clip.duration).toBe(1000)
  })

  it('a built-in sound is a clip of its id and length on the Sound effects lane', () => {
    const made = clipFromSound(video(), 'whoosh', 300)
    expect(made.ok && made.clip).toMatchObject({
      track: 'sfx',
      src: 'whoosh',
      name: 'Whoosh',
      start: 300,
      duration: 800,
    })
  })

  it("a loop sound becomes a looped clip on a video's sound lane", () => {
    // docs/spec/sound-effects.md, SFX1: lengthened, it repeats
    const made = clipFromSound(video(), 'rain-loop', 0)
    expect(made.ok && made.clip).toMatchObject({
      track: 'sfx',
      src: 'rain-loop',
      name: 'Rain',
      duration: 8000,
      loop: true,
    })
    const once = clipFromSound(video(), 'whoosh', 0)
    expect(once.ok && once.clip.loop).toBeFalsy()
  })

  it('a music clip ends with the video, with a short fade out', () => {
    const piece = (o: { seconds: number; loop: boolean; at: number; fadeOut?: number }) =>
      clipFromPiece(video(), {
        src: 'data:audio/mpeg;base64,AAAA',
        name: 'Song',
        volume: 1,
        end: 5000,
        ...o,
      })
    // a 273.6 s song looped on a 5 s video, added at 1 s: 1 s to 5 s, fading out
    const long = piece({ seconds: 273.6, loop: true, at: 1000 })
    expect(long.ok && long.clip).toMatchObject({ start: 1000, duration: 4000, fadeOut: 1000 })
    // not looped, the same: cut at the end
    const once = piece({ seconds: 273.6, loop: false, at: 1000 })
    expect(once.ok && once.clip).toMatchObject({ duration: 4000, fadeOut: 1000 })
    // a short piece not looped plays once, without a fade of its own
    const short = piece({ seconds: 2, loop: false, at: 1000 })
    expect(short.ok && short.clip.duration).toBe(2000)
    expect(short.ok && short.clip.fadeOut).toBeUndefined()
    // looped, it fills the video, cut at the end with the fade
    const filled = piece({ seconds: 2, loop: true, at: 1000 })
    expect(filled.ok && filled.clip).toMatchObject({ duration: 4000, fadeOut: 1000 })
    // a clip of a second fades over its half
    const tiny = piece({ seconds: 30, loop: false, at: 4000 })
    expect(tiny.ok && tiny.clip).toMatchObject({ duration: 1000, fadeOut: 500 })
    // the playhead at the end: no room, the piece whole
    const after = piece({ seconds: 30, loop: true, at: 5000 })
    expect(after.ok && after.clip.duration).toBe(30_000)
    // an audio file on the Music lane is cut the same way
    const file = clipFromAudio(video(), {
      lane: 'music',
      name: 'Song',
      src: WAV,
      seconds: 60,
      at: 0,
      end: 5000,
    })
    expect(file.ok && file.clip).toMatchObject({ duration: 5000, fadeOut: 1000 })
  })

  it('a library piece keeps its id, volume and loop; a looped piece fills the video', () => {
    const once = clipFromPiece(video(), {
      src: 'data:audio/mpeg;base64,AAAA',
      name: 'Calm',
      piece: 'calm-1',
      seconds: 12,
      volume: 0.5,
      loop: false,
      at: 2000,
    })
    expect(once.ok && once.clip).toMatchObject({
      track: 'music',
      piece: 'calm-1',
      name: 'Calm',
      start: 2000,
      duration: 12_000,
      volume: 0.5,
    })
    expect(once.ok && once.clip.loop).toBeUndefined()
    const looped = clipFromPiece(video(), {
      src: 'data:audio/mpeg;base64,AAAA',
      name: 'Calm',
      seconds: 12,
      volume: 1,
      loop: true,
      at: 2000,
      end: 60_000,
    })
    expect(looped.ok && looped.clip).toMatchObject({ duration: 58_000, loop: true })
    expect(looped.ok && looped.clip.piece).toBeUndefined()
    expect(looped.ok && looped.clip.volume).toBeUndefined()
  })

  it('audio bytes become an audio data URL whatever the file says', () => {
    expect(audioDataUrl(new Uint8Array([1, 2, 3]), 'audio/webm;codecs=opus')).toBe(
      'data:audio/webm;codecs=opus;base64,AQID',
    )
    expect(audioDataUrl(new Uint8Array([1, 2, 3]), '')).toBe('data:audio/wav;base64,AQID')
    expect(audioDataUrl(new Uint8Array([1, 2, 3]), 'video/webm')).toBe(
      'data:audio/webm;base64,AQID',
    )
  })
})

describe('changing clips', () => {
  it('addClip appends a clip, and refuses one past the 64th', () => {
    const doc = video()
    const next = addClip(doc, clip())
    expect(next).not.toBe(doc)
    expect(next.audio).toEqual([clip()])
    expect(doc.audio).toBeUndefined()
    const full = video(Array.from({ length: MAX_CLIPS }, (_, i) => clip({ id: `c${i}` })))
    expect(addClip(full, clip({ id: 'more' }))).toBe(full)
  })

  it('updateClip moves and trims within the limits, removeClip takes it out', () => {
    const doc = video([clip({ id: 'a' }), clip({ id: 'b', duration: 2000 })])
    const moved = updateClip(doc, 'b', { start: -50, volume: 2, fadeIn: 5000, fadeOut: 5000 })
    // volume 1 and a fade of 0 are left out (absent: 1 and none)
    expect(moved.audio![1]).toEqual(clip({ id: 'b', duration: 2000, fadeIn: 2000 }))
    expect(updateClip(doc, 'b', { volume: 0.25 }).audio![1]!.volume).toBe(0.25)
    const late = updateClip(doc, 'b', { start: VIDEO_MAX - 500 })
    expect(late.audio![1]).toMatchObject({ start: VIDEO_MAX - 500, duration: 500 })
    expect(updateClip(doc, 'missing', { start: 5 })).toBe(doc)
    // the id and the lane's source stay
    expect(updateClip(doc, 'a', { id: 'z' } as Partial<AudioClip>).audio![0]!.id).toBe('a')
    const removed = removeClip(doc, 'a')
    expect(removed.audio!.map((c) => c.id)).toEqual(['b'])
    expect(removeClip(removed, 'b').audio).toBeUndefined()
    expect(removeClip(doc, 'missing')).toBe(doc)
  })

  it('fitClip keeps a clip valid: start, duration, offset, volume and fades in range', () => {
    const fit = fitClip(clip({ start: 10.4, duration: 0, offset: -3, volume: 1, fadeIn: -1 }))
    expect(fit).toEqual({ ...clip(), start: 10, duration: 100 })
    expect(validAudioClip(fit)).toBe(true)
  })
})
