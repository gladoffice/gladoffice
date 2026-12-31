// SPDX-License-Identifier: Apache-2.0
// The engine worker's `partCase` task (docs/spec/editors/spreadsheet.md, Part names in any
// letter case), on its own so the office page's engine worker (packages/cli/office-page.mjs)
// runs the same task without the rest of engine-tasks.ts.
import type { BytesEntry, EngineTaskContext } from '@gladoffice/xlsx-wasm'
import { zipNames } from '@gladoffice/platform/zip-names'
import { partCaseFixed } from '@gladoffice/xlsx-gateway/glad/part-case-check'
import { utf8Part } from '@gladoffice/xlsx-gateway/glad/utf8-part'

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
