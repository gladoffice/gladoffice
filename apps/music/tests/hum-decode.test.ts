// SPDX-License-Identifier: Apache-2.0
// A picked or attached audio file decoded by the browser (docs/spec/music/hum.md, From an
// audio file), with a fake OfflineAudioContext standing in for the decoder.
import { afterEach, expect, it, vi } from 'vitest'
import { MAX_HUM_SECONDS } from '@gladoffice/music-core/hum'
import { MAX_HUM_BYTES } from '@gladoffice/audio-core/hum-audio'
import { decodeHumFile, HUM_FILE_RATE, HumFileError } from '../src/hum/decode'

/**
 * A decoder that hands back `channels` at the rate it was asked for, or fails; the media
 * element reads `stated` seconds from the headers.
 */
function fakeDecoder(channels: Float32Array[] | 'fail', stated = NaN) {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = () => 'blob:take'
      static override revokeObjectURL = () => {}
    },
  )
  vi.stubGlobal(
    'Audio',
    class {
      duration = NaN
      onloadedmetadata: (() => void) | null = null
      onerror: (() => void) | null = null
      removeAttribute() {}
      set src(_: string) {
        this.duration = stated
        queueMicrotask(() => this.onloadedmetadata?.())
      }
    },
  )
  const made: { sampleRate: number }[] = []
  const decode = vi.fn(async () => {
    if (channels === 'fail') throw new DOMException('Unable to decode audio data', 'EncodingError')
    return {
      numberOfChannels: channels.length,
      length: channels[0]!.length,
      sampleRate: made.at(-1)!.sampleRate,
      getChannelData: (c: number) => channels[c]!,
    }
  })
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      constructor(options: { sampleRate: number }) {
        made.push(options)
      }
      decodeAudioData = decode
    },
  )
  return { made, decode }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const bytes = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0])

it('decodeHumFile mixes the decoded channels to mono at 16 kHz', async () => {
  const { made } = fakeDecoder([new Float32Array([1, 0.5, 0]), new Float32Array([0, 0.5, -1])])
  const { samples, sampleRate } = await decodeHumFile(bytes, 'take.mp3')
  expect(made).toEqual([expect.objectContaining({ sampleRate: HUM_FILE_RATE })])
  expect(HUM_FILE_RATE).toBe(16_000)
  expect(sampleRate).toBe(HUM_FILE_RATE)
  expect([...samples]).toEqual([0.5, 0.5, -0.5])
})

it('decodeHumFile refuses a file over 16 MiB before it is decoded', async () => {
  const { decode } = fakeDecoder([new Float32Array(4)])
  const large = new Uint8Array(MAX_HUM_BYTES + 1)
  const refusal = await decodeHumFile(large, 'long.mp3').catch((error: unknown) => error)
  expect(refusal).toBeInstanceOf(HumFileError)
  expect(refusal).toMatchObject({ reason: 'tooLarge' })
  expect((refusal as Error).message).toContain('long.mp3 is larger than 16 MiB')
  expect(decode).not.toHaveBeenCalled()
  // a picked file is not even read
  const picked = new File([large], 'long.mp3')
  const read = vi.spyOn(picked, 'arrayBuffer')
  await expect(decodeHumFile(picked, 'long.mp3')).rejects.toMatchObject({ reason: 'tooLarge' })
  expect(read).not.toHaveBeenCalled()
  // exactly the limit is taken
  await expect(decodeHumFile(new Uint8Array(MAX_HUM_BYTES), 'ok.mp3')).resolves.toBeTruthy()
})

it('decodeHumFile refuses a decoded length over the limit', async () => {
  fakeDecoder([new Float32Array(MAX_HUM_SECONDS * HUM_FILE_RATE + 1)])
  const refusal = await decodeHumFile(bytes, 'concert.m4a').catch((error: unknown) => error)
  expect(refusal).toMatchObject({ reason: 'tooLong' })
  expect((refusal as Error).message).toContain('concert.m4a is longer than 3 minutes')
  fakeDecoder([new Float32Array(MAX_HUM_SECONDS * HUM_FILE_RATE)])
  await expect(decodeHumFile(bytes, 'song.m4a')).resolves.toMatchObject({
    sampleRate: HUM_FILE_RATE,
  })
  // two hours of a low bit rate in a few MB: refused by its stated length, never decoded
  const { decode } = fakeDecoder([new Float32Array(4)], 7200)
  await expect(decodeHumFile(bytes, 'lecture.opus')).rejects.toMatchObject({ reason: 'tooLong' })
  expect(decode).not.toHaveBeenCalled()
  // a recording that states no length (a stream) is left to the decoder
  fakeDecoder([new Float32Array(4)], Infinity)
  await expect(decodeHumFile(bytes, 'take.webm')).resolves.toBeTruthy()
  // a VBR MP3 whose headers overstate a two-minute song is decoded and taken
  fakeDecoder([new Float32Array(120 * HUM_FILE_RATE)], 412)
  await expect(decodeHumFile(bytes, 'song.mp3')).resolves.toBeTruthy()
})

it('decodeHumFile says when the browser cannot decode a file', async () => {
  fakeDecoder('fail')
  const refusal = await decodeHumFile(bytes, 'notes.txt').catch((error: unknown) => error)
  expect(refusal).toMatchObject({ reason: 'undecodable' })
  expect((refusal as Error).message).toContain('convert it to WAV or FLAC')
  // a browser with no decoder at all says the same
  vi.unstubAllGlobals()
  vi.stubGlobal('OfflineAudioContext', undefined)
  await expect(decodeHumFile(bytes, 'take.mp3')).rejects.toMatchObject({ reason: 'undecodable' })
})

it('decodeHumFile drops a decode its signal stops', async () => {
  const { decode } = fakeDecoder([new Float32Array(4)])
  const stop = new AbortController()
  // stopped while the file is read: the decoder never starts
  const picked = new File([bytes], 'take.mp3')
  vi.spyOn(picked, 'arrayBuffer').mockImplementation(async () => {
    stop.abort()
    return bytes.slice().buffer
  })
  await expect(decodeHumFile(picked, 'take.mp3', stop.signal)).rejects.toThrow()
  await new Promise((resolve) => setTimeout(resolve))
  expect(decode).not.toHaveBeenCalled()
})
