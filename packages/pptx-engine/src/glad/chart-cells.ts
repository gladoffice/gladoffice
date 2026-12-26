// SPDX-License-Identifier: Apache-2.0
// Writes cells into the workbook a chart brought along; everything else in it stays. What it
// cannot write without breaking the workbook it leaves alone (undefined).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { colLetter } from '../chart-workbook'
import { unescapeXml } from '../notes'
import { escapeXmlAttr, escapeXmlText } from '../xml-utils'
import { PPTX_ZIP_LIMITS, relsPathFor, resolveTarget } from '../zip'
import { plainAttributes } from './quotes'

export { relsPathFor }

/** A place on a sheet, 1-based */
export interface Place {
  sheet: string
  c: number
  r: number
}
export interface CellWrite extends Place {
  /** null empties the cell */
  value: string | number | null
  /** a cell the chart did not have: only an empty one is taken */
  added?: boolean
}
/** The chart's data on its sheet before and after, for the table around them */
export interface Area {
  c1: number
  r1: number
  c2: number
  r2: number
}

export const cellName = (c: number, r: number): string => `${colLetter(c - 2)}${r}`
export const colNumber = (letters: string): number =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
const areaName = (a: Area) => `${cellName(a.c1, a.r1)}:${cellName(a.c2, a.r2)}`
const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? undefined

const ROW = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g
const CELL = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
const SHARED = /<c\b[^>]*\bt="s"[^>]*>\s*<v>(\d+)<\/v>/g

class Cannot extends Error {}
const need = <T>(value: T | null | undefined | false): T => {
  if (value === undefined || value === null || value === false) throw new Cannot()
  return value
}

export function writeCells(
  bytes: Uint8Array,
  writes: CellWrite[],
  areas: Map<string, { was: Area; now: Area }>,
): Uint8Array | undefined {
  try {
    let size = 0
    const parts = unzipSync(bytes, {
      filter: (file) => need((size += file.originalSize) <= PPTX_ZIP_LIMITS.maxPartBytes),
    })
    const read = (path: string) =>
      parts[path] ? plainAttributes(strFromU8(parts[path])) : undefined
    const write = (path: string, xml: string) => (parts[path] = strToU8(xml))
    const relsOf = (path: string) =>
      [...(read(relsPathFor(path)) ?? '').matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => ({
        tag,
        id: attr(tag, 'Id'),
        type: attr(tag, 'Type')?.split('/').pop(),
        path: resolveTarget(path, unescapeXml(attr(tag, 'Target') ?? '')),
      }))

    const main = 'xl/workbook.xml'
    const workbook = need(read(main))
    const links = relsOf(main)
    const freed = new Set<number>()
    for (const [sheet, { was, now }] of areas) {
      const tag = [...workbook.matchAll(/<sheet\b[^>]*>/g)].find(
        ([t]) => unescapeXml(attr(t, 'name') ?? '') === sheet,
      )?.[0]
      const path = need(links.find((l) => l.id === attr(need(tag), 'r:id'))?.path)
      const own = writes.filter((w) => w.sheet === sheet)
      write(path, writeSheet(need(read(path)), own, freed))
      for (const link of relsOf(path))
        if (link.type === 'table')
          write(link.path, writeTable(need(read(link.path)), own, was, now))
    }

    // the results of the old figures are not left behind: Excel works them out on opening
    const sheets = links.filter((l) => l.type === 'worksheet' && parts[l.path]).map((l) => l.path)
    let formulas = false
    for (const path of sheets) {
      const xml = read(path)!
      const next = xml.replace(/(<f\b[^>]*(?:\/>|>[^<]*<\/f>))\s*<v>[^<]*<\/v>/g, '$1')
      if (next !== xml) write(path, next)
      formulas ||= next !== xml
      for (const [, i] of next.matchAll(SHARED)) freed.delete(Number(i))
    }
    if (formulas) {
      const calc = /<calcPr\b[^>]*>/.exec(workbook)?.[0]
      const set = '<calcPr fullCalcOnLoad="1"'
      write(
        main,
        calc
          ? workbook.replace(calc, () =>
              calc.replace(/\sfullCalcOnLoad="[^"]*"/, '').replace('<calcPr', () => set),
            )
          : workbook.replace(
              /^[\s\S]*<\/(?:sheets|externalReferences|definedNames)>/,
              (head) => `${head}${set}/>`,
            ),
      )
    }
    // Excel repairs a workbook whose calculation chain names a cell without a formula
    const chain = links.find((l) => l.type === 'calcChain')
    if (chain) {
      delete parts[chain.path]
      write(relsPathFor(main), read(relsPathFor(main))!.replace(chain.tag, ''))
      const types = '[Content_Types].xml'
      write(
        types,
        need(read(types)).replace(/<Override\b[^>]*>/g, (tag) =>
          attr(tag, 'PartName') === `/${chain.path}` ? '' : tag,
        ),
      )
    }
    // a text no cell shows any more, an old name, goes too
    const texts = links.find((l) => l.type === 'sharedStrings')
    if (freed.size && texts) {
      let i = 0
      const xml = need(read(texts.path))
      write(
        texts.path,
        xml.replace(/<si\b[^>]*?(?:\/>|>[\s\S]*?<\/si>)/g, (si) =>
          freed.has(i++) ? '<si><t/></si>' : si,
        ),
      )
    }
    return zipSync(parts, { mtime: new Date(1980, 0, 1) })
  } catch {
    return undefined
  }
}

/** `freed` gets the shared texts of the cells written over. */
export function writeSheet(xml: string, writes: CellWrite[], freed: Set<number>): string {
  const body = need(/<sheetData\s*(?:\/>|>([\s\S]*?)<\/sheetData>)/.exec(xml))
  const rows = new Map<number, { attrs: string; cells: Map<number, string> }>()
  for (const [, attrs, inner] of (body[1] ?? '').matchAll(ROW)) {
    const cells = new Map<number, string>()
    for (const [cell, cellAttrs] of (inner ?? '').matchAll(CELL)) {
      const at = need(/^([A-Z]+)\d+$/.exec(attr(cellAttrs!, 'r') ?? ''))
      cells.set(colNumber(at[1]!), cell)
    }
    rows.set(Number(need(attr(attrs!, 'r'))), { attrs: attrs!, cells })
  }
  for (const { c, r, value, added } of writes) {
    let row = rows.get(r)
    const old = row?.cells.get(c) ?? ''
    const open = /^<c\b[^>]*>/.exec(old)?.[0] ?? ''
    // other cells hang on the formula of a shared or array one
    need(!/<f\b[^>]*\s(?:t|ref)="/.test(old))
    need(!added || !/<(?:v|f|is)\b/.test(old))
    if (value === null && !old) continue
    if (!row) rows.set(r, (row = { attrs: ` r="${r}"`, cells: new Map() }))
    for (const [, i] of old.matchAll(SHARED)) freed.add(Number(i))
    const style = attr(open, 's')
    const head = `<c r="${cellName(c, r)}"${style ? ` s="${style}"` : ''}`
    row.cells.set(
      c,
      value === null
        ? `${head}/>`
        : typeof value === 'number'
          ? `${head}><v>${value}</v></c>`
          : `${head} t="inlineStr"><is><t xml:space="preserve">${escapeXmlText(value)}</t></is></c>`,
    )
  }
  const inOrder = <T>(map: Map<number, T>) => [...map].sort(([a], [b]) => a - b)
  const data = inOrder(rows)
    .map(([, { attrs, cells }]) => {
      const text = inOrder(cells).map(([, cell]) => cell)
      return `<row${attrs.replace(/\sspans="[^"]*"/, '')}>${text.join('')}</row>`
    })
    .join('')
  return xml
    .replace(body[0], () => `<sheetData>${data}</sheetData>`)
    .replace(/<dimension\b[^>]*\/>/, '')
}

/** Excel repairs a table whose column names are not the texts of its first row. */
function writeTable(xml: string, writes: CellWrite[], was: Area, now: Area): string {
  const table = need(/<table\b[^>]*>/.exec(xml))[0]
  const ref = need(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(attr(table, 'ref') ?? ''))
  const at: Area = {
    c1: colNumber(ref[1]!),
    r1: Number(ref[2]),
    c2: colNumber(ref[3]!),
    r2: Number(ref[4]),
  }
  const next = areaName(at) === areaName(was) ? now : at
  const names = new Map(writes.filter((w) => w.r === at.r1).map((w) => [w.c, w.value]))
  const renamed = [...names.keys()].some((c) => c >= at.c1 && c <= at.c2)
  if (areaName(next) === areaName(at) && !renamed) return xml
  need(next.c1 === at.c1 && next.r1 === at.r1)
  need(!/\s(?:headerRowCount="0"|totalsRowCount="[1-9])/.test(table))
  const columns = [...xml.matchAll(/<tableColumn\b[^>]*?(?:\/>|>[\s\S]*?<\/tableColumn>)/g)].map(
    ([c]) => c,
  )
  need(columns.length === at.c2 - at.c1 + 1)
  let id = Math.max(...columns.map((c) => Number(attr(c, 'id'))))
  const seen = new Set<string>()
  const list = Array.from({ length: next.c2 - next.c1 + 1 }, (_, i) => {
    const c = next.c1 + i
    const column = columns[i] ?? `<tableColumn id="${++id}" name=""/>`
    const name = names.has(c)
      ? escapeXmlAttr(String(names.get(c) ?? ''))
      : need(attr(column, 'name'))
    need(name !== '' && !/[\r\n]/.test(name) && !seen.has(name.toLowerCase()))
    seen.add(name.toLowerCase())
    return column.replace(/\sname="[^"]*"/, () => ` name="${name}"`)
  })
  return xml
    .replace(/<tableColumns\b[\s\S]*<\/tableColumns>/, () => {
      return `<tableColumns count="${list.length}">${list.join('')}</tableColumns>`
    })
    .replace(/(<(?:table|autoFilter)\b[^>]*\sref=")([^"]*)"/g, (all, head: string, of: string) =>
      of === areaName(at) ? `${head}${areaName(next)}"` : all,
    )
}
