// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Plain-text view of a header/footer part, shared by the on-canvas editing
 * surface and the AI set_header_footer tool: paragraphs edit as lines, the
 * invisible PAGE / NUMPAGES field sentinels as visible {PAGE} / {NUMPAGES}
 * tokens, DATE / TIME fields as {DATE} / {TIME}. Layout-table rows (cells) and images stay out of the text flow and
 * keep their original content.
 */
import {
  PAGE_MARK,
  TOTAL_PAGES_MARK,
  withRunSides,
  type HeaderFooter,
  type HfImage,
  type HfParagraph,
  type Run,
} from '@gladoffice/docx-engine'
import type { Node as PmNode } from '@tiptap/pm/model'
import { writtenDate } from '@gladoffice/platform/region'
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import { eastAsianText } from './script-fonts'

export const PAGE_TOKEN = '{PAGE}'
export const TOTAL_TOKEN = '{NUMPAGES}'

/** effective paragraphs: rich paras when present, else the legacy single line */
export function hfParasOf(value: HeaderFooter, images?: HfImage[] | null): HfParagraph[] {
  if (value.paras?.length) return value.paras
  const runs: Run[] = value.text ? [{ text: value.text }] : []
  if (value.pageNumber && !value.text.includes('#') && !value.text.includes(PAGE_MARK)) {
    runs.push({ text: runs.length > 0 ? ` ${PAGE_MARK}` : PAGE_MARK })
  }
  // Word reserves exactly the picture height for a picture-only part: no text line
  if (runs.length === 0 && images?.some((im) => !im.floating)) return []
  return [{ align: 'center', runs }]
}

/** Insert › Date & Time fields, as tokens; the result is the date when written (Word refreshes it) */
const DATE_FIELDS = new Map([
  ['{DATE}', 'DATE'],
  ['{TIME}', 'TIME'],
])
const keywordOf = (run: Run) => run.instrField?.trim().split(/\s/)[0]?.toUpperCase()
const tokenOf = (run: Run) =>
  [...DATE_FIELDS].find(([, keyword]) => keyword === keywordOf(run))?.[0]

/** the language of a document's dates: its East Asian one, which Western files name too, only
 *  where most of its letters are East Asian */
export function dateLang(
  { lang, eastAsiaLang: east = '' }: { lang?: string; eastAsiaLang?: string } = {},
  doc: PmNode,
): string | undefined {
  const letters = /^(zh|ja|ko)\b/i.test(east) ? doc.textContent.replace(/\P{L}/gu, '') : ''
  return letters.replace(eastAsianText, '').length * 2 < letters.length ? east : lang
}

/** a DATE or TIME field's result now, as the document's language writes it */
export const dateFieldResult = (keyword: string, lang?: string, now = new Date()): string =>
  writtenDate(now, keyword === 'TIME' ? { timeStyle: 'short' } : {}, lang)

const MAX_PICTURE_HEIGHT_PX = 64 // 48 pt: a header logo, not a page-sized picture

/** a new header or footer picture's size: at most 48 pt high, its aspect kept */
export function hfPictureSize(widthPx: number, heightPx: number) {
  const scale = Math.min(1, MAX_PICTURE_HEIGHT_PX / Math.max(1, heightPx))
  return {
    widthPx: Math.max(1, Math.round(widthPx * scale)),
    heightPx: Math.max(1, Math.round(heightPx * scale)),
  }
}

const isPicture = (r: Run) => !!r.image && !r.image.rule

/** a line of pictures only: one added here, or a picture-only paragraph of the file (parse.ts) */
export const hfPictureLine = (p: HfParagraph): boolean =>
  p.runs.some(isPicture) && p.runs.every((r) => isPicture(r) || !r.text)

/** a layout-table row, a picture line, a paragraph with floating pictures (`anchors`) or a
 *  locked one without text: kept as it is, outside the text lines */
export const hfKeptPara = (p: HfParagraph): boolean =>
  !!p.cells ||
  !!p.anchors?.length ||
  hfPictureLine(p) ||
  (!!p.locked && p.runs.every((r) => !r.text))

/** a text line as liveText (ai/doc-utils.ts) reads the body: without what is struck */
const lineText = (p: HfParagraph): string =>
  p.runs.map((r) => (r.del ? '' : (tokenOf(r) ?? r.text))).join('')

/** editable text of the part: one line per text paragraph, field sentinels as tokens */
export function hfEditText(value: HeaderFooter): string {
  return hfParasOf(value)
    .filter((p) => !hfKeptPara(p))
    .map(lineText)
    .join('\n')
    .replaceAll(PAGE_MARK, PAGE_TOKEN)
    .replaceAll(TOTAL_PAGES_MARK, TOTAL_TOKEN)
}

/** set_header_footer's formatting: every text line's alignment, every written run's font */
export interface HfTextStyle {
  align?: 'left' | 'center' | 'right'
  font?: {
    bold?: boolean
    italic?: boolean
    underline?: boolean
    fontSize?: number
    fontFamily?: string
    color?: string
  }
}

function runStyle(font: HfTextStyle['font']): Partial<Run> {
  if (!font) return {}
  const { bold, italic, underline, fontSize, fontFamily, color } = font
  return {
    ...(bold !== undefined ? { bold } : {}),
    ...(italic !== undefined ? { italic } : {}),
    ...(underline !== undefined ? { underline } : {}),
    ...(fontSize ? { sizeHalfPoints: Math.round(fontSize * 2) } : {}),
    ...(fontFamily ? { font: fontFamily, fontAscii: fontFamily } : {}),
    ...(color ? { color: color.replace('#', '').toUpperCase() } : {}),
  }
}

/** a line's runs: the date and time tokens become fields (one the part had keeps its code and
 *  result, so a `\@ "yyyy-MM-dd"` format survives), the symbols it had stay, the rest is text */
function lineRuns(
  line: string,
  style: Partial<Run>,
  had: Map<string, Run>,
  lang: string | undefined,
): Run[] {
  return line
    .split(/(\{DATE\}|\{TIME\})/)
    .filter((part) => part !== '')
    .flatMap((part) => {
      const keyword = DATE_FIELDS.get(part)
      if (!keyword) {
        const runs: Run[] = []
        for (const char of part) {
          const symbol = had.get(char)
          const last = runs.at(-1)
          if (symbol) runs.push(symbol)
          else if (last && !last.sym) last.text += char
          else runs.push({ ...style, text: char })
        }
        return runs
      }
      const old = had.get(keyword)
      return old
        ? {
            ...style,
            text: old.text || dateFieldResult(keyword, lang),
            instrField: old.instrField,
          }
        : { ...style, text: dateFieldResult(keyword, lang), instrField: keyword }
    })
}

/**
 * Map edited lines back onto the part: each line keeps its original
 * paragraph's format and first-run styling (extra lines reuse the last
 * template), cells rows are spliced back at their original positions.
 */
export function applyHfText(
  value: HeaderFooter | null,
  text: string,
  format: HfTextStyle = {},
  lang?: string,
): HeaderFooter {
  const base = value ?? { text: '' }
  const paras = hfParasOf(base)
  const lines = text
    .replace(/\n+$/, '')
    .replaceAll(PAGE_TOKEN, PAGE_MARK)
    .replaceAll(TOTAL_TOKEN, TOTAL_PAGES_MARK)
    .split('\n')
  const textParas = paras.filter((p) => !hfKeptPara(p))
  const templates: HfParagraph[] =
    textParas.length > 0 ? textParas : [{ align: 'center', runs: [] }]
  const had = new Map<string, Run>()
  for (const run of textParas.flatMap((p) => p.runs))
    if (tokenOf(run)) had.set(keywordOf(run)!, run)
    else if (run.sym) had.set(run.text, run)
  const edited: HfParagraph[] = lines.map((line, i) => {
    const template = templates[Math.min(i, templates.length - 1)]
    // a line left as it was keeps every run's own formatting
    if (i < textParas.length && !format.align && !format.font && line === lineText(textParas[i]!))
      return template
    const {
      instrField: _,
      image: _image,
      sym: _sym,
      ruby: _ruby,
      // new words are no part of another author's change
      ins: _ins,
      del: _del,
      rPrChange: _rPrChange,
      ...first
    } = template.runs.find((r) => !r.image) ?? { text: '' }
    const style = { ...first, ...runStyle(format.font) }
    // the line's own pictures stay: those it starts with before the text, the others after it
    const own = i < templates.length ? template.runs : []
    const textAt = own.findIndex((r) => r.text)
    const before = own.filter((r, at) => r.image && at < textAt)
    const after = own.filter((r, at) => r.image && at >= textAt)
    const written = line === '' ? [] : lineRuns(line, style, had, lang)
    const words = written.filter((r) => r.instrField === undefined).map((r) => r.text)
    const dir = firstStrongDir(words.join(''))
    const bidi = dir ? dir === 'rtl' : !!template.bidi
    return {
      ...template,
      locked: undefined,
      ...(format.align ? { align: format.align } : {}),
      ...(bidi === !!template.bidi ? {} : { bidi }),
      runs: [...before, ...withRunSides(written, bidi), ...after],
    }
  })
  const nextParas: HfParagraph[] = []
  let ei = 0
  for (const p of paras) {
    if (hfKeptPara(p)) nextParas.push(p)
    else if (ei < edited.length) nextParas.push(edited[ei++])
  }
  nextParas.push(...edited.slice(ei))
  const nextText = edited.map((p) => p.runs.map((r) => r.text).join('')).join('')
  // the save adds a page number line when the flag is set and no line has one
  const pageNumber = nextParas.some((p) => p.runs.some((r) => r.text.includes(PAGE_MARK)))
  return { ...base, text: nextText, paras: nextParas, pageNumber }
}
