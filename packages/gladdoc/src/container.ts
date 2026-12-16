// SPDX-License-Identifier: Apache-2.0
// The ZIP form of a .gladdoc: a stored `mimetype` first, the other entries sorted by name, all
// dated 1980-01-01, media in compressed formats stored and the rest deflated. The folder form
// holds the same entries as files.
import { packForm } from '@gladoffice/gladformat'
import { GladdocError } from './errors'
import { MIMETYPE } from './known'
import { isGladdocZip } from './sniff'
import { readZip } from './opc'
import type { GladdocFiles } from './index'

/** The ZIP form of the entries; throws GladdocError('zip') past what a reader opens. */
export const packGladdoc = (files: GladdocFiles): Uint8Array =>
  packForm(files, MIMETYPE, (m) => new GladdocError('zip', `not saved: ${m}`))

/** The entries of a ZIP form; refuses a ZIP that is not a .gladdoc. Sizes are capped. */
export function unpackGladdoc(zip: Uint8Array): GladdocFiles {
  if (!isGladdocZip(zip))
    throw new GladdocError(
      'not-gladdoc',
      'not a .gladdoc: the first entry is not its stored mimetype',
    )
  return readZip(zip, 'zip')
}
