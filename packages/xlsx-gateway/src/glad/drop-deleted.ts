// SPDX-License-Identifier: Apache-2.0
// The last step of a save: what this save made unreachable leaves the file (docs/spec/editors/
// spreadsheet.md, Deleted content). It compares the file as opened with the file as planned and
// never asks which operation ran. What was unreachable before, and what cannot be read, stays.
import { holdsRelationships, relType, withoutSpans } from '@gladoffice/ooxml-repair/opc'
import { relsPathFor, type MutablePackage } from '../gateway/xlsx-drawing-add'
import type { EntrySource, SheetStructuralOps } from '../gateway/xlsx-gateway'
import { isShiftingOp } from '../gateway/xlsx-structure'
import { cellCopies, changedRows } from './cell-copies'
import { blankCellPictures, CELL_PICTURE } from './cell-pictures'
import { relationshipsOf, type SavePackage, type WorkbookReader } from './save-parts'
import { PartNames, removePartOverrides } from './xlsx-part-names'

/** The parts whose cells name shared strings. */
const CELLS = /^(?:worksheet|dialogsheet|xlMacrosheet|xlIntlMacrosheet|revisionLog)$/
const STRING_CELL =
  /\st\s*=\s*["']s["'][^>]*>(?:\s*<(?:\w+:)?f\b(?:[^>]*\/>|[\s\S]*?<\/(?:\w+:)?f>))?\s*<(?:\w+:)?v\b[^>]*>\s*(\d+)/g
const STRING_ITEM = /<!--[\s\S]*?-->|<((?:\w+:)?)si\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1si>)/g
const PREFIXED_ATTRIBUTE = /\s[\w.-]+:[\w.-]+\s*=\s*["']([^"']*)/g
/** `&&` is a written ampersand, not the start of `&G`. */
const HEADER_PICTURE =
  /<headerFooter\b(?:&amp;&amp;|&amp;(?!G|&amp;)|(?!&amp;|<\/headerFooter)[\s\S])*&amp;G/i

const relationshipsAt = async (reader: WorkbookReader, path?: string, known = reader) =>
  path === undefined ? [] : relationshipsOf(reader, path, known)

/** The parts the relationships lead to from the package's root (`''`), each with its kind and the
 *  part that leads to it. */
async function reachable(reader: WorkbookReader, known = reader) {
  const names = new PartNames(await reader.paths())
  const found = new Map([['', { kind: '', from: '' }]])
  // a Map's iteration goes on over what is added to it
  for (const owner of found.keys())
    for (const rel of await relationshipsAt(reader, names.find(relsPathFor(owner)), known)) {
      const part = rel.external ? undefined : names.target(owner, rel.target)
      if (part !== undefined && !found.has(part))
        found.set(part, { kind: relType(rel.type), from: owner })
    }
  return found
}

const namedBy = (xml: string, pattern: RegExp) =>
  new Set(Array.from(xml.matchAll(pattern), ([, value, name]) => (value ?? name)!))

/** Empties the items of `free`; every index stays. */
function emptyStrings(xml: string, free: ReadonlySet<string>): string {
  let index = -1
  return xml.replace(STRING_ITEM, (item: string, prefix: string | undefined) =>
    prefix === undefined || !free.has(String((index += 1)))
      ? item
      : `<${prefix}si><${prefix}t/></${prefix}si>`,
  )
}

export async function dropDeleted(
  pkg: SavePackage & MutablePackage & { removedPaths(): readonly string[] },
  source: EntrySource,
  refreshedPivots: readonly string[],
  ops: readonly SheetStructuralOps[],
  touched: Set<string>,
): Promise<void> {
  if (touched.size === 0 && pkg.removedPaths().length === 0) return
  const write = (path: string, xml: string) => {
    pkg.write(path, xml)
    touched.add(path)
  }
  const readable = async (part: string) =>
    !(await source.has(part)) || (await source.canPatch?.(part)) !== false
  const before = await reachable(source, pkg)
  const names = new PartNames(await source.paths())
  // only a save that writes values takes cells away
  const values = pkg.strict !== false
  const kinds = new Map([...before].map(([part, { kind }]) => [kind, part]))
  const table = kinds.get('sharedStrings')
  const strings = async () =>
    table && (await pkg.has(table)) && (await readable(table)) ? pkg.readText(table) : ''
  const holders = values ? before : new Map()
  const moved = ops.some((sheet) => sheet.ops.some(isShiftingOp))
  const writeCopies = await cellCopies(pkg, source, holders, moved, readable, strings)
  const pictures = kinds.has('richValueRel') || kinds.has('cellImage')
  /** What the cells of a sheet name: shared strings and pictures. */
  const namedIn = (xml: string) =>
    new Set([...namedBy(xml, STRING_CELL), ...(pictures ? namedBy(xml, CELL_PICTURE) : [])])
  const free = new Set<string>()

  for (const [part, { kind }] of before) {
    const planned = await pkg.has(part)
    const sheet = values && CELLS.test(kind)
    const relsPath = names.find(relsPathFor(part))
    if (planned ? !touched.has(part) : !sheet) continue
    if ((relsPath === undefined && !sheet) || !(await readable(part))) continue
    const was = await source.readText(part)
    source.releaseText?.(part)
    let now = planned ? await pkg.readText(part) : ''
    if (sheet) {
      const [old, fresh] = changedRows(was, now).map(namedIn)
      for (const name of old!) if (!fresh!.has(name)) free.add(name)
      await writeCopies(part, was, now, write)
      now = planned ? await pkg.readText(part) : ''
    }
    if (relsPath === undefined || !(await pkg.has(relsPath))) continue
    if (HEADER_PICTURE.test(was) && !HEADER_PICTURE.test(now)) {
      now = now.replace(/<legacyDrawingHF\b[^>]*?(?:\/>|>\s*<\/legacyDrawingHF>)/, '')
      write(part, now)
    }
    // a worksheet names its relationships behind its rows
    const [old, fresh] = [was, now].map((xml) =>
      namedBy(xml.slice(xml.lastIndexOf('</sheetData>') + 1), PREFIXED_ATTRIBUTE),
    )
    // an id this save gave to a new relationship is not the old one
    const opened = new Map((await relationshipsOf(source, relsPath)).map((r) => [r.id, r.target]))
    const gone = (await relationshipsOf(pkg, relsPath)).filter(
      ({ id = '', target }) => old!.has(id) && !fresh!.has(id) && opened.get(id) === target,
    )
    if (gone.length === 0) continue
    const rest = withoutSpans(await pkg.readText(relsPath), gone)
    if (holdsRelationships(rest)) write(relsPath, rest)
    else pkg.remove(relsPath)
  }

  for (const cache of refreshedPivots)
    for (const rel of await relationshipsAt(pkg, names.find(relsPathFor(cache)))) {
      const records = names.target(cache, rel.target)
      if (relType(rel.type) !== 'pivotCacheRecords' || records === undefined) continue
      // Excel fills them again on open (refreshOnLoad); too large to read, they are only replaced
      const xml = await pkg.readText(cache)
      const [, main] = /\sxmlns(?::\w+)?="([^"]*\/main)"/.exec(xml) ?? []
      write(records, `<pivotCacheRecords xmlns="${main}" count="0"/>`)
      write(cache, xml.replace(/\srecordCount="\d+"/, ' recordCount="0"'))
    }

  // the other sheets are read only while something may be free
  for (const [part, { kind }] of await reachable(pkg)) {
    if (!CELLS.test(kind)) continue
    if (!(await readable(part))) free.clear()
    if (free.size === 0) break
    const untouched = !touched.has(part) && (await source.has(part))
    const xml = await (untouched ? source : pkg).readText(part)
    if (untouched) source.releaseText?.(part)
    // a comment or CDATA between a cell's tags hides what it names
    if (xml.includes('<!')) free.clear()
    for (const name of namedIn(xml)) free.delete(name)
  }
  if (free.size > 0) {
    const [old, kept] = [await strings(), emptyStrings(await strings(), free)]
    if (kept !== old) write(table!, kept)
    if (pictures) await blankCellPictures(pkg, kinds, free, touched)
  }

  const after = await reachable(pkg)
  const lost: string[] = []
  for (const part of before.keys())
    for (const path of after.has(part) ? [] : [part, names.find(relsPathFor(part))])
      if (path !== undefined && (await pkg.has(path))) lost.push(path)
  for (const path of lost) pkg.remove(path)
  if (lost.length > 0) {
    const types = await pkg.readText('[Content_Types].xml')
    const kept = removePartOverrides(types, lost, await source.paths())
    if (kept !== types) write('[Content_Types].xml', kept)
  }
}
