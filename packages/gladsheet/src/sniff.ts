// SPDX-License-Identifier: Apache-2.0
// Recognising a .gladsheet without loading the codec (`@gladoffice/gladsheet/sniff`): the shell
// and the CLI's file sniffing import only this.
import { storedMimetype } from '@gladoffice/platform/zip-head'
import { kvParse } from './kv'

/**
 * A sheet file's name, from its `#sheet` line (docs/format/gladsheet.md, The sheet file),
 * read as the codec reads it; undefined when the text has none.
 */
export function gstSheetName(text: string): string | undefined {
  const line = /^#sheet ([^\n]*)/m.exec(text)?.[1]
  return line === undefined ? undefined : kvParse(line)?.name
}

/** the `mimetype` entry of a .gladsheet */
export const GLADSHEET_MIMETYPE = 'application/vnd.gladoffice.spreadsheet+zip'

/** A ZIP whose first entry is the stored `mimetype` of a .gladsheet (read from its local header). */
export const isGladsheetZip = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADSHEET_MIMETYPE
