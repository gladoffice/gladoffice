// SPDX-License-Identifier: Apache-2.0
// A long recording cut into its scenes' files (docs/spec/video.md, 15, Longer than a scene). The
// packets are made up: each holds its own time.
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
  WebMOutputFormat,
  type OutputFormat,
} from 'mediabunny'
import { bytesToDataUrl, dataUrlBytes } from '@gladoffice/platform/base64'
import { expect, it, vi } from 'vitest'
import { splitRecording } from './split-recording'

// node has none, and jsdom's own arrays are refused by mediabunny
vi.stubGlobal(
  'FileReader',
  class {
    result = ''
    onload = () => {}
    async readAsDataURL(file: Blob) {
      this.result = bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), file.type)
      this.onload()
    }
  },
)

const MINUTE = 60_000
const opusHead = new Uint8Array([
  79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 56, 1, 128, 187, 0, 0, 0, 0, 0,
])

interface Made {
  /** s between two pictures, and between two key frames */
  picture?: [every: number, keys: number]
  /** every other picture is made from the next one too, which is in the file before it */
  between?: boolean
  /** s where the sound ends, and between two packets of it */
  sound?: number
  every?: number
}

const formats: Record<string, () => OutputFormat> = {
  'video/mp4': () => new Mp4OutputFormat(),
  'audio/ogg': () => new OggOutputFormat(),
}

/** a file `length` s long; every packet says what it is and when: `V12.5;` */
async function made(
  length: number,
  { picture, between, sound, every: step = 0.1 }: Made,
  type = 'video/webm',
) {
  const target = new BufferTarget()
  const output = new Output({ format: formats[type]?.() ?? new WebMOutputFormat(), target })
  const video = picture && new EncodedVideoPacketSource('vp8')
  const audio = sound ? new EncodedAudioPacketSource('opus') : undefined
  if (video) output.addVideoTrack(video)
  if (audio) output.addAudioTrack(audio)
  await output.start()
  const bytes = (kind: string, at: number) => new TextEncoder().encode(`${kind}${at};`.padEnd(24))
  const pictures = async () => {
    const [every, keys] = picture!
    const group = Math.round(keys / every)
    for (let k = 0; k * every < length; k++) {
      const place = k % group
      const swap = between && place && place < group - 1 ? (place % 2 ? 1 : -1) : 0
      const at = (k + swap) * every
      const type = place ? 'delta' : 'key'
      await video!.add(new EncodedPacket(bytes('V', at), type, at, every), {
        decoderConfig: { codec: 'vp8', codedWidth: 64, codedHeight: 36 },
      })
    }
    video!.close()
  }
  const sounds = async () => {
    for (let n = 0; n < Math.round(sound! / step); n++)
      await audio!.add(new EncodedPacket(bytes('A', n * step), 'key', n * step, step), {
        decoderConfig: {
          codec: 'opus',
          sampleRate: 48000,
          numberOfChannels: 1,
          description: opusHead,
        },
      })
    audio!.close()
  }
  await Promise.all([video && pictures(), audio && sounds()])
  await output.finalize()
  return new Blob([target.buffer!], { type })
}

/** each track's packets: what they say, and the ms they have in this file */
async function read(file: Blob) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  const out: Record<string, { is: number; at: number; key: boolean }[]> = {}
  for (const track of await input.getTracks()) {
    const list: { is: number; at: number; key: boolean }[] = (out[track.type] = [])
    for await (const p of new EncodedPacketSink(track).packets())
      list.push({
        is: Math.round(Number(new TextDecoder().decode(p.data).slice(1).split(';')[0]) * 1000),
        at: Math.round(p.timestamp * 1000),
        key: p.type === 'key',
      })
  }
  return out
}
const blob = (src: string) => new Blob([dataUrlBytes(src)])
const clip = async (file: Blob, at: number, duration: number) => ({
  src: bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), file.type),
  at,
  duration,
})

it('every scene has its own pictures, none missing or in two files, from a key frame on', async () => {
  const file = await made(25 * 60, { picture: [0.5, 7] })
  const parts = await splitRecording(file, 25 * MINUTE, [], [])
  // the last key frames before 10 minutes, and before 10 minutes more
  expect(parts.map(({ from, to }) => [from, to])).toEqual([
    [0, 595_000],
    [595_000, 1_190_000],
    [1_190_000, 25 * MINUTE],
  ])
  const all = []
  for (const part of parts) {
    const { video } = await read(part.file)
    expect(part.offset).toBe(0)
    expect(video![0]).toMatchObject({ at: 0, key: true })
    expect(video!.every(({ is, at }) => is === at + part.from)).toBe(true)
    all.push(...video!.map(({ is }) => is))
  }
  expect(all).toEqual(Array.from({ length: 3000 }, (_, n) => n * 500))
})

it('a screen that never changed is cut at the mark and shows its picture in both scenes', async () => {
  const file = await made(0.5, { picture: [0.5, 1] })
  const parts = await splitRecording(file, 12 * MINUTE, [], [])
  expect(parts.map(({ to }) => to)).toEqual([10 * MINUTE, 12 * MINUTE])
  for (const { file } of parts)
    expect((await read(file)).video).toEqual([{ is: 0, at: 0, key: true }])
})

it('a rest too short for a scene takes some of the one before', async () => {
  const file = await made(600.2, { picture: [0.1, 0.1] })
  const parts = await splitRecording(file, 600_200, [], [])
  expect(parts.map(({ to }) => to)).toEqual([599_700, 600_200])
})

it('the sound has a moment before the cut to come to its level, which the clip trims', async () => {
  const file = await made(12 * 60, { picture: [0.5, 5], sound: 12 * 60 })
  const [one, two] = await splitRecording(file, 12 * MINUTE, [], [])
  expect([one!.offset, two!.offset]).toEqual([0, 200])
  expect((await read(one!.file)).audio!.at(-1)).toMatchObject({ is: 600_000, at: 600_000 })
  const { video, audio } = await read(two!.file)
  expect(audio![0]).toMatchObject({ is: 599_800, at: 0 })
  // seen from the file's start too, where the offset is not known
  expect(video!.slice(0, 2)).toMatchObject([
    { is: 600_000, at: 0 },
    { is: 600_500, at: 700 },
  ])
})

it('the voice goes on at the cut wherever its packets begin', async () => {
  const file = await made(0.5, { picture: [0.5, 1] })
  // Chrome's packets of 60 ms, from a microphone that came 90 ms after the screen
  const voice = await clip(await made(720, { sound: 720, every: 0.06 }, 'audio/webm'), 90, 719_910)
  const parts = await splitRecording(file, 12 * MINUTE, [], [voice])
  const { src, at, offset = 0 } = parts[1]!.voice[0]!
  const [first] = (await read(blob(src))).audio!
  expect(first!.at).toBe(0)
  expect(Math.abs(first!.is + offset - (at - 90))).toBeLessThanOrEqual(1)
  expect(offset).toBeGreaterThanOrEqual(200)
})

it('no picture is lost where the file has them in the order they are decoded', async () => {
  const file = await made(13 * 60, { picture: [0.5, 7], between: true }, 'video/mp4')
  const parts = await splitRecording(file, 719_700, [], [])
  const all = []
  for (const part of parts) {
    const video = (await read(part.file)).video!.sort((a, b) => a.is - b.is)
    expect(video.every(({ is, at }) => is === at + part.from)).toBe(true)
    all.push(...video.map(({ is }) => is))
  }
  expect(all).toEqual(Array.from({ length: 1440 }, (_, n) => n * 500))
})

it('a voice recorded as Ogg is cut into Ogg files', async () => {
  const file = await made(0.5, { picture: [0.5, 1] })
  const ogg = await made(660, { sound: 660, every: 0.02 }, 'audio/ogg')
  const parts = await splitRecording(file, 11 * MINUTE, [], [await clip(ogg, 0, 11 * MINUTE)])
  const { src } = parts[1]!.voice[0]!
  expect(src).toMatch(/^data:audio\/ogg;base64,T2dnU/)
  expect((await read(blob(src))).audio!.at(-1)!.is).toBe(659_980)
})

it('the camera and the voice are cut where the screen is', async () => {
  const file = await made(12 * 60, { picture: [0.5, 7] })
  const camera = await clip(await made(12 * 60, { picture: [0.25, 1] }), 200, 12 * MINUTE - 200)
  // the microphone went away in the first scene
  const voice = await clip(await made(300, { sound: 300 }, 'audio/webm'), 100, 5 * MINUTE)
  const parts = await splitRecording(file, 12 * MINUTE, [camera], [voice])
  expect(parts.map((part) => part.camera)).toMatchObject([
    [{ at: 200, duration: 594_800, offset: 0 }],
    // its key frame at 594 s of its own time is 594.2 s of the screen's
    [{ at: 595_000, duration: 125_000, offset: 800 }],
  ])
  const second = await read(blob(parts[1]!.camera[0]!.src))
  expect(second.video![0]).toEqual({ is: 594_000, at: 0, key: true })
  expect(parts.map((part) => part.voice.length)).toEqual([1, 0])
})

it('a recording without a key frame to cut at is refused', async () => {
  const file = await made(12 * 60, { picture: [0.5, 10_000] })
  await expect(splitRecording(file, 12 * MINUTE, [], [])).rejects.toThrow('No key packet')
})
