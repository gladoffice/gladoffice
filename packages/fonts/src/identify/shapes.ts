// SPDX-License-Identifier: Apache-2.0
// The shape descriptors: for each Latin letter, digit and common sign of each face, its advance, box and how
// full the box is. What a font makes of a known word (how wide, how dense, where its ink lies)
// follows from them without the font (docs/spec/fonts.md, Identify a font).
import type { Box, Mask } from './raster'

export const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
export const LETTERS = `${ALNUM}.,!?&%-:'()`
/** advance, left, width, bottom, top (in em / 125) and the share of the box inked (in 60ths) */
export const FIELDS = 6
export const EM = 125
export const FULL = 60
const SIZE = LETTERS.length * FIELDS

export interface Face {
  family: string
  weight: number
  italic: boolean
}
export interface FaceShapes extends Face {
  /** `FIELDS` numbers a letter of `LETTERS` */
  values: Int16Array
}

const sameFamily = (faces: readonly Face[], i: number) => faces[i - 1]?.family === faces[i]!.family

/**
 * The file's bytes, before gzip: the header's length, the header (the faces) as JSON, the mean
 * face, then field by field each face less the one before it in its family, or less the mean:
 * the differences are small and pack to two thirds.
 */
export function encodeShapes(faces: readonly FaceShapes[]): Uint8Array {
  const mean = Int16Array.from({ length: SIZE }, (_, i) =>
    Math.round(faces.reduce((sum, f) => sum + f.values[i]!, 0) / faces.length),
  )
  const head = new TextEncoder().encode(
    JSON.stringify(faces.map((f) => [f.family, f.weight, f.italic ? 1 : 0])),
  )
  const out = new Uint8Array(4 + head.length + SIZE * (faces.length + 1))
  new DataView(out.buffer).setUint32(0, head.length)
  out.set(head, 4)
  let at = 4 + head.length
  for (const v of mean) out[at++] = v
  for (let field = 0; field < FIELDS; field++)
    faces.forEach((f, n) => {
      const less = sameFamily(faces, n) ? faces[n - 1]!.values : mean
      for (let i = field; i < SIZE; i += FIELDS) out[at++] = f.values[i]! - less[i]!
    })
  return out
}

export function decodeShapes(bytes: Uint8Array): FaceShapes[] {
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0)
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as [
    string,
    number,
    number,
  ][]
  const faces = head.map(([family, weight, italic]): FaceShapes => ({
    family,
    weight,
    italic: !!italic,
    values: new Int16Array(SIZE),
  }))
  let at = 4 + length
  const mean = Int16Array.from(bytes.subarray(at, at + SIZE), wrap)
  at += SIZE
  for (let field = 0; field < FIELDS; field++)
    faces.forEach((f, n) => {
      const less = sameFamily(faces, n) ? faces[n - 1]!.values : mean
      for (let i = field; i < SIZE; i += FIELDS) {
        const v = bytes[at++]! + less[i]!
        // the left and the bottom lie within half a byte of 0; the top less than one above the
        // bottom, itself read before it; the others are not below 0
        const low = field === 4 ? f.values[i - 1]! : 0
        f.values[i] = field === 1 || field === 3 ? wrap(v) : low + ((v - low) & 255)
      }
    })
  return faces
}

/** a byte as a signed number */
function wrap(v: number): number {
  return (v << 24) >> 24
}

/** where a word's ink lies: ln of its width over its height, its density, and its profiles */
export interface WordShape {
  ratio: number
  density: number
  across: Float32Array
  down: Float32Array
}

const BINS = 24

function spread(to: Float32Array, from: number, until: number, ink: number): void {
  const [lo, hi] = [from * BINS, until * BINS]
  for (let i = Math.max(0, Math.floor(lo)); i < Math.min(BINS, hi); i++)
    to[i]! += ink * Math.max(0, Math.min(hi, i + 1) - Math.max(lo, i))
}

/** the shape of `parts` (box and share inked) in `[x0, y0, x1, y1]`, y down */
function shapeOf(parts: Iterable<readonly [Box, number]>, [x0, y0, x1, y1]: Box): WordShape {
  const [w, h] = [x1 - x0, y1 - y0]
  const across = new Float32Array(BINS)
  const down = new Float32Array(BINS)
  let ink = 0
  for (const [[l, t, r, b], share] of parts) {
    ink += share * (r - l) * (b - t)
    spread(across, (l - x0) / w, (r - x0) / w, (share * (b - t)) / h)
    spread(down, (t - y0) / h, (b - y0) / h, (share * (r - l)) / w)
  }
  return { ratio: Math.log(w / h), density: ink / (w * h), across, down }
}

/** the shape of a seen word: its ink in the ink's box */
export function seenShape(m: Mask, box: Box): WordShape {
  const parts: [Box, number][] = []
  m.data.forEach((v, i) => {
    const [x, y] = [i % m.width, Math.floor(i / m.width)]
    if (v >= 0.05 && x + 1 > box[0] && x < box[2] && y + 1 > box[1] && y < box[3])
      parts.push([[x, y, x + 1, y + 1], v])
  })
  return shapeOf(parts, box)
}

/** `text` in the letters the descriptors hold (accents taken off), or null when some are not there */
export function describable(text: string): string | null {
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[‘’]/g, "'")
  return plain && [...plain].every((c) => LETTERS.includes(c)) ? plain : null
}

/** the shape `text` (as `describable` gives it) has in a face, or null when the face lacks a letter */
export function drawnShape({ values }: Pick<FaceShapes, 'values'>, text: string): WordShape | null {
  const parts: [Box, number][] = []
  const all: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  let x = 0
  for (const c of text) {
    const i = LETTERS.indexOf(c) * FIELDS
    const [advance, left, width, bottom, top, full] = values.subarray(i, i + FIELDS)
    if (!width) return null
    const box: Box = [x + left!, -top!, x + left! + width, -bottom!]
    parts.push([box, full! / FULL])
    all[0] = Math.min(all[0], box[0])
    all[1] = Math.min(all[1], box[1])
    all[2] = Math.max(all[2], box[2])
    all[3] = Math.max(all[3], box[3])
    x += advance!
  }
  return all[3] > all[1] ? shapeOf(parts, all) : null
}

const apart = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, v, i) => sum + Math.abs(v - b[i]!), 0) / BINS

/** how far two shapes are apart; the weights are from tools/font-shapes (`measure`) */
export const distance = (a: WordShape, b: WordShape): number =>
  2 * Math.abs(a.ratio - b.ratio) +
  0.5 * Math.abs(a.density - b.density) +
  2 * apart(a.across, b.across) +
  2 * apart(a.down, b.down)

/**
 * The faces and, for a family with a regular and a bold, those between and beside them: a
 * letter's measures change evenly with the weight. `weights` tells which a family has.
 */
export function withWeights(
  faces: readonly FaceShapes[],
  weights: (family: string) => readonly number[],
): FaceShapes[] {
  return faces.flatMap((f, i) => {
    const bold = faces[i + 1]
    if (f.weight !== 400 || f.italic || bold?.family !== f.family || bold.weight !== 700) return [f]
    const between = weights(f.family).filter((w) => w >= 300 && w < 700 && w !== 400)
    return [
      f,
      ...between.map((weight) => ({
        ...f,
        weight,
        values: f.values.map((v, k) => v + ((bold.values[k]! - v) * (weight - 400)) / 300),
      })),
    ]
  })
}
