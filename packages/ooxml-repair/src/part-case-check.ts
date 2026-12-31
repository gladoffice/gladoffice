// SPDX-License-Identifier: Apache-2.0
// Whether an Office file's ZIP entries need renaming before they are read (docs/spec/editors/
// spreadsheet.md, Part names in any letter case): the app's engine worker, the CLI, hidden data and
// Docs' mail merge ask here, and only a package that needs it loads part-case.ts.
import { zipEntrySizes, zipNames } from '@gladoffice/platform/zip-names'
import { partPath } from '@gladoffice/platform/part-path'
import { FIXED_PARTS } from './fixed-parts'

/** a relationship part, in any letter case; $1$2 is the part it belongs to */
export const RELS_PART = /(^|\/)_rels\/([^/]*)\.rels$/i
/** the largest relationship part the check reads */
export const RELS_SCAN_LIMIT = 4 * 1024 * 1024

/**
 * Old entry name → the spelling the reader opens it by (part-case.ts), for the entries of a
 * package whose `names` need it; null when none does. The check reads the package's relationship
 * parts: only a package without the exact content-types name, with a fixed-name part spelled
 * otherwise, with a relationship part spelled otherwise than its part, or with a relationship
 * target that names an entry only in another letter case loads the part-name pass. `read` leaves
 * out a relationship part over RELS_SCAN_LIMIT. The scan for targets is a quick one (a target in
 * a comment counts too, and one with an XML escape always sends the package on): it only decides
 * whether the exact pass, which reads the parts as XML, runs.
 */
export async function misspelledParts(
  names: readonly string[],
  read: (names: readonly string[]) => Promise<ReadonlyMap<string, string>>,
): Promise<ReadonlyMap<string, string> | null> {
  const exact = new Set(names)
  const folded = new Set(names.map((name) => name.toLowerCase()))
  // a fixed-name part spelled otherwise (`xl/sharedstrings.xml`)
  const fixedFolded = new Map([...FIXED_PARTS.keys()].map((name) => [name.toLowerCase(), name]))
  let mayDiffer =
    !exact.has('[Content_Types].xml') ||
    names.some((name) => {
      const fixed = fixedFolded.get(name.toLowerCase())
      return fixed !== undefined && fixed !== name
    })
  const relsParts = names.filter((name) => RELS_PART.test(name))
  // a relationship part spelled otherwise than its part (`_rels/Sheet1.xml.rels` for
  // `sheet1.xml`), its folder (`_RELS/`) or its extension
  mayDiffer ||= relsParts.some((rels) => {
    const owner = rels.replace(RELS_PART, '$1$2')
    return (
      !/(^|\/)_rels\/[^/]*\.rels$/.test(rels) ||
      (owner !== '' && !exact.has(owner) && folded.has(owner.toLowerCase()))
    )
  })
  if (!mayDiffer) {
    // an entry a relationship names only in another letter case (`calcChain.xml` stored
    // as `xl/calcchain.xml`), from any relationship part
    for (const [rels, xml] of await read(relsParts)) {
      const source = rels.replace(RELS_PART, '$1$2')
      for (const match of xml.matchAll(/\sTarget\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const raw = match[1] ?? match[2] ?? ''
        const target = partPath(source, raw.split('#', 1)[0]!)
        if (raw.includes('&') || (target && !exact.has(target) && folded.has(target.toLowerCase())))
          mayDiffer = true
      }
    }
  }
  if (!mayDiffer) return null
  const { partCaseRenames } = await import('./part-case')
  const renames = await partCaseRenames(names, read)
  return renames.size ? renames : null
}

/** The workbook with each ZIP entry spelled as the reader opens it; null when no entry needed it. */
export async function partCaseFixed(
  bytes: Uint8Array,
  readEntries: (
    bytes: Uint8Array,
    names: readonly string[],
  ) => Promise<readonly { name: string; bytes: Uint8Array }[]>,
): Promise<Uint8Array | null> {
  const names = zipNames(bytes)
  // not a ZIP the names can be read from: the engine's open reports it
  if (!names.length) return null
  const decoder = new TextDecoder()
  // a relationship part over the limit is never read here (Office's own are far smaller;
  // the open validates it as a stream), so it cannot stop an open the engine accepts
  const sizes = zipEntrySizes(bytes)
  const readable = (name: string) =>
    !RELS_PART.test(name) || (sizes.get(name) ?? 0) <= RELS_SCAN_LIMIT
  const renames = await misspelledParts(
    names,
    async (wanted) =>
      new Map(
        (await readEntries(bytes, wanted.filter(readable))).map((entry) => [
          entry.name,
          decoder.decode(entry.bytes),
        ]),
      ),
  )
  return renames && (await import('./part-case')).renameZipEntries(bytes, renames)
}
