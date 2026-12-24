// SPDX-License-Identifier: Apache-2.0
// The last step of a save: what this save made unreachable leaves the file (docs/spec/editors/
// spreadsheet.md, Deleted content). It compares the file as opened with the file as planned and
// never asks which operation ran. What was unreachable before, and what cannot be read, stays.
import { decodeXml, holdsRelationships, relType, withoutSpans } from '@gladoffice/ooxml-repair/opc'
import { relsPathFor } from '../gateway/xlsx-drawing-add'
import type { EntrySource } from '../gateway/xlsx-gateway'
import { chartCaches } from './chart-caches'
import { relationshipsOf, type SavePackage, type WorkbookReader } from './save-parts'
import { PartNames, removePartOverrides } from './xlsx-part-names'

/** The parts whose cells name shared strings. */
const CELLS = /^(?:worksheet|dialogsheet|xlMacrosheet|xlIntlMacrosheet|revisionLog)$/
const STRING_CELL =
  /\st\s*=\s*["']s["'][^>]*>(?:\s*<(?:\w+:)?f\b(?:[^>]*\/>|[\s\S]*?<\/(?:\w+:)?f>))?\s*<(?:\w+:)?v\b[^>]*>\s*(\d+)/g
const STRING_ITEM = /<!--[\s\S]*?-->|<((?:\w+:)?)si\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1si>)/g
const PREFIXED_ATTRIBUTE = /\s[\w.-]+:[\w.-]+\s*=\s*["']([^"']*)/g
const HEADER_PICTURE = /<headerFooter\b[\s\S]*&amp;G/i

const relationshipsAt = async (reader: WorkbookReader, path?: string, known = reader) =>
  path === undefined ? [] : relationshipsOf(reader, path, known)

/** The parts the relationships lead to from the package's root (`''`), each with its kind. */
async function reachable(reader: WorkbookReader, known = reader): Promise<Map<string, string>> {
  const names = new PartNames(await reader.paths())
  const found = new Map([['', '']])
  // a Map's iteration goes on over what is added to it
  for (const owner of found.keys())
    for (const rel of await relationshipsAt(reader, names.find(relsPathFor(owner)), known)) {
      const part = rel.external ? undefined : names.target(owner, rel.target)
      if (part !== undefined && !found.has(part)) found.set(part, relType(rel.type))
    }
  return found
}

const namedBy = (xml: string, pattern: RegExp) =>
  new Set(Array.from(xml.matchAll(pattern), ([, value]) => value!))

/** Empties the items of `free` (every index stays) and adds to `gone` what they said. */
function emptyStrings(xml: string, free: ReadonlySet<string>, gone: Set<string>): string {
  let index = -1
  return xml.replace(STRING_ITEM, (item: string, prefix: string | undefined) => {
    if (prefix === undefined || !free.has(String((index += 1)))) return item
    const spoken = item.replace(/<((?:\w+:)?)rPh\b[\s\S]*?<\/\1rPh>/g, '')
    const texts = [...spoken.matchAll(/<(?:\w+:)?t\b[^>]*>([^<]*)</g)]
    gone.add(texts.map(([, text]) => decodeXml(text!)).join(''))
    return `<${prefix}si><${prefix}t/></${prefix}si>`
  })
}

export async function dropDeleted(
  pkg: SavePackage & { removedPaths(): readonly string[] },
  source: EntrySource,
  refreshedPivots: readonly string[],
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
  const caches = await chartCaches(pkg, source, values ? before : new Map())
  const free = new Set<string>()

  for (const [part, kind] of before) {
    const planned = await pkg.has(part)
    const sheet = values && CELLS.test(kind)
    const relsPath = names.find(relsPathFor(part))
    if (planned ? !touched.has(part) : !sheet) continue
    if ((relsPath === undefined && !sheet) || !(await readable(part))) continue
    const was = await source.readText(part)
    source.releaseText?.(part)
    let now = planned ? await pkg.readText(part) : ''
    if (sheet) {
      const still = namedBy(now, STRING_CELL)
      for (const index of namedBy(was, STRING_CELL)) if (!still.has(index)) free.add(index)
      caches.read(part, was, now)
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

  for (const cache of refreshedPivots)
    for (const rel of await relationshipsAt(pkg, names.find(relsPathFor(cache)))) {
      const records = names.target(cache, rel.target)
      if (relType(rel.type) !== 'pivotCacheRecords' || records === undefined) continue
      // Excel fills them again on open (refreshOnLoad)
      const xml = (await pkg.readText(records)).replace(/\scount="\d+"/, '')
      write(records, xml.replace(/(<pivotCacheRecords\b[^>]*?)\/?>[\s\S]*/, '$1 count="0"/>'))
      write(cache, (await pkg.readText(cache)).replace(/\srecordCount="\d+"/, ' recordCount="0"'))
    }

  const table = [...after].find(([, kind]) => kind === 'sharedStrings')?.[0]
  if (table === undefined || !(await readable(table))) free.clear()
  // the other sheets are read only while a string may be free
  for (const [part, kind] of after) {
    if (!CELLS.test(kind)) continue
    if (!(await readable(part))) free.clear()
    if (free.size === 0) break
    const untouched = !touched.has(part) && (await source.has(part))
    const xml = await (untouched ? source : pkg).readText(part)
    if (untouched) source.releaseText?.(part)
    // a comment or CDATA between a cell's tags hides the string it names
    if (xml.includes('<!')) free.clear()
    for (const index of namedBy(xml, STRING_CELL)) free.delete(index)
  }
  const gone = new Set<string>()
  if (free.size > 0) write(table!, emptyStrings(await pkg.readText(table!), free, gone))
  await caches.drop(gone, write)
}
