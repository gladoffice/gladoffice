// SPDX-License-Identifier: Apache-2.0
// A WebM's video track is found by its element tree, however much precedes its Tracks
// (docs/format/gladaudio.md, Media): a project never keeps a video as a sound.
import { describe, expect, it } from 'vitest'
import { isVideoBytes } from '../src/project-media'
import { keepableSource } from '../src/source-keep'

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const join = (...parts: ArrayLike<number>[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
/** an EBML element: its id, its size (one byte when it fits, else eight, or unknown), its body */
const element = (id: number[], body: ArrayLike<number>, unknown = false) => {
  if (!unknown && body.length < 127) return join(id, [0x80 | body.length], body)
  const size = [0x01, 0, 0, 0, 0, 0, 0, 0]
  let n = body.length
  for (let i = 7; i >= 1; i--, n = Math.floor(n / 256)) size[i] = unknown ? 0xff : n % 256
  if (unknown) size[0] = 0x01
  return join(id, size, body)
}
const EBML = element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x82], ascii('webm')))
const VOID = (bytes: number) => element([0xec], new Uint8Array(bytes))
const track = (type: number, codec: string) =>
  element([0xae], join(element([0x83], [type]), element([0x86], ascii(codec))))
const TRACKS = (...entries: Uint8Array[]) => element([0x16, 0x54, 0xae, 0x6b], join(...entries))
const CLUSTER = element([0x1f, 0x43, 0xb6, 0x75], new Uint8Array(64))
const segment = (unknown: boolean, ...children: Uint8Array[]) =>
  element([0x18, 0x53, 0x80, 0x67], join(...children), unknown)

const PAD = 2 * 1024 ** 2

describe('WebM video detection', () => {
  it('a WebM with a video track after 2 MiB of Void padding is a video', () => {
    const webm = join(
      EBML,
      segment(false, VOID(PAD), TRACKS(track(2, 'A_OPUS'), track(1, 'V_VP9')), CLUSTER),
    )
    expect(isVideoBytes(webm)).toBe(true)
    expect(keepableSource(webm, 4800)).toBe(false)
    // the codec alone says so too, and a Segment of unknown size is read to the end
    const byCodec = join(EBML, segment(true, VOID(PAD), TRACKS(track(0, 'V_AV1')), CLUSTER))
    expect(isVideoBytes(byCodec)).toBe(true)
  })

  it('an audio-only WebM with the same padding is not a video', () => {
    const webm = join(EBML, segment(false, VOID(PAD), TRACKS(track(2, 'A_OPUS')), CLUSTER))
    expect(isVideoBytes(webm)).toBe(false)
    expect(isVideoBytes(join(EBML, segment(true, VOID(PAD), TRACKS(track(2, 'A_OPUS')))))).toBe(
      false,
    )
  })

  it('a Matroska file is a video by its Tracks, never by its DocType', () => {
    const MKA = element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x82], ascii('matroska')))
    const audio = join(MKA, segment(false, TRACKS(track(2, 'A_OPUS')), CLUSTER))
    expect(isVideoBytes(audio)).toBe(false)
    const video = join(MKA, segment(false, TRACKS(track(2, 'A_OPUS'), track(1, 'V_MPEG4/ISO/AVC'))))
    expect(isVideoBytes(video)).toBe(true)
  })

  it('a WebM whose clusters come before its Tracks falls back to the bounded codec scan', () => {
    const early = join(EBML, segment(true, CLUSTER, TRACKS(track(1, 'V_VP8'))))
    expect(isVideoBytes(early)).toBe(true)
  })
})

describe('WebM and Matroska originals are kept only when their Tracks prove them audio-only', () => {
  it('a Cluster before Tracks with a video codec past the first MiB is not kept', () => {
    const late = join(EBML, segment(true, CLUSTER, VOID(PAD), TRACKS(track(1, 'V_VP9'))))
    expect(keepableSource(late, 4800)).toBe(false)
    // nor an audio-only one in that order: its Tracks are never reached
    const audio = join(EBML, segment(true, CLUSTER, TRACKS(track(2, 'A_OPUS'))))
    expect(keepableSource(audio, 4800)).toBe(false)
  })

  it('a damaged or cut-short tree is not kept', () => {
    const whole = join(EBML, segment(false, TRACKS(track(2, 'A_OPUS')), CLUSTER))
    expect(keepableSource(whole.subarray(0, whole.length - 10), 4800)).toBe(false)
  })

  it('a proven audio-only WebM or Matroska file is kept', () => {
    const webm = join(EBML, segment(false, VOID(PAD), TRACKS(track(2, 'A_OPUS')), CLUSTER))
    expect(keepableSource(webm, 4800)).toBe(true)
    const MKA = element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x82], ascii('matroska')))
    const mka = join(MKA, segment(true, TRACKS(track(2, 'A_VORBIS')), CLUSTER))
    expect(keepableSource(mka, 4800)).toBe(true)
  })
})

describe('a WebM or Matroska file of more than one Segment (the sixth review)', () => {
  /** a block of a cluster: a SimpleBlock of 32 bytes */
  const BLOCK = element([0xa3], new Uint8Array(32))
  /** a cluster of unknown size, as MediaRecorder writes it */
  const liveCluster = () =>
    element([0x1f, 0x43, 0xb6, 0x75], join(element([0xe7], [0]), BLOCK, BLOCK), true)

  it('a second Segment, after a whole one or inside one of unknown size, proves nothing: not kept', () => {
    const audio = segment(false, TRACKS(track(2, 'A_OPUS')), CLUSTER)
    const video = segment(false, TRACKS(track(1, 'V_VP9')), CLUSTER)
    expect(keepableSource(join(EBML, audio, video), 4800)).toBe(false)
    const open = segment(true, TRACKS(track(2, 'A_OPUS')), liveCluster(), liveCluster(), video)
    expect(keepableSource(join(EBML, open), 4800)).toBe(false)
  })

  it('a recording of unknown sizes, its clusters ended by the next, is kept', () => {
    const live = segment(true, TRACKS(track(2, 'A_OPUS')), liveCluster(), liveCluster())
    expect(keepableSource(join(EBML, live), 4800)).toBe(true)
  })
})
