// SPDX-License-Identifier: Apache-2.0
/**
 * A `.glad` package's first entries, read without decompression (docs/spec/editors/design.md,
 * The .glad file): its stored `mimetype` and the `kind` stored next (`.gladdoc` and `.gladsheet`
 * have the same stored `mimetype`). Small and with no
 * imports, so the shell reads a design's kind on its first load.
 */

/** the `mimetype` of a `.glad` package */
export const GLAD_MIMETYPE = 'application/vnd.gladoffice.design+zip'

/** the `mimetype` of a `.gladdoc` package (docs/spec/gladdoc.md) */
export const GLADDOC_MIMETYPE = 'application/vnd.gladoffice.document+zip'

/** the `mimetype` of a `.gladsheet` package (docs/spec/gladsheet.md) */
export const GLADSHEET_MIMETYPE = 'application/vnd.gladoffice.spreadsheet+zip'

/** the `mimetype` of a `.gladaudio` package (docs/format/gladaudio.md) */
export const GLADAUDIO_MIMETYPE = 'application/vnd.gladoffice.audio+zip'

/** the `mimetype` of a `.gladimage` package (docs/spec/gladimage.md) */
export const GLADIMAGE_MIMETYPE = 'application/vnd.gladoffice.image+zip'

/** The packages whose folder form opens (docs/spec/gladdoc.md, Folder form). */
export const FOLDER_PACKAGES = [
  GLADDOC_MIMETYPE,
  GLADSHEET_MIMETYPE,
  GLAD_MIMETYPE,
  GLADAUDIO_MIMETYPE,
  GLADIMAGE_MIMETYPE,
]

const u16 = (b: Uint8Array, at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8)
const u32 = (b: Uint8Array, at: number) => (u16(b, at) | (u16(b, at + 2) << 16)) >>> 0

/** a stored entry at `at` named `name`, its sizes in its local header: its text, else undefined */
function stored(b: Uint8Array, at: number, name: string): string | undefined {
  const decode = (from: number, length: number) =>
    new TextDecoder().decode(b.subarray(from, from + length))
  if (u32(b, at) !== 0x04034b50 || u16(b, at + 6) & 8 || u16(b, at + 8) !== 0) return
  if (u16(b, at + 28) !== 0 || decode(at + 30, u16(b, at + 26)) !== name) return
  // no package's first entries are larger than 4 KiB: a larger claim is not decoded
  const size = u32(b, at + 18)
  if (size > 4096) return
  return decode(at + 30 + name.length, size)
}

/** The text of a ZIP's first entry when it is a stored `mimetype` (`.glad`, `.gladdoc`, `.gladsheet`, EPUB). */
export const storedMimetype = (bytes: Uint8Array): string | undefined =>
  stored(bytes, 0, 'mimetype')

/** A `.glad` package: a ZIP whose first entry is the stored `mimetype` of a design. */
export const isGladPackage = (bytes: Uint8Array): boolean => storedMimetype(bytes) === GLAD_MIMETYPE

/** A `.gladdoc` package: a ZIP whose first entry is the stored `mimetype` of a document. */
export const isGladdocPackage = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADDOC_MIMETYPE

/** A `.gladsheet` package: a ZIP whose first entry is the stored `mimetype` of a spreadsheet. */
export const isGladsheetPackage = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADSHEET_MIMETYPE

/** A `.gladaudio` package: a ZIP whose first entry is the stored `mimetype` of an audio project. */
export const isGladaudioPackage = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADAUDIO_MIMETYPE

/** A `.gladimage` package: a ZIP whose first entry is the stored `mimetype` of a layered picture. */
export const isGladimagePackage = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADIMAGE_MIMETYPE

/** The kind a `.glad` package names in its stored `kind` entry, right after `mimetype`. */
export function gladPackageKind(bytes: Uint8Array): string | undefined {
  if (!isGladPackage(bytes)) return undefined
  const kind = stored(bytes, 38 + u32(bytes, 18), 'kind')
  return kind && /^[a-z]{1,16}$/.test(kind) ? kind : undefined
}
