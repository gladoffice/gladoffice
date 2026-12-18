// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect } from 'vitest'
import { applyMusicOps, parseMusicFile, serializeText, type MusicDoc } from '../src'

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
