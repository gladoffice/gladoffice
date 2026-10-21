// SPDX-License-Identifier: Apache-2.0
// Seeded randomness for motion (docs/spec/motion.md, 1.7): a document plays the same on
// every machine and in every export. Effects never read Math.random or the clock.
import type { ArtboardDocument } from '../types'

/** 32-bit FNV-1a of a string */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** mulberry32: a generator of numbers in [0, 1) from a 32-bit seed */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The document's motion seed: its own (`motion.seed`), else the template it was made
 * from, else its id (a random id kept in the file).
 */
export const documentSeed = (doc: Pick<ArtboardDocument, 'id' | 'template' | 'motion'>) =>
  doc.motion?.seed ?? doc.template ?? doc.id

/** an element's seed: fnv1a(documentSeed + ':' + elementId + ':' + index) */
export const seedOf = (docSeed: string, elementId: string, index = 0) =>
  fnv1a(`${docSeed}:${elementId}:${index}`)

/** 1-D value noise in [0, 1]: smooth, seeded, a pure function of `x` */
export function valueNoise(seed: number, x: number): number {
  const at = (i: number) => mulberry32(fnv1a(`${seed}:${i}`))()
  const i = Math.floor(x)
  const f = x - i
  const k = f * f * (3 - 2 * f)
  return at(i) * (1 - k) + at(i + 1) * k
}
