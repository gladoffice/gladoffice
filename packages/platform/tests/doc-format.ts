// SPDX-License-Identifier: Apache-2.0
// A stand-in for the `.gladdoc` format of the shell's table (docs/spec/gladdoc.md,
// Ownership), for the folder tests: it reads only `document.json`, which must be an object
// with a `parts` list as the real reader asks, and `refusing` says what its checker refuses.
import { readerReads, type PackageFormat } from '../src/package-entries'
import { setPackageFormats } from '../src/package-formats'
import { GLADDOC_MIMETYPE } from '../src/zip-head'

/** the paths the stand-in checker refuses in a folder as a save leaves it */
export const refusing = new Set<string>()

const docFormat: PackageFormat = {
  async listedEntries(listing) {
    if (!listing.names.includes('document.json')) return null
    const text = new TextDecoder().decode(await listing.read('document.json'))
    try {
      const doc: unknown = JSON.parse(text)
      if (!doc || typeof doc !== 'object' || !Array.isArray((doc as { parts?: unknown }).parts))
        return null
      return new Set(listing.names.filter(readerReads(GLADDOC_MIMETYPE, doc)))
    } catch {
      return null
    }
  },
  async refuses(listing) {
    const path = listing.names.find((name) => refusing.has(name))
    return path && `${path} is not part of the document`
  },
}

setPackageFormats(async () => ({ [GLADDOC_MIMETYPE]: async () => docFormat }))
