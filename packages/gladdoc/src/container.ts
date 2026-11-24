// SPDX-License-Identifier: Apache-2.0
// The ZIP form of a .gladdoc: a stored `mimetype` first, the other entries sorted by name, all
// dated 1980-01-01, media in compressed formats stored and the rest deflated. The folder form
// holds the same entries as files.
import { storedMimetype } from '@gladoffice/platform/zip-head'
import { GladdocError } from './errors'
import { MIMETYPE, STORED_EXTENSIONS } from './known'
import { enc, readZip, writeZip } from './opc'
import type { GladdocFiles } from './index'

/** A ZIP whose first entry is the stored `mimetype` of a .gladdoc (read from its local header). */
export const isGladdocZip = (bytes: Uint8Array): boolean => storedMimetype(bytes) === MIMETYPE

const stored = (name: string) =>
  name === 'mimetype' ||
  (name.startsWith('media/') && STORED_EXTENSIONS.has(name.slice(name.lastIndexOf('.') + 1)))

/** The ZIP form of the entries. */
export function packGladdoc(files: GladdocFiles): Uint8Array {
  const rest = [...files]
    .filter(([n]) => n !== 'mimetype')
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return writeZip([['mimetype', enc(MIMETYPE)], ...rest], stored)
}

/** The entries of a ZIP form; refuses a ZIP that is not a .gladdoc. Sizes are capped. */
export function unpackGladdoc(zip: Uint8Array): GladdocFiles {
  if (!isGladdocZip(zip))
    throw new GladdocError(
      'not-gladdoc',
      'not a .gladdoc: the first entry is not its stored mimetype',
    )
  return readZip(zip, 'zip')
}
