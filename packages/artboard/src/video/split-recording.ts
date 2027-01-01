// SPDX-License-Identifier: Apache-2.0
// A recording longer than a scene as files of its own for each scene (docs/spec/video.md, 15,
// Longer than a scene): the packets are copied, nothing is encoded again.
import { blobOf, blobToDataUrl } from '@gladoffice/platform/base64'
import {
  BlobSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MATROSKA,
  MP4,
  Mp4OutputFormat,
  OGG,
  OggOutputFormat,
  Output,
  WEBM,
  WebMOutputFormat,
  type AudioCodec,
  type InputAudioTrack,
  type InputVideoTrack,
  type VideoCodec,
} from 'mediabunny'
import type { ArtboardDocument, MediaElement } from '../types'
import type { TalkClip, TalkRecording } from '../types-show'
import type { RecordedClip, RecordedPart } from './screen-scene'
import { SCENE_MAX, SCENE_MIN, TIME_MIN, elementWindow, sceneLength } from './model'

/** s of sound before a cut, at least, trimmed by the clip: a decoder needs it to come to its level */
const LEAD = 0.2
/** s: Opus gives its first 6.5 ms away, so the packet that ends at a cut ends too soon */
const TAIL = 0.02
/** s: files count in ms, more or less */
const NEAR = 0.0006

interface Packet {
  timestamp: number
  key: boolean
}

async function readTracks(blob: Blob) {
  const input = new Input({ source: new BlobSource(blob), formats: [WEBM, MATROSKA, MP4, OGG] })
  const tracks = await Promise.all(
    (await input.getTracks()).map(async (track) => {
      const sink = new EncodedPacketSink(track)
      // a packet kept would keep the part of the file it was read from in memory
      const packets: Packet[] = []
      // in a file without an index the sink's own search misses key packets
      for await (const p of sink.packets(undefined, undefined, { metadataOnly: true }))
        packets.push({ timestamp: p.timestamp, key: p.type === 'key' })
      // they come in the order they are decoded
      packets.sort((a, b) => a.timestamp - b.timestamp)
      return { track: track as InputVideoTrack | InputAudioTrack, sink, packets }
    }),
  )
  return { input, tracks }
}
type Tracks = Awaited<ReturnType<typeof readTracks>>['tracks']

/** the picture shown at `at` (s) and the key packet it is decoded from */
function pictureAt(packets: readonly Packet[], at: number) {
  const before = packets.filter((p) => p.timestamp <= at + NEAR)
  const shown = before.at(-1) ?? packets[0]
  const key = before.filter((p) => p.key).at(-1) ?? packets[0]
  return { key, still: key === shown }
}

/** ms where the scenes begin and end; a picture is whole only from a key packet on */
function sceneCuts(tracks: Tracks, length: number): number[] {
  const packets = tracks.find(({ track }) => track.isVideoTrack())?.packets ?? []
  const cuts = [0]
  let last = 0
  while (length - last > SCENE_MAX) {
    const mark = Math.min(last + SCENE_MAX, length - SCENE_MIN)
    const { key, still } = pictureAt(packets, mark / 1000)
    const cut = still || !key ? mark : Math.round(key.timestamp * 1000)
    if (cut - last < SCENE_MIN) throw new Error('No key packet to cut the recording at')
    cuts.push((last = cut))
  }
  return [...cuts, length]
}

/** `from` to `to` (ms) as a file, and the ms at its start that belong to the scene before */
async function cutOut(tracks: Tracks, type: string, from: number, to: number) {
  const [start, end] = [from / 1000, to / 1000]
  // where the file begins: some players leave out a silence before its first packet
  let zero = start
  const starts = tracks.map(({ track, packets }) => {
    const { key, still } = pictureAt(packets, track.isVideoTrack() ? start : start - LEAD)
    if (start && key && !(track.isVideoTrack() && still)) zero = Math.min(zero, key.timestamp)
    return key
  })
  const offset = Math.round((start - zero) * 1000)
  const target = new BufferTarget()
  const output = new Output({
    format: type.endsWith('mp4')
      ? new Mp4OutputFormat()
      : type.endsWith('ogg')
        ? new OggOutputFormat()
        : new WebMOutputFormat(),
    target,
  })
  const copies = tracks.flatMap(({ track, sink }, k) => {
    const first = starts[k]
    if (!first || first.timestamp >= end) return []
    const video = track.isVideoTrack()
    const source = video
      ? new EncodedVideoPacketSource(track.codec as VideoCodec)
      : new EncodedAudioPacketSource(track.codec as AudioCodec)
    if (source instanceof EncodedVideoPacketSource) output.addVideoTrack(source)
    else output.addAudioTrack(source)
    const until = end + (video ? 0 : TAIL) - NEAR
    return async () => {
      const decoderConfig = (await track.getDecoderConfig()) as never
      for await (const p of sink.packets((await sink.getPacket(first.timestamp))!)) {
        // pictures made from a later one come after it, but never after the next key packet
        if (p.timestamp > until) {
          if (p.type === 'key') break
          continue
        }
        // a player that knows no offset shows the picture at once, too
        const at = video && p.timestamp === first.timestamp ? 0 : Math.max(0, p.timestamp - zero)
        await source.add(p.clone({ timestamp: at }), { decoderConfig })
      }
      source.close()
    }
  })
  await output.start()
  await Promise.all(copies.map((copy) => copy()))
  await output.finalize()
  return { file: new Blob([target.buffer!], { type }), offset }
}

/** what of each clip falls into the scenes between `cuts`, all on the recording's clock */
async function clipParts(clips: readonly TalkClip[], cuts: readonly number[]) {
  const parts: RecordedClip[][] = cuts.slice(1).map(() => [])
  for (const clip of clips) {
    const blob = await blobOf(clip.src)
    const { input, tracks } = await readTracks(blob)
    for (const [k, part] of parts.entries()) {
      const at = Math.max(clip.at, cuts[k]!)
      const end = Math.min(clip.at + clip.duration, cuts[k + 1]!)
      if (end - at < TIME_MIN) continue
      const { file, offset } = await cutOut(tracks, blob.type, at - clip.at, end - clip.at)
      part.push({ src: await blobToDataUrl(file), at, duration: end - at, offset })
    }
    input.dispose()
  }
  return parts
}

/**
 * Gives each scene of `video`, made of `talk` (talk/talk-video.ts), files of its own of the voice
 * and the camera, so that what was recorded on a deleted scene leaves the document with it. A
 * clip that cannot be read or cut stays whole.
 */
export async function cutAtScenes(video: ArtboardDocument, talk: TalkRecording): Promise<void> {
  for (const { src, duration } of [...(talk.voice ?? []), ...(talk.camera?.clips ?? [])]) {
    const plays = video.pages.flatMap((page) =>
      page.elements.flatMap((el) => {
        if (el.type !== 'media' || el.src !== src) return []
        const { start, end } = elementWindow(el, sceneLength(page))
        const from = el.clip?.offset ?? 0
        return [{ el, from, to: from + end - start }]
      }),
    )
    const cuts = plays.filter(({ from, to }) => from > 0 || to < duration)
    if (!cuts.length) continue
    try {
      const blob = await blobOf(src)
      const { input, tracks } = await readTracks(blob)
      const made: Partial<MediaElement>[] = []
      for (const { el, from, to } of cuts) {
        const { file, offset } = await cutOut(tracks, blob.type, from, to)
        const clip = { ...el.clip, offset }
        made.push({ src: await blobToDataUrl(file), duration: offset + to - from, clip })
      }
      input.dispose()
      cuts.forEach(({ el }, k) => Object.assign(el, made[k]))
    } catch {
      // it plays all the same
    }
  }
}

/** The scenes of a recording `length` ms long; rejects when it cannot be read or cut. */
export async function splitRecording(
  file: Blob,
  length: number,
  camera: readonly TalkClip[],
  voice: readonly TalkClip[],
): Promise<(RecordedPart & { file: Blob })[]> {
  const { input, tracks } = await readTracks(file)
  const cuts = sceneCuts(tracks, length)
  const [cameras, voices] = [await clipParts(camera, cuts), await clipParts(voice, cuts)]
  const parts = []
  for (const [k, from] of cuts.slice(0, -1).entries()) {
    const to = cuts[k + 1]!
    const cut = await cutOut(tracks, file.type, from, to)
    parts.push({ from, to, ...cut, camera: cameras[k]!, voice: voices[k]! })
  }
  input.dispose()
  return parts
}
