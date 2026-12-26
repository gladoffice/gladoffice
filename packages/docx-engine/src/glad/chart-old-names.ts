// SPDX-License-Identifier: Apache-2.0
// The names a chart had before leave its workbook (docs/spec/docs-source-roundtrip.md, What was
// deleted is gone). The chart's formulas, not the order of the sheets, say where to write.
import { colNumber, renameColumns, type Renamed } from '@gladoffice/ooxml-repair/formula-shift'
import { setAttribute, tagAttributes } from '@gladoffice/ooxml-repair/opc'
import { emptyStrings, STRING_CELL } from '@gladoffice/ooxml-repair/shared-strings'
import { relsPathFor } from '@gladoffice/pptx-engine'
import { editFormulaLocations } from '@gladoffice/xlsx-gateway/glad/formula-locations'
import { withTableName } from '@gladoffice/xlsx-gateway/glad/table-references'
import type JSZip from 'jszip'
import { parseRels, resolveRelationshipTargetPath } from '../parse-package'

export async function tableNames(
  zip: JSZip,
  path: string,
  cells: { r: number; c: number; value: string | number; old?: string }[],
) {
  const renames: Renamed[] = []
  for (const { type, target } of (await parseRels(zip, relsPathFor(path))).values()) {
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
