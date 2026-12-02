// SPDX-License-Identifier: Apache-2.0
// The engine worker's `partCase` task (docs/spec/editors/spreadsheet.md, Part names in any
// letter case), on its own so the office page's engine worker (packages/cli/office-page.mjs)
// runs the same task without the rest of engine-tasks.ts.
import type { BytesEntry, EngineTaskContext } from '@gladoffice/xlsx-wasm'
import { zipNames } from '@gladoffice/platform/zip-names'

/**
 * The workbook with each ZIP entry spelled as its relationship spells it (part-case.ts);
 * null when no entry needed it. Only a package with a capital letter in an entry name
 * (beyond `[Content_Types].xml` and `docProps/`) or without that exact content-types
 * name is read.
 */
export async function partCaseTask(
  context: EngineTaskContext,
  bytes: Uint8Array,
): Promise<Uint8Array | null> {
  const names = zipNames(bytes)
  // not a ZIP the names can be read from: the engine's open reports it
  if (!names.length) return null
  const mayDiffer =
    !names.includes('[Content_Types].xml') ||
    names.some((name) =>
      /[A-Z]/.test(name.replace(/^\[Content_Types\]\.xml$/, '').replace(/^docProps\//, '')),
    )
  if (!mayDiffer) return null
  const { partCaseRenames, renameZipEntries } = await import('./part-case')
  const decoder = new TextDecoder()
  const renames = await partCaseRenames(names, async (wanted) => {
    const entries = await context.call<BytesEntry[]>('readEntries', bytes, wanted)
    return new Map(entries.map((entry) => [entry.name, decoder.decode(entry.bytes)]))
  })
  return renames.size ? renameZipEntries(bytes, renames) : null
}
