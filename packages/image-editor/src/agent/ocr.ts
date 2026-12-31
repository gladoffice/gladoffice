// SPDX-License-Identifier: Apache-2.0
// Recognize text as an op (docs/spec/image-editor.md, AI and Recognize text): the dialog's own
// area, reading and lines; the text comes back in the summary; addLayers adds a text layer
// a line as the dialog's Add as text layers does, identifyFonts and replace do what its Identify
// font and Replace with editable text do, for every line.
import { OCR_LANGUAGE_CODES } from '@gladoffice/i18n/ocr-languages'
import type { OcrPass } from '@gladoffice/ocr'
import type { PictureDoc } from '../doc'
import { ocrArea } from '../ocr/area'
import type { FoundFonts, Replacement } from '../ocr/fonts'
import { lineSpec, linesOf, TEXT_LAYERS_MB, textLayersSize, textOf } from '../ocr/lines'
import type { Pixels } from '../pixels'
import { en as lateEn } from '../late/locales/en'
import type { ApplyEnv } from './apply'
import type { OpDef } from './catalog'

export const RECOGNIZE_TEXT_OP = 'recognizeText'

export const RECOGNIZE_TEXT_OP_DEF: OpDef = {
  op: 'recognizeText',
  group: 'picture',
  name: 'text',
  note: "Recognize text (OCR, 识别文字): reads the text of the picture as it is shown, in the selection's box when there is a selection, and returns it in the result (a line each, a blank line between blocks; then each line with its box [left, top, right, bottom] in pixels); addLayers also adds each line as a text layer at its place; identifyFonts names the GladOffice fonts nearest to each line's (some seconds a line); replace makes the text real: the ground under it repaired, and over it each line as a text layer in its font, size, place, turn and colour, but for lines read unsurely; for clean graphics (posters, screenshots, exports), not photographs. Takes a few seconds",
  fields: {
    language: {
      type: 'enum',
      values: OCR_LANGUAGE_CODES,
      description:
        "the text's main language as a Tesseract code (English is read too); default the one last chosen in Recognize text, else the interface language's",
    },
    addLayers: {
      type: 'boolean',
      description: 'add a text layer a line (default false: only read)',
    },
    identifyFonts: {
      type: 'boolean',
      description:
        'give each line up to five likely fonts, the best first, and its colour (at most 30 lines: select fewer)',
    },
    replace: {
      type: 'boolean',
      description:
        'replace the text in the picture with editable text layers in the fonts found (identifyFonts is implied; not with addLayers)',
    },
  },
  needs: 'ocr',
  examples: ['{"op":"recognizeText","language":"deu"}'],
}

/** each line's fonts take some seconds: more lines are asked for in parts */
const FONT_LINES = 30
/**
 * `replace` leaves a line read less surely than this (0–100): of 116 lines read right in Latin,
 * Chinese and Japanese none is under it, of a photograph's misread ones most are
 */
const SURE = 74
/** and one that takes more than this share of the picture's height: a shape read as letters */
const TALLEST = 0.8

/** reads `pixels` in `language` (and English), or in the default language without one */
export type OcrRead = (pixels: Pixels, language?: string) => Promise<OcrPass>

/** runs recognizeText on `doc` (`env.ocr` is there: the batch checked its need); its summary line */
export async function recognizeText(
  doc: PictureDoc,
  raw: Record<string, unknown>,
  env: Pick<ApplyEnv, 'ocr' | 'text' | 'colors' | 'fonts' | 'fill' | 'late' | 'ocrLanguage'>,
  fail: (message: string) => Error,
): Promise<string> {
  const area = ocrArea(doc)
  const pass = await env.ocr!(area.pixels, raw.language as string | undefined)
  const lines = linesOf(pass.words, pass.rotation, area.pixels.width, area.pixels.height, [
    area.box[0],
    area.box[1],
  ])
  const where = area.selection ? 'the selection' : 'the picture'
  if (!lines.length) {
    if (raw.replace) throw fail(`no text found in ${where}: nothing was replaced`)
    return `no text found in ${where}`
  }
  const finding = !!(raw.identifyFonts || raw.replace)
  if (raw.replace && raw.addLayers) throw fail('use replace or addLayers, not both')
  if (finding && lines.length > FONT_LINES)
    throw fail(
      `${lines.length} lines were read, and fonts are found for at most ${FONT_LINES} at once: select fewer lines`,
    )
  const layers = raw.replace ? lines.length + 1 : raw.addLayers ? lines.length : 0
  if (layers) roomFor(layers, doc, env, fail)
  const language = (raw.language as string | undefined) ?? env.ocrLanguage
  const reading = {
    pixels: area.pixels,
    offset: [area.box[0], area.box[1]] as const,
    pass,
    language,
  }
  const { lineFonts, loadFinder, replaceLines } = finding
    ? await import('../ocr/fonts')
    : ({} as typeof import('../ocr/fonts'))
  const load = env.fonts ?? loadFinder
  const fonts: (FoundFonts | null)[] = []
  if (finding) for (let n = 0; n < lines.length; n++) fonts.push(await lineFonts(reading, n, load))
  // each line with its box, for an agent that places or checks text
  const boxes = lines.map(({ text, box, block }, n) => ({
    text,
    box,
    block,
    ...(finding && {
      fonts: (fonts[n]?.matches ?? []).map(
        (m) => `${m.family} ${m.weight}${m.italic ? ' italic' : ''}`,
      ),
      ...(fonts[n] && { color: fonts[n].color }),
    }),
  }))
  const read = `${lines.length} line(s) read in ${where}: ${JSON.stringify(textOf(lines))}; lines: ${JSON.stringify(boxes)}`
  if (raw.replace) {
    const height = pass.rotation % 2 ? doc.width : doc.height
    const left = lines.filter((l) => l.confidence < SURE || l.thickness > TALLEST * height)
    const unsure = left.length
      ? `left ${left.length} of ${lines.length} line(s) that were read unsurely: ${JSON.stringify(left.map((l) => l.text))}`
      : ''
    if (left.length === lines.length) throw fail(`nothing was replaced: ${unsure}`)
    const known = lines.flatMap((line, n): Replacement[] => {
      const found = left.includes(line) ? null : fonts[n]
      return found?.matches[0] ? [{ line, found, face: found.matches[0] }] : []
    })
    const replaced = await replaceLines(doc, reading, known, {
      load,
      text: env.text!,
      groundName: env.late?.('ocrGround') ?? lateEn.ocrGround,
      fill: env.fill,
    })
    if (!replaced)
      throw fail(
        'nothing was replaced: no font was found for the text, or it lies on a transparent ground',
      )
    return `${read}; replaced ${replaced} of ${lines.length} line(s) with text layers, the top layers now${unsure && `; ${unsure}`}`
  }
  if (!raw.addLayers) return read
  const color = env.colors?.foreground ?? '#000000'
  // each new layer goes above the active one and becomes it
  const first = doc.active + 1
  for (const line of lines)
    await env.text!(doc, lineSpec(line, { font: 'sans-serif', bold: false, color }))
  return `${read}; added as text layers #${first}–#${doc.active}`
}

/** refuses `count` new layers that cannot be drawn here or would take too much memory */
function roomFor(
  count: number,
  doc: PictureDoc,
  env: Pick<ApplyEnv, 'text'>,
  fail: (message: string) => Error,
): void {
  if (!env.text) throw fail("text layers need the browser's text drawing (the GladOffice app)")
  const { mb, tooMany } = textLayersSize(count, doc.width, doc.height)
  if (tooMany)
    throw fail(
      `${count} text layers of ${doc.width} × ${doc.height} px would take ${mb} MB, at most ${TEXT_LAYERS_MB} MB: select fewer lines, or only read`,
    )
}
