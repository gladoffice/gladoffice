// SPDX-License-Identifier: Apache-2.0
/**
 * Play on entry (docs/spec/music.md, Note entry and editing): a written or dragged note
 * sounds briefly with its track's instrument. A one-beat score renders in its own render
 * Worker, so the song's incremental render cache is left alone.
 */
import type { MusicDoc, NoteEvent } from '@gladoffice/music-core'
import type { RenderReply, RenderRequest } from './render-worker'

const STORAGE_KEY = 'gladoffice-music-play-on-entry'
/** How long a preview sounds, in seconds, with a short fade at its end. */
const LENGTH = 0.6
const FADE = 0.12

/** Whether entered notes sound (on unless turned off in this browser). */
export function readPlayOnEntry(): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}
export function writePlayOnEntry(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // blocked storage only loses the memory
  }
}

/** A one-beat score with the track alone playing the pitches as a quarter note. */
export function previewDoc(doc: MusicDoc, trackId: string, pitches: number[]): MusicDoc | null {
  const track = doc.tracks.find((t) => t.id === trackId)
  if (!track || !pitches.length) return null
  const [pitch, ...chord] = pitches
  const notes: NoteEvent[] = [
    { pitch: pitch!, ...(chord.length ? { chord } : {}), dur: { base: 4 } },
    { pitch: null, dur: { base: 4 } },
  ]
  return {
    ...doc,
    global: { ...doc.global, bpm: 120, timeSig: [2, 4] },
    sections: [{ id: 'preview', name: 'Preview', bars: [{ notes: { [track.id]: notes } }] }],
    form: ['preview'],
    tracks: [{ ...track, mix: { ...track.mix, mute: false, solo: false } }],
  }
}

export class NotePreview {
  private worker: Worker | null = null
  private context: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null
  private latest = 0

  play(doc: MusicDoc, track: string, pitches: number[]): void {
    const score = previewDoc(doc, track, pitches)
    if (!score || typeof Worker === 'undefined' || typeof AudioContext === 'undefined') return
    try {
      // created on a user gesture, so the context may start
      this.context ??= new AudioContext()
      void this.context.resume().catch(() => {})
      if (!this.worker) {
        this.worker = new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' })
        this.worker.addEventListener('message', (event: MessageEvent<RenderReply>) =>
          this.sound(event.data),
        )
        this.worker.addEventListener('error', (event) => {
          event.preventDefault()
          this.dispose()
        })
      }
      const id = ++this.latest
      this.worker.postMessage({
        id,
        doc: JSON.parse(JSON.stringify(score)),
      } satisfies RenderRequest)
    } catch {
      // a preview that cannot sound is skipped; entry goes on
    }
  }

  private sound(reply: RenderReply): void {
    // a one-beat score always comes back whole (never in progressive chunks)
    if (reply.id !== this.latest || !this.context) return
    if (!('left' in reply) || !('sampleRate' in reply)) return
    const context = this.context
    const frames = Math.min(reply.left.length, Math.round(LENGTH * reply.sampleRate))
    if (frames <= 0) return
    const buffer = context.createBuffer(2, frames, reply.sampleRate)
    buffer.copyToChannel(reply.left.subarray(0, frames) as Float32Array<ArrayBuffer>, 0)
    buffer.copyToChannel(reply.right.subarray(0, frames) as Float32Array<ArrayBuffer>, 1)
    this.source?.stop()
    const source = context.createBufferSource()
    const gain = context.createGain()
    const now = context.currentTime
    gain.gain.setValueAtTime(1, now + LENGTH - FADE)
    gain.gain.linearRampToValueAtTime(0, now + LENGTH)
    source.buffer = buffer
    source.connect(gain).connect(context.destination)
    source.start()
    this.source = source
  }

  dispose(): void {
    this.worker?.terminate()
    this.worker = null
    this.source?.stop()
    this.source = null
    void this.context?.close().catch(() => {})
    this.context = null
  }
}
