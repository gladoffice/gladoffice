// SPDX-License-Identifier: Apache-2.0
// The font of recognized text, and text a picture shows made real text over the repaired ground
// (docs/spec/image-editor.md, Recognize text: Identify font). Loaded on use, by the dialog
// and by the recognizeText op.
import type { Face, FoundFonts } from '@gladoffice/fonts/identify'
import type { OcrPass, OcrRotation } from '@gladoffice/ocr'
import type { PictureDoc } from '../doc'
import { fillSelection, type Fill, type Progress } from '../patch'
import { blank, type Pixels } from '../pixels'
import { turnPixels } from '../size/turn'
import { compose, translate, type Affine } from '../text/affine'
import type { TextSpec } from '../text/commit'
import { aboveBaseline } from '../text/layout'
import { unturn, wordsByLine, type OcrLine } from './lines'
import { TURNS } from './read'

type Finder = Pick<
  typeof import('@gladoffice/fonts/identify'),
  'identifyFont' | 'placeText' | 'inkMask'
>
/** the finder of `@gladoffice/fonts`, loaded on use; the command line gives its own font files first */
export type LoadFinder = () => Promise<Finder>
export const loadFinder: LoadFinder = () => import('@gladoffice/fonts/identify')

/** a reading and what was read */
export interface Reading {
  /** the area read, unturned */
  pixels: Pixels
  /** its corner in the picture */
  offset: readonly [number, number]
  pass: OcrPass
  language?: string | undefined
}

/** the area as the recognizer read it, turned upright, kept while its lines are asked for */
const uprights = new WeakMap<Reading, Pixels>()
function upright(reading: Reading): Pixels {
  const { rotation } = reading.pass
  let pixels = uprights.get(reading)
  if (!pixels) {
    pixels = rotation ? turnPixels(reading.pixels, TURNS[rotation]) : reading.pixels
    uprights.set(reading, pixels)
  }
  return pixels
}

/** the fonts line `n` of a reading (`linesOf`'s order) is most likely set in, or null */
export async function lineFonts(
  reading: Reading,
  n: number,
  load: LoadFinder,
  signal?: AbortSignal,
  progress?: Progress,
): Promise<FoundFonts | null> {
  const words = wordsByLine(reading.pass.words)[n]!
  const { identifyFont } = await load()
  return identifyFont(
    upright(reading),
    words.map((w) => ({
      text: w.text,
      box: [w.x0, w.y0, w.x1, w.y1] as const,
      confidence: w.confidence,
    })),
    { language: reading.language, signal, ...(progress ? { progress } : {}) },
  )
}

/** the map from the upright reading to the picture */
export function toPicture({ pixels, offset, pass }: Reading): Affine {
  const at = (x: number, y: number) =>
    unturn(x, y, pass.rotation as OcrRotation, pixels.width, pixels.height)
  const [ex, ey] = at(0, 0)
  const [ax, ay] = at(1, 0)
  const [cx, cy] = at(0, 1)
  return compose(translate(...offset), [ax - ex, ay - ey, cx - ex, cy - ey, ex, ey])
}

export interface Replacement {
  line: OcrLine
  found: FoundFonts
  /** the family and style chosen among `found.matches` */
  face: Face
}

export interface ReplaceWith {
  load: LoadFinder
  /** draws a text into a new layer above the active one */
  text(doc: PictureDoc, spec: TextSpec, transform?: Affine): Promise<void>
  /** the repaired ground's layer name */
  groundName: string
  fill?: Fill | undefined
  signal?: AbortSignal | undefined
  progress?: Progress
}

/** the lines' ink in a picture, and how far round it `fillSelection` looks to repair it */
export function linesInk(flat: Pixels, lines: readonly OcrLine[], inkMask: Finder['inkMask']) {
  const mask = new Uint8Array(flat.width * flat.height)
  for (const line of lines) inkMask(flat, line.box, line.thickness, mask)
  return { mask, margin: Math.max(48, ...lines.map((l) => 2 * l.thickness)) }
}

/** whether the picture is mostly transparent somewhere in `box` */
export function seeThrough(
  { data, width, height }: Pixels,
  [x0, y0, x1, y1]: OcrLine['box'],
): boolean {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, y1); y++)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, x1); x++)
      if (data[(y * width + x) * 4 + 3]! < 128) return true
  return false
}

/**
 * The lines' ink filled from around it on one layer above all others (it is made from the whole
 * visible picture), and over it a text layer a line, of the measured size, place, turn and
 * colour; how many lines were replaced. A line that cannot be placed, or lies on a transparent
 * ground, which no layer above can repair, keeps its ink. The caller groups the steps.
 */
export async function replaceLines(
  doc: PictureDoc,
  reading: Reading,
  lines: readonly Replacement[],
  use: ReplaceWith,
): Promise<number> {
  const { placeText, inkMask } = await use.load()
  const flat = doc.flatten()
  const upTo = toPicture(reading)
  const texts: { line: OcrLine; spec: TextSpec; map: Affine | undefined }[] = []
  for (const { line, found, face } of lines) {
    use.signal?.throwIfAborted()
    if (seeThrough(flat, line.box)) continue
    // the Text tool draws regular and bold: the place is measured in the one it will draw
    const bold = face.weight >= 600
    const placed = await placeText(found, line.text, { ...face, weight: bold ? 700 : 400 })
    if (!placed) continue
    const size = Math.max(1, Math.round(placed.size * 10) / 10)
    const map = placed.turn ? compose(upTo, placed.turn) : upTo
    const straight = map[0] === 1 && map[3] === 1
    const y = placed.baseline - aboveBaseline(size, placed.ascent, placed.descent)
    const spec: TextSpec = {
      x: placed.x + (straight ? map[4] : 0),
      y: y + (straight ? map[5] : 0),
      value: line.text,
      font: face.family,
      size,
      bold,
      ...(face.italic ? { italic: true } : {}),
      color: found.color,
      box: { extra: {}, css: '' },
    }
    texts.push({ line, spec, map: straight ? undefined : map })
  }
  if (!texts.length) return 0

  const { mask, margin } = linesInk(
    flat,
    texts.map((t) => t.line),
    inkMask,
  )
  await fillSelection(flat, mask, use.fill, margin, use.progress, use.signal)
  const ground = blank(doc.width, doc.height)
  mask.forEach((v, i) => {
    if (v) ground.data.set(flat.data.subarray(i * 4, i * 4 + 4), i * 4)
  })
  doc.addLayer(ground, use.groundName, 'contentAwareFill', doc.layers.length)
  for (const { spec, map } of texts) {
    await use.text(doc, spec, map)
    use.signal?.throwIfAborted()
  }
  return texts.length
}

export type { FoundFonts }
