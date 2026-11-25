// SPDX-License-Identifier: Apache-2.0
// Recognising a .gladsheet without loading the codec (`@gladoffice/gladsheet/sniff`): the shell
// and the CLI's file sniffing import only this.
import { storedMimetype } from '@gladoffice/platform/zip-head'

/** the `mimetype` entry of a .gladsheet */
export const GLADSHEET_MIMETYPE = 'application/vnd.gladoffice.spreadsheet+zip'

/** A ZIP whose first entry is the stored `mimetype` of a .gladsheet (read from its local header). */
export const isGladsheetZip = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADSHEET_MIMETYPE
