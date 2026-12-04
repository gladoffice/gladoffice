// SPDX-License-Identifier: Apache-2.0
/**
 * Sheets writes no workbook a fresh open would refuse (docs/spec/architecture.md, ZIP gate):
 * the final bytes of every save, recovery copies included, are held to the open's file and
 * declared expanded limits (native/xlsx-engine/src/browser.rs) after every step that can
 * grow them (repair, macro removal, Document Properties). Loaded with the save path.
 */
import { readCentralDirectory } from '@gladoffice/zip-gate'

const MiB = 1024 * 1024
/** browser.rs MAX_WORKBOOK_BYTES and MAX_TOTAL_UNCOMPRESSED_BYTES */
const MAX_FILE = 128 * MiB
const MAX_EXPANDED = 256 * MiB
/** browser.rs's archive entry limit */
const MAX_ENTRIES = 10_000

const refused = (limit: string) =>
  new Error(
    `The saved workbook would exceed the browser's ${limit}, so it could not be opened again.`,
  )

/** Throws when a fresh open would refuse `bytes`; a package it cannot read is left to the open. */
export function assertReopens(bytes: Uint8Array): void {
  if (bytes.length > MAX_FILE) throw refused('128 MiB input limit')
  let entries
  try {
    entries = readCentralDirectory(bytes, MAX_ENTRIES)
  } catch {
    return
  }
  let total = 0
  for (const entry of entries) total += entry.usize
  if (total > MAX_EXPANDED) throw refused('256 MiB expanded limit')
}
