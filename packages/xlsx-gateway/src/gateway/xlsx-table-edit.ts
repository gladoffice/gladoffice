// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Edits to a workbook's own tables (docs/spec/sheets-agent.md, A file's own tables, shapes
/// and visuals): rows or columns appended past a table's end (the structural pass has already
/// inserted them in the sheet; inserts inside the table reshape it there), and a table turned
/// back into a plain range. Runs on the flushed worksheet XML, before new tables are added.
/// Fail-closed: a table some formula, defined name or pivot reads by name, and one with parts
/// of its own, is not removed.
import { relsPathFor, resolveRelTarget, type MutablePackage } from './xlsx-drawing-add'
import {
  parseRelationships,
  pivotCacheReadsFromTable,
  removePartOverrides,
  removeRelationshipById,
} from './xlsx-sheets'
import { areaToRef, escapeAttribute, parseRef, TABLE_REL_TYPE } from './xlsx-table-add'

export class TableEditError extends Error {}

export interface TableEdit {
  readonly worksheetPath: string
  /// the table's name, letter case ignored
  readonly name: string
  readonly remove?: true
  /// rows appended under the table's last row
  readonly appendRows?: number
  /// columns appended right of its last column, by name
  readonly appendColumns?: readonly string[]
}

export async function applyTableEdits(
  pkg: MutablePackage,
  edits: readonly TableEdit[],
  touchedEntries: Set<string>,
): Promise<void> {
  for (const edit of edits) {
    const table = await findTable(pkg, edit)
    if (edit.remove) {
      await removeTable(pkg, edit, table, touchedEntries)
      continue
    }
    pkg.write(table.path, appended(await pkg.readText(table.path), edit))
    touchedEntries.add(table.path)
  }
}

interface FoundTable {
  readonly path: string
  readonly relId: string
}

async function findTable(pkg: MutablePackage, edit: TableEdit): Promise<FoundTable> {
  const relsPath = relsPathFor(edit.worksheetPath)
  const rels = (await pkg.has(relsPath)) ? parseRelationships(await pkg.readText(relsPath)) : []
  for (const rel of rels) {
    if (rel.type !== TABLE_REL_TYPE || rel.external || rel.id === undefined) continue
    const path = resolveRelTarget(edit.worksheetPath, rel.target)
    if (!(await pkg.has(path))) continue
    const open = /<table\b[^>]*>/.exec(await pkg.readText(path))?.[0] ?? ''
    const names = [/\bname="([^"]*)"/, /\bdisplayName="([^"]*)"/].map((p) => p.exec(open)?.[1])
    if (names.some((name) => name?.toLowerCase() === edit.name.toLowerCase())) {
      return { path, relId: rel.id }
    }
  }
  throw new TableEditError(`No table "${edit.name}" on the sheet.`)
}

/// The table's ref and auto-filter grown by the appended rows and columns, and a
/// tableColumn for each appended column.
function appended(tableXml: string, edit: TableEdit): string {
  const rows = edit.appendRows ?? 0
  const names = edit.appendColumns ?? []
  const grow = (ref: string) => {
    const area = parseRef(ref)
    return areaToRef({
      ...area,
      endRow: area.endRow + rows,
      endColumn: area.endColumn + names.length,
    })
  }
  let xml = tableXml.replace(
    /(<(?:table|autoFilter)\b[^>]*?\bref=")([^"]+)(")/g,
    (_m, prefix: string, ref: string, suffix: string) => `${prefix}${grow(ref)}${suffix}`,
  )
  if (names.length === 0) return xml
  const taken = new Set(
    [...xml.matchAll(/<tableColumn\b[^>]*?\bname="([^"]*)"/g)].map((m) => m[1]!.toLowerCase()),
  )
  let id = Math.max(
    0,
    ...[...xml.matchAll(/<tableColumn\b[^>]*?\bid="(\d+)"/g)].map((m) => Number(m[1])),
  )
  let added = ''
  for (const name of names) {
    const escaped = escapeAttribute(name)
    if (!name.trim() || taken.has(escaped.toLowerCase())) {
      throw new TableEditError(`Table "${edit.name}" already has a column "${name}".`)
    }
    taken.add(escaped.toLowerCase())
    id += 1
    added += `<tableColumn id="${id}" name="${escaped}"/>`
  }
  xml = xml.replace(
    /(<tableColumns\b[^>]*?\bcount=")(\d+)(")/,
    (_m, prefix: string, count: string, suffix: string) =>
      `${prefix}${Number(count) + names.length}${suffix}`,
  )
  if (!xml.includes('</tableColumns>'))
    throw new TableEditError(`Table "${edit.name}" has no column list.`)
  return xml.replace('</tableColumns>', `${added}</tableColumns>`)
}

async function removeTable(
  pkg: MutablePackage,
  edit: TableEdit,
  table: FoundTable,
  touchedEntries: Set<string>,
): Promise<void> {
  if (await pkg.has(relsPathFor(table.path))) {
    throw new TableEditError(
      `Table "${edit.name}" has parts of its own (a query table) — not removed.`,
    )
  }
  await assertNotReadByName(pkg, edit.name)
  const worksheet = withoutTablePart(await pkg.readText(edit.worksheetPath), table.relId)
  const relsPath = relsPathFor(edit.worksheetPath)
  const rels = removeRelationshipById(await pkg.readText(relsPath), table.relId)
  const contentTypes = removePartOverrides(
    await pkg.readText('[Content_Types].xml'),
    [table.path],
    await pkg.paths(),
  )
  pkg.write(edit.worksheetPath, worksheet)
  pkg.write(relsPath, rels)
  pkg.write('[Content_Types].xml', contentTypes)
  pkg.remove(table.path)
  for (const path of [edit.worksheetPath, relsPath, '[Content_Types].xml']) touchedEntries.add(path)
}

/// The table's name in any formula or defined name (`Sales`, `Sales[Amount]`, `Sales[#All]`;
/// not in a string literal or a quoted sheet name, not as `Sales!A1`), or a pivot cache reading
/// the table, would break with it.
async function assertNotReadByName(pkg: MutablePackage, name: string): Promise<void> {
  const escaped = name.replace(/[.\\]/g, (char) => `\\${char}`)
  const reference = new RegExp(`(^|[^\\p{L}\\p{N}_.\\\\])${escaped}(?![\\p{L}\\p{N}_.\\\\!])`, 'iu')
  const namesTable = (xml: string): boolean =>
    [...xml.matchAll(/<(f|definedName)\b[^>]*>([^<]*)<\/\1>/g)].some((match) =>
      reference.test(
        match[2]!
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, ' '),
      ),
    )
  for (const path of await pkg.paths()) {
    if (
      /^xl\/(?:worksheets\/[^/]+|workbook)\.xml$/.test(path) &&
      namesTable(await pkg.readText(path))
    ) {
      throw new TableEditError(`A formula or defined name reads table "${name}" — not removed.`)
    }
    if (
      /^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(path) &&
      pivotCacheReadsFromTable(await pkg.readText(path), new Set([name.toLowerCase()]))
    ) {
      throw new TableEditError(`A pivot table reads table "${name}" — not removed.`)
    }
  }
}

function withoutTablePart(worksheetXml: string, relId: string): string {
  const part = new RegExp(`<tablePart\\b[^>]*?\\br:id="${relId}"[^>]*?/>`)
  const xml = worksheetXml.replace(part, '')
  const left = (xml.match(/<tablePart\b/g) ?? []).length
  if (left === 0) return xml.replace(/<tableParts\b[^>]*?(?:\/>|>\s*<\/tableParts>)/, '')
  return xml.replace(/(<tableParts\b[^>]*?\bcount=")\d+(")/, `$1${left}$2`)
}
