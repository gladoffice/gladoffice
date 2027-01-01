// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect } from 'vitest'
import {
  applyMusicOps,
  parseMusicFile,
  serializeText,
  type MusicDoc,
  type MusicRenderer,
} from '../src'

const samplePath = fileURLToPath(
  new URL('../../../fixtures/music/morning-light.gladmusic', import.meta.url),
)
export const sampleBytes = () => new Uint8Array(readFileSync(samplePath))
export const sample = (): MusicDoc => parseMusicFile(sampleBytes())

/**
 * Applies a batch and checks what undo, redo and saving rely on: the input is untouched
 * (undo restores it), the same batch gives the same score (redo), and the result
 * round-trips through the file. Returns the result.
 */
export function undoable(doc: MusicDoc, ops: unknown[]): MusicDoc {
  const before = serializeText(doc)
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  expect(serializeText(doc)).toBe(before)
  const again = applyMusicOps(doc, ops)
  expect('doc' in again && serializeText(again.doc)).toBe(serializeText(result.doc))
  const text = serializeText(result.doc)
  expect(serializeText(parseMusicFile(text))).toBe(text)
  return result.doc
}

/** `before` rendered whole, then only what `after` changes put into it, as the editor does. */
export function patched(renderer: MusicRenderer, before: MusicDoc, after: MusicDoc) {
  const { left, right } = renderer.update(before)
  const plan = renderer.plan(after)
  const spans = renderer.changes(renderer.plan(before), plan)
  if (!spans) throw new Error('the whole piece changed')
  let rendered = 0
  for (const [from, to] of spans) {
    const pass = renderer.progressive(plan, from, to)
    const part = pass.next(Infinity)!
    left.set(part.left, part.from)
    right.set(part.right, part.from)
    rendered += pass.rendered
  }
  return { left, right, rendered, spans }
}

/** A score without its tracks' parts: a MusicXML export keeps a grand staff, not its part's name. */
export function withoutParts(doc: MusicDoc): MusicDoc {
  const copy = structuredClone(doc)
  for (const track of copy.tracks) delete track.part
  return copy
}

/** The failure of a batch that must be rejected. */
export function rejected(doc: MusicDoc, ops: unknown[]) {
  const result = applyMusicOps(doc, ops)
  if (!('failure' in result)) throw new Error('the batch was accepted')
  return result.failure
}
