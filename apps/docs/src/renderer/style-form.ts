// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share style dialog values and patches without React.
import type { Editor } from '@tiptap/core'
import type { StyleInfo, StyleParaProps, StyleRunProps, StyleUpsert } from '@gladoffice/docx-engine'
import type { RibbonFormatState } from './components/ribbon-format-state'
import { activeParaAttrs } from './style-actions'
import { defaultParagraphStyleId, type StyleMap } from './style-gallery'

export type Align = NonNullable<StyleParaProps['align']>
export const ALIGNS: Align[] = ['left', 'center', 'right', 'justify']
export const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3]

/** The formatting the dialog edits; `undefined` = the style does not set it */
export interface StyleFormValues {
  name: string
  type: 'paragraph' | 'character'
  basedOn: string | null
  font: string
  sizePt: number | null
  bold: boolean
  italic: boolean
  /** hex without '#'; empty = automatic */
  color: string
  align: Align | null
  spaceBeforePt: number | null
  spaceAfterPt: number | null
  lineSpacing: number | null
}

type Field = keyof StyleFormValues

const toPt = (twips: number | undefined): number | null =>
  twips === undefined ? null : Math.round((twips / 20) * 10) / 10

/** initial form state from a style's resolved display (modify) */
export function formValuesOf(info: StyleInfo): StyleFormValues {
  const d = info.display ?? {}
  return {
    name: info.name,
    type: info.type === 'character' ? 'character' : 'paragraph',
    basedOn: info.basedOn ?? null,
    font: d.fontAscii ?? d.font ?? '',
    sizePt: d.sizeHalfPoints !== undefined ? d.sizeHalfPoints / 2 : null,
    bold: !!d.bold,
    italic: !!d.italic,
    color: d.color && d.color !== 'auto' ? d.color.toUpperCase() : '',
    align: d.align && d.align !== 'distribute' ? d.align : null,
    spaceBeforePt: toPt(d.spaceBeforeTwips),
    spaceAfterPt: toPt(d.spaceAfterTwips),
    lineSpacing: d.lineSpacing ?? null,
  }
}

/** Word writes the id as the name without spaces; ids must stay ASCII and unique */
export function styleIdFor(name: string, taken: (id: string) => boolean): string {
  const base = name.replace(/[^A-Za-z0-9_-]/g, '') || 'Style'
  let id = base
  for (let n = 1; taken(id); n++) id = `${base}${n}`
  return id
}

/** the w:style patch for the fields the user changed (or every field for a new style) */
export function upsertFromForm(
  styleId: string,
  values: StyleFormValues,
  touched: ReadonlySet<Field> | 'all',
  creating: boolean,
): StyleUpsert {
  const has = (f: Field) => touched === 'all' || touched.has(f)
  const up: StyleUpsert = { styleId }
  if (creating) up.type = values.type
  if (has('name')) up.name = values.name.trim()
  if (has('basedOn')) up.basedOn = values.basedOn
  const rPr: StyleRunProps = {}
  if (has('font')) rPr.font = values.font.trim() || null
  if (has('sizePt')) rPr.sizeHalfPoints = values.sizePt ? Math.round(values.sizePt * 2) : null
  if (has('bold')) rPr.bold = values.bold
  if (has('italic')) rPr.italic = values.italic
  if (has('color')) rPr.color = values.color || null
  if (Object.keys(rPr).length) up.rPr = rPr
  if (values.type === 'paragraph') {
    const pPr: StyleParaProps = {}
    if (has('align')) pPr.align = values.align
    if (has('spaceBeforePt'))
      pPr.spaceBeforeTwips =
        values.spaceBeforePt === null ? null : Math.round(values.spaceBeforePt * 20)
    if (has('spaceAfterPt'))
      pPr.spaceAfterTwips =
        values.spaceAfterPt === null ? null : Math.round(values.spaceAfterPt * 20)
    if (has('lineSpacing')) pPr.lineSpacing = values.lineSpacing
    if (Object.keys(pPr).length) up.pPr = pPr
  }
  return up
}

export const FORMAT_FIELDS = new Set<keyof StyleFormValues>([
  'font',
  'sizePt',
  'bold',
  'italic',
  'color',
  'align',
  'spaceBeforePt',
  'spaceAfterPt',
  'lineSpacing',
])

/** what the selection looks like (direct formatting over its styles), as dialog values */
export function selectionFormValues(
  editor: Editor,
  fs: RibbonFormatState,
  styles: StyleMap,
  type: StyleFormValues['type'],
): StyleFormValues {
  const para = activeParaAttrs(fs.sub ?? editor)
  const paraStyle = styles.get(
    typeof para.styleId === 'string' ? para.styleId : (defaultParagraphStyleId(styles) ?? ''),
  )
  const charStyle = fs.charStyleId ? styles.get(fs.charStyleId) : undefined
  const pd = paraStyle?.display ?? {}
  const cd = charStyle?.display ?? {}
  const twips = (v: unknown, fallback: number | undefined): number | null => {
    const n = typeof v === 'number' ? v : fallback
    return n === undefined ? null : Math.round((n / 20) * 10) / 10
  }
  const color = fs.textColor ?? cd.color ?? pd.color
  const direct = para.align
  const align =
    (direct === 'left' || direct === 'center' || direct === 'right' || direct === 'justify'
      ? direct
      : pd.align) ?? null
  return {
    name: '',
    type,
    basedOn: type === 'paragraph' ? (paraStyle?.styleId ?? null) : null,
    font: fs.fontLatin ?? '',
    sizePt: fs.fontSizePt,
    bold: fs.bold || !!(cd.bold ?? pd.bold),
    italic: fs.italic || !!(cd.italic ?? pd.italic),
    color: color && color !== 'auto' ? color.toUpperCase() : '',
    align: align === 'distribute' ? 'justify' : align,
    spaceBeforePt: twips(para.spaceBefore, pd.spaceBeforeTwips),
    spaceAfterPt: twips(para.spaceAfter, pd.spaceAfterTwips),
    lineSpacing: typeof para.lineSpacing === 'number' ? para.lineSpacing : (pd.lineSpacing ?? null),
  }
}
