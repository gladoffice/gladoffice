// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'

/** An undo can empty the cumulative journal after a previous export. In that
 * case the current document is the original archive, not the last saved copy. */
export function selectWorkbookSnapshot(
  original: OfficeFile,
  serialized: OfficeFile,
  unchanged: boolean,
): OfficeFile {
  const file = unchanged ? original : serialized
  return { ...file, bytes: new Uint8Array(file.bytes) }
}
