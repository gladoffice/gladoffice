// SPDX-License-Identifier: Apache-2.0
// The workbook as the codec holds it between the xlsx and the files: sheets of row blocks and
// cell lines, style records by name, defined names, and the package parts it does not model.
import type { Rel } from '@gladoffice/gladformat'
import type { Metadata } from '@gladoffice/gladformat/metadata'

type CellKind = 'n' | 's' | 'b' | 'e' | 'f' | 'x'
export interface Cell {
  /** 1-based column */
  col: number
  /** the style name, absent for the default style */
  style?: string
  /** other attributes of `<c>` (`cm`, `vm`, `ph`) and `x`: child elements kept verbatim */
  attrs: Record<string, string>
  kind?: CellKind
  /** a number's text, a string, `1`/`0`, an error, a formula (stored text), verbatim XML */
  val?: string
  /** attributes of `<f>` kept (`t=array`, `ref`, `aca`, …); `gs-abs`: the formula is A1 text */
  fattrs: Record<string, string>
}
export interface Row {
  /** the row number (the position) */
  num: number
  id: string
  /** attributes of `<row>` but `r` and `spans`; `s` is `~<style>` */
  attrs: Record<string, string>
  cells: Cell[]
  /** 1-based line in the .gst (when read from one) */
  line?: number
}
export type RowItem = { gap: number } | Row
export const isRow = (it: RowItem): it is Row => 'id' in it

export type Section =
  | { t: 'x'; xml: string }
  | { t: 'cols'; cols: Record<string, string>[] }
  | { t: 'rows'; items: RowItem[] }
  | { t: 'merges'; refs: string[] }

export interface Sheet {
  id: string
  name: string
  state?: string
  order: number
  /** the part name in the xlsx */
  part?: string
  /** a sheet that is not a worksheet: its relationship type and content type */
  relType?: string
  contentType?: string
  /** the root start tag, `<worksheet xmlns=…>` */
  rootTag: string
  rels: Rel[]
  sections: Section[]
  /** a sheet the codec does not model: the whole part */
  raw?: string
  /** cached results: address -> [type, value] */
  cache: Map<string, [string, string]>
}

export interface DefinedName {
  name: string
  /** the sheet id of a sheet-scoped name; undefined: the workbook */
  scope?: string
  attrs: Record<string, string>
  ref: string
}

export interface Workbook {
  name?: string
  /** the common metadata (docs/format/gladsheet.md, Info) */
  info?: Metadata
  /** where the main part lives in the xlsx */
  workbookPart: string
  defaultStyle?: string
  activeSheet?: string
  extensions?: Record<string, unknown>
  sheets: Sheet[]
  names: DefinedName[]
  /** style name -> record (lines `key: value`) */
  styles: Map<string, string>
  /** package parts kept as XML, by part name (the workbook and styles shells among them) */
  parts: Map<string, string>
  /** binary package parts: part name -> media entry */
  binary: Map<string, string>
  media: Map<string, Uint8Array>
}

/** the folder of a sheet part, by its relationship type */
export const SHEET_DIRS: Readonly<Record<string, string>> = {
  worksheet: 'worksheets',
  chartsheet: 'chartsheets',
  dialogsheet: 'dialogsheets',
  xlMacrosheet: 'macrosheets',
}

/** `xl/worksheets/sheet3.xml` beside `xl/workbook.xml`: a name the export allocates itself */
export function standardSheetPart(wbPart: string, part: string): boolean {
  const dir = wbPart.includes('/') ? wbPart.slice(0, wbPart.lastIndexOf('/') + 1) : ''
  return (
    part.startsWith(dir) &&
    new RegExp(`^(${Object.values(SHEET_DIRS).join('|')})/sheet[1-9]\\d*\\.xml$`).test(
      part.slice(dir.length),
    )
  )
}

export const rowsOf = (sh: Sheet): RowItem[] => {
  for (const s of sh.sections) if (s.t === 'rows') return s.items
  return []
}

/**
 * A raw sheet with each format a cell, row or column names (`s=`, a column's `style=`) replaced
 * by `f`: the reader writes `~<style>` for the index, as a cell line does, since export
 * renumbers the formats (docs/format/gladsheet.md, The sheet file).
 */
export const mapRawStyles = (raw: string, f: (v: string) => string): string =>
  raw.replace(/<(?:[\w.-]+:)?(c|row|col)(?=[\s/>])[^>]*>/g, (tag, name: string) =>
    tag.replace(
      name === 'col' ? /(\sstyle=")([^"]*)"/ : /(\ss=")([^"]*)"/,
      (_, pre: string, v: string) => pre + f(v) + '"',
    ),
  )

/** The style names the sheets use (cells, row and column formats, a raw sheet's too). */
export function stylesUsed(sheets: Pick<Sheet, 'sections' | 'raw'>[]): Set<string> {
  const used = new Set<string>()
  for (const sh of sheets) {
    if (sh.raw)
      mapRawStyles(sh.raw, (v) => {
        if (v.startsWith('~')) used.add(v.slice(1))
        return v
      })
    for (const sec of sh.sections) {
      if (sec.t === 'rows')
        for (const it of sec.items) {
          if (!isRow(it)) continue
          if (it.attrs.s?.startsWith('~')) used.add(it.attrs.s.slice(1))
          for (const c of it.cells) if (c.style) used.add(c.style)
        }
      else if (sec.t === 'cols')
        for (const c of sec.cols) if (c.style?.startsWith('~')) used.add(c.style.slice(1))
    }
  }
  return used
}
