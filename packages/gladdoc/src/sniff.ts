// SPDX-License-Identifier: Apache-2.0
// Recognising a .gladdoc without loading the codec (`@gladoffice/gladdoc/sniff`): the shell and
// the CLI's file sniffing import only this.
import { storedMimetype } from '@gladoffice/platform/zip-head'

/** the `mimetype` entry of a .gladdoc */
export const GLADDOC_MIMETYPE = 'application/vnd.gladoffice.document+zip'

/** A ZIP whose first entry is the stored `mimetype` of a .gladdoc (read from its local header). */
export const isGladdocZip = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADDOC_MIMETYPE
