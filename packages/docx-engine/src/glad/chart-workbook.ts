// SPDX-License-Identifier: Apache-2.0
// A chart's workbook with changed data. The names the chart had before leave it
// (docs/spec/docs-source-roundtrip.md, What was deleted is gone). The chart's formulas, not the order of the sheets, say where to write.
import { colNumber, renameColumns, type Renamed } from '@gladoffice/ooxml-repair/formula-shift'
import { setAttribute, tagAttributes } from '@gladoffice/ooxml-repair/opc'
import { emptyStrings, STRING_CELL } from '@gladoffice/ooxml-repair/shared-strings'
import { cellName, writeSheet } from '@gladoffice/pptx-engine/chart-cells'
import { placeAt, rangeOf, seriesXml } from '@gladoffice/pptx-engine/chart-ranges'
import {
  materializeSharedFormulaGroups,
  type SharedFormulaCell,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { editFormulaLocations } from '@gladoffice/xlsx-gateway/glad/formula-locations'
import { withTableName } from '@gladoffice/xlsx-gateway/glad/table-references'
import type JSZip from 'jszip'
import { parseChartPartXml } from '../chart'
import { parseRels, resolveRelationshipTargetPath } from '../parse-package'
import { relationshipPartPath } from '../resource-cleanup'
import { loadDocxZip } from '../zip-load'
import type { ChartEdit } from './chart-copy'

export async function tableNames(
  zip: JSZip,
  path: string,
  cells: { r: number; c: number; value: string | number; old?: string }[],
) {
  const renames: Renamed[] = []
  for (const { type, target } of (await parseRels(zip, relationshipPartPath(path))).values()) {
    if (!type.endsWith('/table')) continue
    const part = resolveRelationshipTargetPath(path, target)!
    const table = await zip.file(part)!.async('string')
    const head = tagAttributes(/<table\b[^>]*>/.exec(table)![0])
    if (head.get('headerRowCount') === '0') continue
    const [, letters, row, end] = /^([A-Z]+)(\d+):[A-Z]+(\d+)/.exec(head.get('ref')!)!
    const start = colNumber(letters!)
    const names = new Map<string, string>()
    const taken = new Set<string>()
    let c = start
    // the columns of the table Word lays over the data repeat the first row, each name once
    const next = table
      .replace(/<tableColumn\b[^>]*>/g, (tag) => {
        const cell = cells.find((w) => w.c === c && w.r === Number(row))
        const old = tagAttributes(tag).get('name')!
        const base = (cell ? String(cell.value) : old) || `Column${c - start + 1}`
        let name = base
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = base + n
        if (cell) cell.value = name
        else if (name !== old) cells.push({ r: Number(row), c, value: name })
        taken.add(name.toLowerCase())
        c++
        if (old === name) return tag
        names.set(old.toLowerCase(), name.replace(/[[\]#'@]/g, "'$&"))
        return setAttribute(tag, 'name', name)
      })
      .replace(/<filterColumn\b[^>]*>[\s\S]*?<\/filterColumn>/g, (col) => {
        const at = start + Number(tagAttributes(col).get('colId'))
        return col.replace(/<filter\b[^>]*>/g, (tag) => {
          const value = tagAttributes(tag).get('val')
          const cell = cells.find(
            (w) => w.c === at && w.r > Number(row) && w.r <= Number(end) && w.old === value,
          )
          return cell ? setAttribute(tag, 'val', String(cell.value)) : tag
        })
      })
    if (names.size) renames.push({ table: head.get('displayName')!, names })
    if (next !== table) zip.file(part, next)
  }
  return renames
}

export async function dropOldNames(zip: JSZip, renames: Renamed[]) {
  const strings = zip.file(/^xl\/sharedStrings\.xml$/i)[0]
  const sheets = []
  for (const f of zip.file(/^xl\/(?:\w*sheets|tables)\/[^/]+$/)) {
    const xml = await f.async('string')
    const table =
      f.name.startsWith('xl/tables/') &&
      tagAttributes(/<table\b[^>]*>/.exec(xml)![0]).get('displayName')!
    if (!table) sheets.push(xml)
    if (!renames.length) continue
    const next = editFormulaLocations(xml, (text, kind) => {
      if (kind === 'location') return text
      const old = table ? withTableName(text, table) : text
      const name = renames.reduce(renameColumns, old)
      return old === name ? text : name
    })
    if (next !== xml) zip.file(f.name, next)
  }
  // a comment or CDATA between a cell's tags hides what it names
  if (!strings || sheets.some((xml) => xml.includes('<!'))) return
  const cells = sheets.flatMap((xml) => Array.from(xml.matchAll(STRING_CELL), ([, i]) => i))
  const used = new Set(cells)
  const kept = emptyStrings(await strings.async('string'), (i) => !used.has(i))
  const count = /(<(?:\w+:)?sst\b[^>]*?\scount=")\d+/
  zip.file(
    strings.name,
    kept.replace(count, (_all, head: string) => `${head}${cells.length}`),
  )
}

// Inverse of serialDateText, including Excel's extra day in 1900.
function dateLabel(label: string | null) {
  const date = label && /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(label)
  if (!date) return label
  const [, m, d, y] = date.map(Number)
  const day = new Date(Date.UTC(y!, m! - 1, d!))
  if (y! < 1900 || day.getUTCMonth() !== m! - 1 || day.getUTCDate() !== d) return label
  const serial = day.getTime() / 86400000 + 25569
  return serial < 61 ? serial - 1 : serial
}

/** `keepFormulas`: a cell with a formula is not written over. */
export async function editWorkbook(
  held: string,
  xml: string,
  { partPath, patch }: ChartEdit,
  keepFormulas = false,
) {
  const before = parseChartPartXml(xml, partPath)!
  const put = (ref: string | undefined, values: (string | number | null)[], old: unknown[]) => {
    const at = rangeOf(ref)
    if (!at) return []
    return values.flatMap((value, i) =>
      value === null || i >= at.n ? [] : [{ ...placeAt(at, i), value, old: String(old[i]) }],
    )
  }
  const series = seriesXml(xml)
  let labels: (string | number | null)[] | undefined = patch.categories
  if (patch.categories && /<c:formatCode>[^<]*[yd]/i.test(series[0]!.categories!)) {
    labels = patch.categories.map(dateLabel)
    patch = { ...patch, categories: labels.map((v) => (v === null ? null : String(v))) }
  }
  const writes = series.flatMap(({ name, categories, values }, i) => {
    const change = patch.series?.[i]
    const was = before.series[i]!
    return [
      ...(labels && i === 0 ? put(categories, labels, before.categories) : []),
      ...(change?.name !== undefined ? put(name, [change.name], [was.name]) : []),
      ...(change?.values ? put(values[0], change.values, was.values) : []),
    ]
  })
  if (!writes.length) return { base64: held, patch }
  const zip = await loadDocxZip(Uint8Array.from(atob(held), (c) => c.charCodeAt(0)))
  const book = 'xl/workbook.xml'
  const rels = await parseRels(zip, relationshipPartPath(book))
  const workbook = await zip.file(book)!.async('string')
  const renames = []
  for (const [tag] of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const attrs = tagAttributes(tag)
    let cells = writes.filter((w) => w.sheet === attrs.get('name'))
    if (!cells.length) continue
    const path = resolveRelationshipTargetPath(book, rels.get(attrs.get('r:id')!)!.target)!
    const xml = await zip.file(path)!.async('string')
    if (keepFormulas)
      cells = cells.filter(
        ({ c, r }) =>
          !new RegExp(`<c r="${cellName(c, r)}"[^>]*[^/]>(?:(?!</c>)[^])*<f\\b`).test(xml),
      )
    renames.push(...(await tableNames(zip, path, cells)))
    const edited = ({ row, column }: SharedFormulaCell) =>
      cells.some(({ r, c }) => r === row + 1 && c === column + 1)
    const sheet = materializeSharedFormulaGroups(
      xml,
      ({ anchor, followers }) => edited(anchor) || followers.some(edited),
      () => false,
      'throw',
    )
    zip.file(path, writeSheet(sheet, cells, new Set()))
  }
  await dropOldNames(zip, renames)
  return { base64: await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' }), patch }
}
