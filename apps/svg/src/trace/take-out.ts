// SPDX-License-Identifier: Apache-2.0
// Keep text as text's work on pixels (docs/spec/svg-editor.md, Trace image): lines taken out of a
// picture, each only when its text, drawn over the repaired ground, looks as the line did.
import { inkMask } from '@gladoffice/fonts/identify/ink'
import { blur } from '@gladoffice/fonts/identify/match'
import { boundsOf, fill } from '@gladoffice/fonts/identify/raster'
import { layOnWhite, seeThrough, type Box } from '@gladoffice/image-editor/ocr-area'
import { inpaint } from '@gladoffice/image-editor/patchmatch'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import type { TracedText } from '@gladoffice/trace-wasm'
import { parseHexColor } from '@gladoffice/ui/color'

/** a line to take out */
export interface Candidate {
  box: Box
  thickness: number
  /** the texts that could stand for it: the same in several fonts and weights */
  texts: TracedText[]
}

export interface TakenOut {
  /** the picture without the lines that `texts` stand for */
  ground: Pixels
  texts: TracedText[]
  /** how far each candidate's nearest text is from its letters, 0 for the same drawing */
  unlike: number[]
}

/** a text further than this from its letters leaves them: measured, see the spec */
const UNLIKE = 0.25

const copy = (p: Pixels): Pixels => ({ ...p, data: new Uint8ClampedArray(p.data) })

/** `progress` hears the share of the repair done, which takes most of the time */
export function takeOut(
  picture: Pixels,
  lines: readonly Candidate[],
  progress?: (share: number) => void,
): TakenOut {
  const white = layOnWhite(copy(picture))
  const inkOf = (of: readonly Candidate[]) => {
    const mask = new Uint8Array(picture.width * picture.height)
    for (const line of of) inkMask(white, line.box, line.thickness, mask)
    return mask
  }
  const bare = copy(picture)
  inpaint(bare, inkOf(lines.filter((line) => !seeThrough(picture, line.box))), 1, progress)
  inkOf(lines.filter((line) => seeThrough(picture, line.box))).forEach((v, i) => {
    if (v) bare.data.fill(0, i * 4, i * 4 + 4)
  })

  const nearest = lines.map((line) =>
    line.texts
      .map((text) => ({ text, far: unlike(picture, bare, line, text) }))
      .reduce((a, b) => (b.far < a.far ? b : a)),
  )
  const ground = copy(picture)
  inkOf(lines.filter((_, i) => nearest[i]!.far <= UNLIKE)).forEach((v, i) => {
    if (v) ground.data.set(bare.data.subarray(i * 4, i * 4 + 4), i * 4)
  })
  return {
    ground,
    texts: nearest.flatMap(({ text, far }) => (far <= UNLIKE ? text : [])),
    unlike: nearest.map(({ far }) => far),
  }
}

/**
 * How far `text` drawn over `bare` is from `picture` where they differ most: in a stretch of about
 * a letter, the difference as a share of the ink there. One letter, number or colour that is not
 * the picture's shows, however long the line.
 */
function unlike(picture: Pixels, bare: Pixels, { box, thickness }: Candidate, text: TracedText) {
  const a = (text.rotation * Math.PI) / 180
  const [cos, sin] = [Math.cos(a) * text.size, Math.sin(a) * text.size]
  // y up, as `fill` takes it
  const drawn = text.outline.map((p) =>
    p.map((v, i) =>
      i % 2 ? -(text.y + sin * p[i - 1]! + cos * v) : text.x + cos * v - sin * p[i + 1]!,
    ),
  )
  const [bx0, by0, bx1, by1] = boundsOf(drawn)
  const x0 = Math.max(0, Math.floor(Math.min(box[0], bx0)) - 1)
  const y0 = Math.max(0, Math.floor(Math.min(box[1], -by1)) - 1)
  const w = Math.min(picture.width, Math.ceil(Math.max(box[2], bx1)) + 1) - x0
  const h = Math.min(picture.height, Math.ceil(Math.max(box[3], -by0)) + 1) - y0
  const cover = fill(drawn, [bx0 - x0, -by1 - y0, bx1 - x0, -by0 - y0], w, h).data

  const { r, g, b } = parseHexColor(text.color)!
  const along = (i: number) => (w >= h ? i % w : Math.floor(i / w))
  const off = new Float32Array(Math.max(w, h))
  const ink = new Float32Array(off.length)
  for (const [c, full] of [r, g, b, 255].entries()) {
    // a transparent pixel has no colour to compare
    const at = ({ data }: Pixels, i: number) => {
      const p = ((y0 + Math.floor(i / w)) * picture.width + x0 + (i % w)) * 4
      return (data[p + c]! * (c === 3 ? 255 : data[p + 3]!)) / 255
    }
    const moved = cover.map((m, i) => {
      const [was, ground] = [at(picture, i), at(bare, i)]
      const now = ground + (full - ground) * m
      ink[along(i)]! += Math.max(Math.abs(was - ground), Math.abs(now - ground))
      return now - was
    })
    blur({ data: moved, width: w, height: h }).data.forEach((v, i) => {
      off[along(i)]! += Math.abs(v)
    })
  }
  const reach = Math.min(off.length, Math.max(3, Math.round(thickness / 2)))
  const sum = (of: Float32Array, from = 0, to = of.length) =>
    of.subarray(from, to).reduce((s, v) => s + v, 0)
  // where there is hardly any ink, a speck is not a letter
  const least = Math.max(1, (sum(ink) / off.length) * reach * 0.5)
  let worst = 0
  for (let i = 0; i + reach <= off.length; i++)
    worst = Math.max(worst, sum(off, i, i + reach) / Math.max(least, sum(ink, i, i + reach)))
  return worst
}
