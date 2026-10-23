// SPDX-License-Identifier: Apache-2.0
/**
 * A preview's renders (docs/spec/music-library.md, Library view › Preview): the first
 * section(s), at least `HEAD_SECONDS` long, then the whole piece. A render of the first
 * bars equals the start of the full render, and the second render reuses the first one's
 * segments (`MusicRenderer` caches them), so the head costs little extra.
 */
// the engine alone, without the op and file schemas (zod)
import { MusicRenderer } from '@gladoffice/music-core/engine'
import type { MusicDoc } from '@gladoffice/music-core'

export const HEAD_SECONDS = 6

export interface RenderPart {
  part: 'head' | 'full'
  left: Float32Array
  right: Float32Array
  sampleRate: number
  /** seconds of the render that equal the full piece's start (the head's bars) */
  valid: number
}

/** The first form entries lasting at least `HEAD_SECONDS`, or null when that is the whole form. */
export function headOf(doc: MusicDoc): { doc: MusicDoc; seconds: number } | null {
  const bars = new Map(doc.sections.map((section) => [section.id, section.bars.length]))
  // a bar's quarter beats (music-core's barBeats), without importing the file schemas
  const [upper, lower] = doc.global.timeSig
  const barSeconds = (((upper * 4) / lower) * 60) / doc.global.bpm
  let seconds = 0
  for (let i = 0; i < doc.form.length - 1; i++) {
    seconds += (bars.get(doc.form[i]!) ?? 0) * barSeconds
    if (seconds >= HEAD_SECONDS) return { doc: { ...doc, form: doc.form.slice(0, i + 1) }, seconds }
  }
  return null
}

/** Renders the head (when shorter than the piece) and then the whole, handing each over. */
export function renderParts(doc: MusicDoc, emit: (part: RenderPart) => void): void {
  const renderer = new MusicRenderer()
  const head = headOf(doc)
  if (head) {
    const { left, right, sampleRate } = renderer.update(head.doc)
    emit({ part: 'head', left, right, sampleRate, valid: head.seconds })
  }
  const { left, right, sampleRate } = renderer.update(doc)
  emit({ part: 'full', left, right, sampleRate, valid: left.length / sampleRate })
}
