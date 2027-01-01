// SPDX-License-Identifier: Apache-2.0
// The text of a picture taken out of it: each line as text in the font it is set in, and the
// picture without it (docs/spec/svg-editor.md, Trace image › Keep text as text). The reading and
// the fonts are Recognize text's; loaded on use, in the app and on the command line.
import { fontInfo } from '@gladoffice/fonts'
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import type { OcrRead } from '@gladoffice/image-editor/agent/ocr'
import { layOnWhite } from '@gladoffice/image-editor/ocr-area'
import {
  lineFonts,
  loadFinder,
  toPicture,
  type LoadFinder,
} from '@gladoffice/image-editor/ocr-fonts'
import { FONT_LINES, linesOf, SURE } from '@gladoffice/image-editor/ocr-lines'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import { applied, compose } from '@gladoffice/image-editor/text/affine'
import type { TracedText } from '@gladoffice/trace-wasm'
import type { Candidate, takeOut, TakenOut } from './take-out'

export interface LiftWith {
  read: OcrRead
  /** the text's main language as a Tesseract code */
  language: string
  load?: LoadFinder
  /** `takeOut` itself where there is no Worker (the command line) */
  take?: typeof takeOut
  signal?: AbortSignal
  /** hears the share of the lines compared, then of the ground repaired, 0–1 */
  progress?: (share: number) => void
}

/**
 * The lines of `picture` that text in one of our fonts can stand for, looking as they did, and
 * the picture without them. Null when there is no such line.
 */
export async function liftText(
  picture: Pixels,
  options: LiftWith,
): Promise<Pick<TakenOut, 'ground' | 'texts'> | null> {
  const { read, language, load = loadFinder, take, signal, progress } = options
  const pixels = layOnWhite({ ...picture, data: new Uint8ClampedArray(picture.data) })
  const pass = await read(pixels, language)
  const lines = linesOf(pass.words, pass.rotation, picture.width, picture.height, [0, 0])
  // the largest when there are too many: small print is the better left drawn
  const tried = lines
    .filter((line) => line.confidence >= SURE)
    .sort((a, b) => b.thickness - a.thickness)
    .slice(0, FONT_LINES)

  const reading = { pixels, offset: [0, 0] as const, pass, language }
  const upTo = toPicture(reading)
  const candidates: Candidate[] = []
  for (const [i, line] of tried.entries()) {
    signal?.throwIfAborted()
    const found = await lineFonts(reading, lines.indexOf(line), load, signal, (share) =>
      progress?.((i + share) / tried.length),
    )
    // the SVG editor's text has no italic; the second too, as letters drawn by Windows can put
    // another font just before their own
    const faces = found?.matches.filter((m) => !m.italic).slice(0, 2) ?? []
    const texts: TracedText[] = []
    for (const face of faces)
      // the comparison tells fonts apart better than their weights
      for (const weight of fontInfo(face.family)?.w ?? [face.weight]) {
        if (Math.abs(weight - face.weight) > 300) continue
        const placed = await (await load()).placeText(found!, line.text, { ...face, weight })
        if (!placed) continue
        const map = placed.turn ? compose(upTo, placed.turn) : upTo
        const [x, y] = applied(map, placed.x, placed.baseline)
        texts.push({
          text: line.text,
          family: face.family,
          weight,
          size: placed.size,
          color: found!.color,
          x,
          y,
          rotation: (Math.atan2(map[1], map[0]) * 180) / Math.PI,
          outline: placed.outline.map((p) => p.map((v, k) => (k % 2 ? -v : v))),
        })
      }
    if (texts.length) candidates.push({ box: line.box, thickness: line.thickness, texts })
  }
  if (!candidates.length) return null
  const taken = take
    ? take(picture, candidates)
    : await runWorkerTask<TakenOut>(
        new Worker(new URL('./take-out.worker.ts', import.meta.url), { type: 'module' }),
        { picture, lines: candidates },
        options,
      )
  return taken.texts.length ? taken : null
}
