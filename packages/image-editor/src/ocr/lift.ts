// SPDX-License-Identifier: Apache-2.0
// The text of a picture taken out of it: each line as text in the font it is set in, and the
// picture without it (docs/spec/svg-editor.md, Trace image › Keep text as text). The reading, the
// fonts and the repair are Recognize text's; loaded on use, in the app and on the command line.
import type { OcrRead } from '../agent/ocr'
import { fillSelection, type Fill, type Progress } from '../patch'
import type { Pixels } from '../pixels'
import { applied, compose } from '../text/affine'
import { layOnWhite } from './area'
import { lineFonts, linesInk, loadFinder, seeThrough, toPicture, type LoadFinder } from './fonts'
import { FONT_LINES, linesOf, readSurely, type OcrLine } from './lines'

/**
 * a font less like the line (`FontMatch.score`) leaves its letters drawn: our own fonts score at
 * least this, also in a JPEG at quality 60, and of others only close look-alikes do
 */
const ALIKE = 0.93

/** a line as text; lengths in picture pixels */
export interface LiftedText {
  text: string
  family: string
  weight: number
  size: number
  /** `#rrggbb` */
  color: string
  /** the first letter's origin on the baseline */
  x: number
  y: number
  /** degrees clockwise */
  rotation: number
  /** the text drawn from its origin at a size of 1: closed polygons of x, y, …, y down */
  outline: number[][]
}

export interface LiftWith {
  read: OcrRead
  /** the text's main language as a Tesseract code */
  language: string
  load?: LoadFinder
  fill?: Fill
  signal?: AbortSignal
  /** hears the share of the lines compared, 0–1 */
  progress?: Progress
}

/**
 * The lines of `picture` read surely and set in a font close to one of ours, and the picture
 * with their ink gone: filled from around it, or transparent where the ground is. Null when there
 * is no such line. An italic is left: the SVG editor's text has none.
 */
export async function liftText(
  picture: Pixels,
  { read, language, load = loadFinder, fill, signal, progress }: LiftWith,
): Promise<{ ground: Pixels; texts: LiftedText[] } | null> {
  const copy = () => ({ ...picture, data: new Uint8ClampedArray(picture.data) })
  const pixels = layOnWhite(copy())
  const pass = await read(pixels, language)
  const { width, height } = picture
  const lines = linesOf(pass.words, pass.rotation, width, height, [0, 0])
  const sure = lines.filter((l) => readSurely(l, pass.rotation % 2 ? width : height))
  // the largest when there are too many: small print is the better left drawn
  const tried = [...sure].sort((a, b) => b.thickness - a.thickness).slice(0, FONT_LINES)
  if (!tried.length) return null

  const reading = { pixels, offset: [0, 0] as const, pass, language }
  const { placeText, inkMask } = await load()
  const upTo = toPicture(reading)
  const lifted = new Map<OcrLine, LiftedText>()
  for (const [i, line] of tried.entries()) {
    signal?.throwIfAborted()
    const found = await lineFonts(reading, lines.indexOf(line), load, signal, (share) =>
      progress?.((i + share) / tried.length),
    )
    const face = found?.matches[0]
    if (!face || face.score < ALIKE || face.italic) continue
    const placed = await placeText(found, line.text, face)
    if (!placed?.fits) continue
    const map = placed.turn ? compose(upTo, placed.turn) : upTo
    const [x, y] = applied(map, placed.x, placed.baseline)
    lifted.set(line, {
      text: line.text,
      family: face.family,
      weight: face.weight,
      size: placed.size,
      color: found.color,
      x,
      y,
      rotation: (Math.atan2(map[1], map[0]) * 180) / Math.PI,
      outline: placed.outline.map((p) => p.map((v, k) => (k % 2 ? -v : v))),
    })
  }
  if (!lifted.size) return null

  const ground = copy()
  const clear = linesInk(
    pixels,
    [...lifted.keys()].filter((l) => seeThrough(picture, l.box)),
    inkMask,
  )
  clear.mask.forEach((v, i) => v && ground.data.fill(0, i * 4, i * 4 + 4))
  const { mask, margin } = linesInk(
    pixels,
    [...lifted.keys()].filter((l) => !seeThrough(picture, l.box)),
    inkMask,
  )
  await fillSelection(ground, mask, fill, margin, undefined, signal, false)
  return { ground, texts: lines.flatMap((l) => lifted.get(l) ?? []) }
}
