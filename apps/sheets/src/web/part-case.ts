// SPDX-License-Identifier: Apache-2.0
// Package part names are case-insensitive (Open Packaging Conventions), and Excel opens a
// workbook whose ZIP entry is `xl/worksheets/Sheet1.xml` while its relationship says
// `worksheets/sheet1.xml`. The reader and the save planner look parts up by exact name, so
// before such a workbook opens each entry is renamed to the standard name they open it by
// (`xl/workbook.xml`, `xl/styles.xml`, …), else the spelling its relationship (else its
// content-type override) gives it; an entry keeps the first name that finds it
// (docs/spec/editors/spreadsheet.md, Part names in any letter case). Only the names in the
// ZIP headers change: same length, nothing recompressed.
import { partPath } from '@gladoffice/platform/part-path'
import { normalizeOoxmlPartPrefix } from '@gladoffice/xlsx-gateway/gateway/xlsx-namespace'
import { parseRelationships } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'

const CONTENT_TYPES = '[Content_Types].xml'
/**
 * Parts the reader and the save planner open by these exact names, not through a
 * relationship: an entry spelled otherwise takes this spelling, whatever its relationship
 * says (Excel compares part names without letter case).
 */
const FIXED_NAMES = [
  CONTENT_TYPES,
  '_rels/.rels',
  'xl/workbook.xml',
  'xl/_rels/workbook.xml.rels',
  'xl/styles.xml',
  'xl/sharedStrings.xml',
  'xl/theme/theme1.xml',
]
const encoder = new TextEncoder()

/** the relationship part of `part`; the package's own for '' */
function relsOf(part: string): string {
  const slash = part.lastIndexOf('/')
  return part ? `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels` : '_rels/.rels'
}

/**
 * Old entry name → the spelling the package's relationships (else its content-type
 * overrides) use, for each entry found only by a case-insensitive match. `read` returns the
 * text of the named entries.
 */
export async function partCaseRenames(
  names: readonly string[],
  read: (names: string[]) => Promise<ReadonlyMap<string, string>>,
): Promise<Map<string, string>> {
  const files = names.filter((name) => !name.endsWith('/'))
  const exact = new Set(files)
  const folded = new Map<string, string[]>()
  for (const name of files) {
    const key = name.toLowerCase()
    const group = folded.get(key)
    if (group) group.push(name)
    else folded.set(key, [name])
  }
  /** entry → the name it keeps; an entry is spelled once, by the first name that finds it */
  const spelled = new Map<string, string>()
  /** the entry that holds `wanted`, spelled `wanted` when it is found first by that name */
  const find = (wanted: string): string | undefined => {
    const matches = exact.has(wanted) ? [wanted] : (folded.get(wanted.toLowerCase()) ?? [])
    const [only] = matches
    if (matches.length !== 1 || !only) return undefined
    if (!spelled.has(only))
      spelled.set(
        only,
        encoder.encode(only).length === encoder.encode(wanted).length ? wanted : only,
      )
    return only
  }
  // the names the reader and the save planner open directly come first
  for (const name of FIXED_NAMES) find(name)
  const relsEntries = files.filter((name) => /\.rels$/i.test(name))
  const contentTypes = find(CONTENT_TYPES)
  const texts = await read(contentTypes ? [...relsEntries, contentTypes] : relsEntries)
  // every part the relationships reach, from the package root; a target resolves from
  // the name its source part keeps
  const queue = ['']
  const seen = new Set(queue)
  for (let source = queue.shift(); source !== undefined; source = queue.shift()) {
    const rels = find(relsOf(source))
    const text = rels && texts.get(rels)
    if (!text) continue
    for (const rel of parseRelationships(normalizeOoxmlPartPrefix(text))) {
      if (rel.external) continue
      const target = partPath(source, rel.target.split('#', 1)[0] ?? '')
      if (!target || seen.has(target)) continue
      seen.add(target)
      const entry = find(target)
      const kept = entry && spelled.get(entry)
      if (!kept) continue
      if (kept !== target) {
        if (seen.has(kept)) continue
        seen.add(kept)
      }
      queue.push(kept)
    }
  }
  const types = contentTypes && texts.get(contentTypes)
  for (const [, name] of types?.matchAll(/<(?:\w+:)?Override\b[^>]*\bPartName="\/([^"]+)"/g) ?? [])
    if (name) find(name)
  return new Map([...spelled].filter(([entry, name]) => entry !== name))
}

const u16 = (b: Uint8Array, at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8)
const u32 = (b: Uint8Array, at: number) => (u16(b, at) | (u16(b, at + 2) << 16)) >>> 0

/**
 * A copy of the ZIP with entries renamed in its central directory and local headers; every
 * new name has its old name's byte length. Entries it cannot place keep their names.
 */
export function renameZipEntries(bytes: Uint8Array, renames: ReadonlyMap<string, string>) {
  const out = bytes.slice()
  const decoder = new TextDecoder()
  for (let end = bytes.length - 22; end >= Math.max(0, bytes.length - 65_557); end--) {
    if (u32(bytes, end) !== 0x06054b50) continue
    let offset = u32(bytes, end + 16)
    for (let index = u16(bytes, end + 10); index > 0; index--) {
      if (u32(bytes, offset) !== 0x02014b50) break
      const length = u16(bytes, offset + 28)
      const old = bytes.subarray(offset + 46, offset + 46 + length)
      const renamed = renames.get(decoder.decode(old))
      const local = u32(bytes, offset + 42)
      const name = renamed === undefined ? undefined : encoder.encode(renamed)
      // both headers or neither, so every reader sees one name
      if (
        name?.length === length &&
        u32(bytes, local) === 0x04034b50 &&
        u16(bytes, local + 26) === length &&
        bytes.subarray(local + 30, local + 30 + length).every((byte, i) => byte === old[i])
      ) {
        out.set(name, offset + 46)
        out.set(name, local + 30)
      }
      offset += 46 + length + u16(bytes, offset + 30) + u16(bytes, offset + 32)
    }
    break
  }
  return out
}
