// SPDX-License-Identifier: Apache-2.0
// Recognize text as an op (docs/spec/image-editor.md, AI and Recognize text): the dialog's own
// area, reading and lines; the text comes back in the summary, and addLayers adds a text layer
// a line as the dialog's Add as text layers does.
import { OCR_LANGUAGE_CODES } from '@gladoffice/i18n/ocr-languages'
import type { OcrPass } from '@gladoffice/ocr'
import type { PictureDoc } from '../doc'
import { ocrArea } from '../ocr/area'
import { lineSpec, linesOf, textOf } from '../ocr/lines'
import type { Pixels } from '../pixels'
import type { ApplyEnv } from './apply'
import type { OpDef } from './catalog'

export const RECOGNIZE_TEXT_OP = 'recognizeText'
const TEXT_LAYERS_MB = 512

export const RECOGNIZE_TEXT_OP_DEF: OpDef = {
  op: 'recognizeText',
  group: 'picture',
  name: 'text',
  note: "Recognize text (OCR, 识别文字): reads the text of the picture as it is shown, in the selection's box when there is a selection, and returns it in the result (a line each, a blank line between blocks); addLayers also adds each line as a text layer at its place. Takes a few seconds",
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
  },
  needs: 'ocr',
  examples: ['{"op":"recognizeText","language":"deu"}'],
}

/** reads `pixels` in `language` (and English), or in the default language without one */
export type OcrRead = (pixels: Pixels, language?: string) => Promise<OcrPass>

/** runs recognizeText on `doc` (`env.ocr` is there: the batch checked its need); its summary line */
export async function recognizeText(
  doc: PictureDoc,
  raw: Record<string, unknown>,
  env: Pick<ApplyEnv, 'ocr' | 'text' | 'colors'>,
  fail: (message: string) => Error,
): Promise<string> {
  const area = ocrArea(doc)
  const pass = await env.ocr!(area.pixels, raw.language as string | undefined)
  const lines = linesOf(pass.words, pass.rotation, area.pixels.width, area.pixels.height, [
    area.box[0],
    area.box[1],
  ])
  const where = area.selection ? 'the selection' : 'the picture'
  if (!lines.length) return `no text found in ${where}`
  const read = `${lines.length} line(s) read in ${where}: ${JSON.stringify(textOf(lines))}`
  if (!raw.addLayers) return read
  if (!env.text) throw fail("addLayers needs the browser's text drawing (the GladOffice app)")
  // every layer holds the whole picture's pixels: a page of lines at print resolution would
  // take gigabytes and crash the tab with its unsaved edits
  const mb = Math.ceil((lines.length * doc.width * doc.height * 4) / 2 ** 20)
  if (mb > TEXT_LAYERS_MB)
    throw fail(
      `${lines.length} text layers of ${doc.width} × ${doc.height} px would take ${mb} MB, at most ${TEXT_LAYERS_MB} MB: select fewer lines, or read without addLayers`,
    )
  const color = env.colors?.foreground ?? '#000000'
  // each new layer goes above the active one and becomes it
  const first = doc.active + 1
  for (const line of lines)
    await env.text(doc, lineSpec(line, { font: 'sans-serif', bold: false, color }))
  return `${read}; added as text layers #${first}–#${doc.active}`
}
