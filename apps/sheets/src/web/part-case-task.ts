// SPDX-License-Identifier: Apache-2.0
// The engine worker's `partCase` task (docs/spec/editors/spreadsheet.md, Part names in any
// letter case), on its own so the office page's engine worker (packages/cli/office-page.mjs)
// runs the same task without the rest of engine-tasks.ts.
import type { BytesEntry, EngineTaskContext } from '@gladoffice/xlsx-wasm'
import { zipEntrySizes, zipNames } from '@gladoffice/platform/zip-names'
import { partPath } from '@gladoffice/platform/part-path'
import { utf8Part } from '@gladoffice/xlsx-gateway/glad/utf8-part'
import { FIXED_PARTS } from './fixed-parts'

/** a relationship part, in any letter case; $1$2 is the part it belongs to */
const RELS_PART = /(^|\/)_rels\/([^/]*)\.rels$/i
/** the largest relationship part the check reads */
const RELS_SCAN_LIMIT = 4 * 1024 * 1024

/**
 * The workbook with each ZIP entry spelled as the reader opens it (part-case.ts); null
 * when no entry needed it. The check reads the package's relationship parts: only a
 * package without the exact content-types name, with a fixed-name part spelled otherwise,
 * with a relationship part spelled otherwise than its part, or with a relationship target
 * that names an entry only in another letter case loads the part-name pass. Relationship
 * parts over 4 MiB are read by neither. The scan for targets is a quick one (a target in a comment counts too,
 * and one with an XML escape always sends the package on): it only decides whether the
 * exact pass, which reads the parts as XML, runs.
 */
export async function partCaseFixed(
  bytes: Uint8Array,
  readEntries: (bytes: Uint8Array, names: readonly string[]) => Promise<BytesEntry[]>,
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
  const read = async (wanted: readonly string[]) =>
    new Map(
      (await readEntries(bytes, wanted.filter(readable))).map((entry) => [
        entry.name,
        decoder.decode(entry.bytes),
      ]),
    )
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
  // `sheet1.xml`) or its folder (`_RELS/`)
  mayDiffer ||= relsParts.some((rels) => {
    const owner = rels.replace(RELS_PART, '$1$2')
    return (
      !/(^|\/)_rels\//.test(rels) ||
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
  const { partCaseRenames, renameZipEntries } = await import('./part-case')
  const renames = await partCaseRenames(names, read)
  return renames.size ? renameZipEntries(bytes, renames) : null
}

const WORKBOOK = 'xl/workbook.xml'

/**
 * The `partCase` task: `partCaseFixed` reading the entries through the engine worker, then a
 * workbook part in UTF-16 written as UTF-8 (spreadsheet.md, A workbook part in UTF-16).
 * `generated`: bytes Sheets itself made (a converted workbook), read with the engine's limits
 * for its own output rather than the Office input budget (engine-tasks.ts, archiveClient).
 */
export async function partCaseTask(
  context: EngineTaskContext,
  bytes: Uint8Array,
  generated = false,
): Promise<Uint8Array | null> {
  const read = async (archive: Uint8Array, wanted: readonly string[]) =>
    context.call<BytesEntry[]>('readEntries', archive, wanted, generated)
  const spelled = await partCaseFixed(bytes, read)
  const archive = spelled ?? bytes
  if (!zipNames(archive).includes(WORKBOOK)) return spelled
  const [workbook] = await read(archive, [WORKBOOK])
  const utf8 = workbook && utf8Part(workbook.bytes)
  if (!utf8) return spelled
  const replacements = [{ name: WORKBOOK, bytes: utf8 }]
  return context.call<Uint8Array>('saveArchive', archive, { replacements }, generated)
}
