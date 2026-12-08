// SPDX-License-Identifier: Apache-2.0
// The reference recording in the editor (docs/spec/music/reference.md). Loaded on first use,
// never in Music's first open.
import {
  mixReference,
  monoHead,
  SAMPLE_RATE,
  type MusicReference,
  type ReferenceMix,
  type StereoBuffer,
} from '@gladoffice/music-core'
import { contentDigest } from '@gladoffice/platform/content-digest'
import { IndexedDbStorage } from '@gladoffice/platform/storage'
import type { MusicController } from '../controller.svelte'
import type { LoopRange, Player } from '../player.svelte'

const store = new IndexedDbStorage('gladoffice-music-reference')
let held: { hash: string; buffer: Promise<AudioBuffer | undefined> } | undefined

/** Decoded at the score's rate, so playback and export need no resampling. */
async function decode(bytes: Uint8Array): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, 1, SAMPLE_RATE)
  // the decoder detaches what it is given
  return context.decodeAudioData(bytes.slice().buffer)
}

/** The recording of `hash` on this device, decoded; undefined when its bytes are not here. */
export function recording(hash: string): Promise<AudioBuffer | undefined> {
  if (held?.hash !== hash) {
    const buffer = store.get<Uint8Array>('files', hash).then((bytes) => bytes && decode(bytes))
    held = { hash, buffer }
    // a failed read or decode is asked again next time
    buffer.catch(() => held?.buffer === buffer && (held = undefined))
  }
  return held.buffer
}

/**
 * A picked file as the song's reference, one undoable step; an undecodable file changes
 * nothing. Says whether it differs from the recording the song described.
 */
export async function takeFile(controller: MusicController, file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const decoded = await decode(bytes)
  const hash = await contentDigest(bytes)
  await store.write([{ store: 'files', key: hash, value: bytes }])
  held = { hash, buffer: Promise.resolve(decoded) }
  const before = controller.doc.reference
  const result = controller.apply([
    { op: 'setReference', name: file.name.slice(0, 255) || 'audio', hash, size: bytes.length },
  ])
  if ('failure' in result) throw new Error(result.failure.error)
  return !!before && before.hash !== hash
}

async function channelsOf(reference: MusicReference): Promise<Float32Array[]> {
  const buffer = await recording(reference.hash)
  if (!buffer) throw new Error(`Reference audio ${reference.name} is not on this device.`)
  return Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
}

export const exportWithReference = async (
  reference: MusicReference,
  score: StereoBuffer,
  mix: ReferenceMix,
): Promise<StereoBuffer> =>
  mixReference(
    score,
    { channels: await channelsOf(reference), sampleRate: SAMPLE_RATE },
    reference,
    mix,
  )

/** `detectTempo`: the first 3 minutes heard in the hum Worker. */
export async function detectTempo(
  reference: MusicReference,
  hint: number,
  signal?: AbortSignal,
): Promise<number> {
  const channels = await channelsOf(reference)
  const [{ hearTake }, { heardTempo, MAX_HUM_SECONDS }] = await Promise.all([
    import('../hum/hear'),
    import('@gladoffice/music-core/hum'),
  ])
  const mono = monoHead(channels, MAX_HUM_SECONDS * SAMPLE_RATE)
  // the score's tempo only bounds how short a pitch glide may be (hum.md step 4)
  const bpm = heardTempo(
    await hearTake(mono, SAMPLE_RATE, { bpm: hint, ...(signal ? { signal } : {}) }),
  )
  if (!bpm) throw new Error(`No steady beat was heard in ${reference.name}.`)
  return bpm
}

export type Listen = 'both' | 'score' | 'reference'

/** The player's follower: one node per start, on the score's clock, through one gain. */
export class ReferencePlayback {
  private nodes = new Set<AudioBufferSourceNode>()
  private gain: GainNode | undefined
  buffer: AudioBuffer | undefined
  private level = 0
  private offset = 0

  constructor(private player: Player) {
    player.follower = this
  }

  start(context: AudioContext, at: number, seconds: number, loop: LoopRange | null): void {
    const buffer = this.buffer
    // a loop the recording does not cover would drift from the score's: it plays without it
    if (
      !buffer ||
      (loop && (loop.start + this.offset < 0 || loop.end + this.offset > buffer.duration))
    )
      return
    if (this.gain?.context !== context) {
      this.gain = context.createGain()
      this.gain.connect(context.destination)
    }
    this.gain.gain.value = this.level
    const node = context.createBufferSource()
    node.buffer = buffer
    node.connect(this.gain)
    const from = seconds + this.offset
    if (loop) {
      node.loop = true
      node.loopStart = loop.start + this.offset
      node.loopEnd = loop.end + this.offset
    }
    // a moment before the recording starts: it starts that much later
    if (from >= 0) node.start(at, from)
    else node.start(at - from)
    node.onended = () => {
      node.disconnect()
      this.nodes.delete(node)
    }
    this.nodes.add(node)
  }

  stop(when?: number): void {
    for (const node of this.nodes) node.stop(when)
  }

  set(reference: MusicReference, listen: Listen): void {
    this.offset = reference.offsetMs / 1000
    this.level = reference.muted || listen === 'score' ? 0 : reference.volume
    if (this.gain) this.gain.gain.value = this.level
    this.player.setScoreLevel(listen === 'reference' ? 0 : 1)
  }

  dispose(): void {
    this.stop()
    if (this.player.follower === this) this.player.follower = null
    this.player.setScoreLevel(1)
  }
}
