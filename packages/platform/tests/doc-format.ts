// SPDX-License-Identifier: Apache-2.0
// A stand-in for the `.gladdoc` format the Docs editor registers (docs/spec/gladdoc.md,
// Ownership), for the folder tests: its previous `document.json` must be an object with a
// `parts` list, as the real reader asks, and `refusing` says what its checker refuses.
import { readerReads, registerPackageFormat, type PackageFormat } from '../src/package-entries'
import { GLADDOC_MIMETYPE } from '../src/zip-head'

/** the paths the stand-in checker refuses in a folder as a save leaves it */
export const refusing = new Set<string>()

export const docFormat: PackageFormat = {
  listedEntries(old) {
    const manifest = old.get('document.json')
    try {
      const doc: unknown = manifest && JSON.parse(new TextDecoder().decode(manifest))
      if (!doc || typeof doc !== 'object' || !Array.isArray((doc as { parts?: unknown }).parts))
        return null
      const reads = readerReads(GLADDOC_MIMETYPE, doc)
      return new Set([...old.keys()].filter(reads))
    } catch {
      return null
    }
  },
  refuses(files) {
    const path = [...files.keys()].find((name) => refusing.has(name))
    return path && `${path} is not part of the document`
  },
}

registerPackageFormat(GLADDOC_MIMETYPE, docFormat)
