// SPDX-License-Identifier: Apache-2.0
/**
 * Sheets writes no workbook a fresh open would refuse (docs/spec/architecture.md, ZIP gate):
 * the bytes every save writes, recovery copies included, are held to the open's file, declared
 * expanded and part-count limits (native/xlsx-engine/src/glad/browser.rs, archive.rs) after every
 * step that can grow them (repair, macro removal, Document Properties, a format conversion).
 * Loaded with the save path.
 */
import { readCentralDirectory, ZipLimitError } from '@gladoffice/zip-gate'
import { t } from '../renderer/i18n/locale'

const MiB = 1024 * 1024
/** browser.rs MAX_WORKBOOK_BYTES and MAX_TOTAL_UNCOMPRESSED_BYTES */
const MAX_FILE = 128 * MiB
const MAX_EXPANDED = 256 * MiB
/** archive.rs's archive entry limit */
const MAX_ENTRIES = 10_000

/**
 * Throws when a fresh open would refuse `bytes`. `zip`: the file is a ZIP package (xlsx, ods,
 * .gladsheet), so its directory is checked too; an .xls only by its length. A directory that
 * cannot be read at all is left to the open to report.
 */
export function assertReopens(bytes: Uint8Array, zip = true): void {
  if (bytes.length > MAX_FILE) throw new Error(t('appSaveOverFileLimit'))
  if (!zip) return
  let entries
  try {
    entries = readCentralDirectory(bytes, MAX_ENTRIES)
  } catch (error) {
    if (error instanceof ZipLimitError) throw new Error(t('appSaveOverPartLimit'), { cause: error })
    return
  }
  let total = 0
  for (const entry of entries) total += entry.usize
  if (total > MAX_EXPANDED) throw new Error(t('appSaveOverExpandedLimit'))
}
