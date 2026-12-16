// SPDX-License-Identifier: Apache-2.0
// The ZIP form of a .gladsheet: a stored `mimetype` first, the other entries sorted by name, all
// dated 1980-01-01, media in compressed formats stored and the rest deflated. The folder form
// holds the same entries as files.
import { packForm, readZip } from '@gladoffice/gladformat'
import { GladsheetError } from './errors'
import { GLADSHEET_MIMETYPE, isGladsheetZip } from './sniff'
import type { GladsheetFiles } from './index'

/** The ZIP form of the entries; throws GladsheetError('zip') past what a reader opens. */
export const packGladsheet = (files: GladsheetFiles): Uint8Array =>
  packForm(files, GLADSHEET_MIMETYPE, (m) => new GladsheetError('zip', `not saved: ${m}`))

/** The entries of a ZIP form; refuses a ZIP that is not a .gladsheet. Sizes are capped. */
export function unpackGladsheet(zip: Uint8Array): GladsheetFiles {
  if (!isGladsheetZip(zip))
    throw new GladsheetError(
      'not-gladsheet',
      'not a .gladsheet: the first entry is not its stored mimetype',
    )
  return readZip(zip, (m) => new GladsheetError('zip', m))
}
