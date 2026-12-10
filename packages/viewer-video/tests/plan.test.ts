// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test, vi } from 'vitest'
import {
  COPY,
  copyOptions,
  fitWithin,
  mp4Audio,
  videoTrackOptions,
  planAudio,
  planVideo,
  recorderNotices,
  saveNotices,
  withInstallAdvice,
  type PlanEnv,
} from '../src/plan'

/** a browser that encodes `video` codecs up to `max` pixels on a side and `audio` codecs */
const env = (video: string[], audio: string[], max = 4096): PlanEnv => ({
  video: async (codec, width, height) => video.includes(codec) && Math.max(width, height) <= max,
  audio: async (codec) => audio.includes(codec),
})
const everything = env(['avc', 'vp9', 'vp8'], ['aac', 'opus', 'vorbis'])

const hd = { width: 1280, height: 720 }

describe('Save As codecs', () => {
  test('an MP4 holds H.264 and AAC (Opus where AAC is not encoded), a WebM VP9 or VP8 and Opus or Vorbis', async () => {
    // a VP9 or AV1 stream from a WebM is encoded as H.264 for MP4, never copied
    expect(await planVideo('mp4', { codec: 'vp9', ...hd }, true, everything)).toEqual({
      codec: 'avc',
    })
    expect(await planVideo('mp4', { codec: 'av1', ...hd }, true, everything)).toEqual({
      codec: 'avc',
    })
    // Opus becomes AAC in an MP4, AAC becomes Opus in a WebM
    expect(
      await planAudio('mp4', { codec: 'opus', sampleRate: 48000, channels: 2 }, everything),
    ).toEqual({ codec: 'aac' })
    expect(
      await planAudio('webm', { codec: 'aac', sampleRate: 44100, channels: 2 }, everything),
    ).toEqual({ codec: 'opus' })
    // H.264 or HEVC from an MP4 or MOV becomes VP9 in a WebM (VP8 where VP9 is not encoded)
    expect(await planVideo('webm', { codec: 'hevc', ...hd }, true, everything)).toEqual({
      codec: 'vp9',
    })
    expect(await planVideo('webm', { codec: 'avc', ...hd }, true, env(['vp8'], ['opus']))).toEqual({
      codec: 'vp8',
    })
    expect(
      await planAudio(
        'webm',
        { codec: 'aac', sampleRate: 44100, channels: 2 },
        env([], ['vorbis']),
      ),
    ).toEqual({ codec: 'vorbis' })
  })

  test('a stream already right for the container is kept (copied where the cut allows)', async () => {
    // the source's codec stays, so the writer copies it; no encoder is needed for the whole video
    const none = env([], [])
    expect(await planVideo('mp4', { codec: 'avc', ...hd }, true, none)).toEqual({ codec: 'avc' })
    expect(await planVideo('webm', { codec: 'vp8', ...hd }, true, none)).toEqual({ codec: 'vp8' })
    expect(await planAudio('mp4', { codec: 'aac', sampleRate: 48000, channels: 2 }, none)).toEqual({
      codec: 'aac',
    })
    // a cut is re-encoded where it does not start on a key frame: the same codec, if encoded
    expect(await planVideo('webm', { codec: 'vp8', ...hd }, false, everything)).toEqual({
      codec: 'vp8',
    })
    // a cut of a codec this browser cannot encode: another one of the container
    expect(await planVideo('webm', { codec: 'vp8', ...hd }, false, env(['vp9'], []))).toEqual({
      codec: 'vp9',
    })
  })

  test('MP4 sound is AAC where the browser encodes it, else Opus', async () => {
    const opus = { codec: 'opus', sampleRate: 48000, channels: 2 }
    // Opus sound becomes AAC where AAC is encoded, never copied as Opus
    expect(await planAudio('mp4', opus, env(['avc'], ['aac']))).toEqual({ codec: 'aac' })
    // no AAC encoder (Chromium builds without one, Firefox): Opus, copied or encoded
    const noAac = env(['avc'], ['opus'])
    expect(await planAudio('mp4', opus, noAac)).toEqual({ codec: 'opus' })
    expect(await planAudio('mp4', opus, env(['avc'], []))).toEqual({ codec: 'opus' })
    expect(
      await planAudio('mp4', { codec: 'vorbis', sampleRate: 44100, channels: 2 }, noAac),
    ).toEqual({ codec: 'opus' })
    // AAC sound stays AAC (copied) even with no encoder at all
    expect(
      await planAudio('mp4', { codec: 'aac', sampleRate: 44100, channels: 2 }, env([], [])),
    ).toEqual({ codec: 'aac' })
  })

  test('an Opus track the browser cannot decode is copied into the MP4, never dropped for AAC', async () => {
    // AAC is encodable (the bundled encoder), but re-encoding needs the Opus decoded first
    const asked: string[] = []
    const aac: PlanEnv = {
      video: async () => true,
      audio: async (codec) => (asked.push(codec), codec === 'aac'),
    }
    const opus = { codec: 'opus', sampleRate: 48000, channels: 1 }
    expect(await planAudio('mp4', { ...opus, decodable: false }, aac)).toEqual({ codec: 'opus' })
    // nothing is asked of the encoders, so the bundled one is not even loaded
    expect(asked).toEqual([])
    // decodable: it becomes AAC as before
    expect(await planAudio('mp4', { ...opus, decodable: true }, aac)).toEqual({ codec: 'aac' })
  })

  test('an AAC track kept in the MP4 readies the AAC encoder for the writer, who may re-encode it', async () => {
    // the writer re-encodes what it cannot copy (a priming packet before zero, a cut): the
    // bundled encoder must be registered then, or the sound is lost
    const asked: string[] = []
    const env: PlanEnv = {
      video: async () => true,
      audio: async (codec) => (asked.push(codec), false),
    }
    const aac = { codec: 'aac', sampleRate: 44100, channels: 2 }
    expect(await planAudio('mp4', aac, env)).toEqual({ codec: 'aac' })
    expect(asked).toEqual(['aac'])
  })

  test('the writer copies sound from its warm-up packet and re-encodes the picture of a cut', () => {
    // AAC and Opus copies start a packet early (the decoder's warm-up: an AAC priming packet
    // 23 ms before zero, an Opus packet 39 ms before a cut at 0.2 s); a copy refused there
    // needs a decoder, and sound the browser cannot decode would be lost
    expect(COPY.boundaryTolerance).toBeGreaterThanOrEqual(2 * (1024 / 8000))
    // the picture of a cut is re-encoded, never copied from a key frame before the cut
    expect(videoTrackOptions({ codec: 'avc' }, false)).toEqual({
      codec: 'avc',
      forceTranscode: true,
    })
    expect(videoTrackOptions({ codec: 'avc' }, true)).toEqual({ codec: 'avc' })
    expect(videoTrackOptions({ codec: 'vp9', width: 1920, height: 1080 }, true)).toEqual({
      codec: 'vp9',
      width: 1920,
      height: 1080,
      fit: 'contain',
    })
  })

  test('a WebM cut copies sound it cannot decode from the first packet in the part', () => {
    // a WebM takes no packet before the part (no negative times), and the browser cannot
    // re-encode sound it cannot decode: the copy starts at the first packet in the part
    expect(copyOptions('webm', false, false)).toEqual({ ...COPY, boundaryPolicy: 'shrink' })
    // otherwise from the warm-up packet before it, as an MP4's edit list allows
    expect(copyOptions('webm', false, true)).toEqual(COPY)
    expect(copyOptions('webm', true, false)).toEqual(COPY)
    expect(copyOptions('mp4', false, false)).toEqual(COPY)
  })

  test('surround sound the bundled AAC encoder cannot keep stays Opus', async () => {
    // the bundled encoder writes mono and stereo at 44.1 and 48 kHz only: 5.1 Opus would be
    // mixed down to stereo AAC, so it stays Opus (copied or encoded)
    const load = vi.fn(async () => ({ registerAacFallback: async () => true }))
    const audio = mp4Audio(async (codec) => codec === 'opus', load)
    expect(await audio('aac', 48000, 6)).toBe(false)
    expect(await audio('aac', 22050, 2)).toBe(false)
    expect(load).not.toHaveBeenCalled()
    expect(
      await planAudio(
        'mp4',
        { codec: 'opus', sampleRate: 48000, channels: 6 },
        {
          video: async () => true,
          audio,
        },
      ),
    ).toEqual({ codec: 'opus' })
    expect(await audio('aac', 48000, 2)).toBe(true)
  })

  test('MP4 Save As asks for the bundled AAC encoder only when a sound track is re-encoded as AAC', async () => {
    const load = vi.fn(async () => ({ registerAacFallback: async () => true }))
    const base = vi.fn(async (codec: string) => codec === 'opus')
    const audio = mp4Audio(base, load)
    // Opus and other codecs: the browser alone, nothing loaded
    expect(await audio('opus', 48000, 2)).toBe(true)
    expect(load).not.toHaveBeenCalled()
    // AAC the browser refuses: the bundled encoder
    expect(await audio('aac', 48000, 2)).toBe(true)
    expect(load).toHaveBeenCalledOnce()
    // its code cannot load (offline before it was ever fetched): no AAC, the plan goes on
    const offline = mp4Audio(base, async () => {
      throw new TypeError('Failed to fetch dynamically imported module')
    })
    expect(await offline('aac', 48000, 2)).toBe(false)
    expect(
      await planAudio(
        'mp4',
        { codec: 'opus', sampleRate: 48000, channels: 2 },
        {
          video: async () => true,
          audio: offline,
        },
      ),
    ).toEqual({ codec: 'opus' })
  })

  test('sound the browser cannot encode is dropped and said', async () => {
    expect(
      await planAudio('mp4', { codec: 'vorbis', sampleRate: 44100, channels: 2 }, env(['avc'], [])),
    ).toBe(null)
    expect(saveNotices('mp4', { scaled: null, soundDropped: true })).toEqual([
      { key: 'noSound', params: { format: 'MP4' } },
    ])
    expect(saveNotices('webm', { scaled: null, soundDropped: false })).toEqual([])
  })

  test('an MP4 whose sound stays Opus says so', () => {
    expect(saveNotices('mp4', { scaled: null, soundDropped: false, opus: true })).toEqual([
      { key: 'opusSound', params: {} },
    ])
    // a WebM's sound is Opus as it should be; dropped sound is not Opus
    expect(saveNotices('webm', { scaled: null, soundDropped: false, opus: true })).toEqual([])
    expect(saveNotices('mp4', { scaled: null, soundDropped: true, opus: true })).toEqual([
      { key: 'noSound', params: { format: 'MP4' } },
    ])
  })

  test('the Opus-sound notice carries the install advice where it brings AAC', () => {
    const opus = saveNotices('mp4', { scaled: null, soundDropped: false, opus: true })
    const apt = { command: 'sudo apt install gstreamer1.0-plugins-bad', aac: true }
    expect(withInstallAdvice(opus, apt)).toEqual([
      { key: 'opusSound', params: {} },
      { key: 'installAdvice', params: { command: apt.command } },
    ])
    expect(withInstallAdvice(opus, { command: null, aac: true })).toEqual([
      { key: 'opusSound', params: {} },
      { key: 'installAdviceGeneric', params: {} },
    ])
    // a browser, Fedora (no AAC from the advice) and an AppImage (no install helps): none
    for (const help of [
      null,
      { command: 'sudo dnf install x', aac: false },
      { command: null, aac: true, appimage: true },
    ])
      expect(withInstallAdvice(opus, help)).toEqual(opus)
    // sound dropped or scaled down: other causes, no advice
    const other = saveNotices('mp4', { scaled: { width: 2, height: 2 }, soundDropped: true })
    expect(withInstallAdvice(other, apt)).toEqual(other)
  })

  test('the MediaRecorder route says Opus sound when it records MP4 with Opus and sound', () => {
    expect(recorderNotices('video/mp4;codecs=avc1,opus', true)).toEqual([
      { key: 'opusSound', params: {} },
    ])
    expect(recorderNotices('video/mp4;codecs=avc1,opus', false)).toEqual([])
    expect(recorderNotices('video/mp4;codecs=avc1,mp4a.40.2', true)).toEqual([])
    expect(recorderNotices('video/webm;codecs=vp9', true)).toEqual([])
  })

  test('a video larger than the encoder takes is scaled down to fit 1920 × 1080', async () => {
    expect(fitWithin(3840, 2160)).toEqual({ width: 1920, height: 1080 })
    // portrait and odd sizes: inside the box, aspect kept, even sides
    expect(fitWithin(2160, 3840)).toEqual({ width: 608, height: 1080 })
    expect(fitWithin(4001, 1999)).toEqual({ width: 1920, height: 960 })
    expect(fitWithin(1280, 720)).toEqual({ width: 1280, height: 720 })
    const upTo1080 = env(['avc', 'vp9'], ['aac'], 1920)
    // 4K the encoder takes: kept
    expect(
      await planVideo('mp4', { codec: 'vp9', width: 3840, height: 2160 }, true, everything),
    ).toEqual({ codec: 'avc' })
    // 4K it does not take: scaled
    expect(
      await planVideo('mp4', { codec: 'vp9', width: 3840, height: 2160 }, true, upTo1080),
    ).toEqual({ codec: 'avc', width: 1920, height: 1080 })
    // a 4K cut of the container's own codec: re-encoded, so scaled too
    expect(
      await planVideo('webm', { codec: 'vp9', width: 3840, height: 2160 }, false, upTo1080),
    ).toEqual({ codec: 'vp9', width: 1920, height: 1080 })
    // nothing encodes even 1080p: no plan
    expect(
      await planVideo(
        'mp4',
        { codec: 'vp9', width: 3840, height: 2160 },
        true,
        env(['avc'], [], 1000),
      ),
    ).toBe(null)
    expect(
      saveNotices('mp4', { scaled: { width: 1920, height: 1080 }, soundDropped: true }),
    ).toEqual([
      { key: 'scaledDown', params: { format: 'MP4', width: '1920', height: '1080' } },
      { key: 'noSound', params: { format: 'MP4' } },
    ])
  })

  test('a probe that throws counts as no', async () => {
    const throwing: PlanEnv = {
      video: async () => Promise.reject(new Error('no')),
      audio: async () => Promise.reject(new Error('no')),
    }
    expect(await planVideo('mp4', { codec: 'vp9', ...hd }, true, throwing)).toBe(null)
    expect(
      await planAudio('mp4', { codec: 'vorbis', sampleRate: 48000, channels: 2 }, throwing),
    ).toBe(null)
    // Opus sound in an MP4 is then copied as Opus
    expect(
      await planAudio('mp4', { codec: 'opus', sampleRate: 48000, channels: 2 }, throwing),
    ).toEqual({ codec: 'opus' })
  })
})
