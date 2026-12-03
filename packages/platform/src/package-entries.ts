// SPDX-License-Identifier: Apache-2.0
/**
 * What each package's reader reads (docs/spec/gladdoc.md, Ownership), in one copy: the
 * entries the gladdoc, gladsheet and `.glad` checkers do not warn `unknown-entry` about. What
 * a folder save may remove is not a name pattern: it is what the folder's previous package
 * lists, and its own format says that (`PackageFormat`, registered by the code that reads the
 * package). No imports but the media types, so a checker loads nothing more with it.
 */
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from './zip-head'

/** A `.glad` medium: `media/<16 hex>.<ext>`, read only when the document names it. */
export const GLAD_MEDIA = /^media\/[0-9a-f]{16}\.[a-z0-9]{1,10}$/

/** Each package's fixed entries by its media type; `.gladdoc` parts and `.glad` media apart. */
export const PACKAGE_ENTRY: Readonly<Record<string, RegExp>> = {
  [GLADDOC_MIMETYPE]:
    /^(?:mimetype|document\.json|rels\.txt|raw\/[0-9a-f]{16}\.xml)$|^(?:parts|media)\//,
  [GLADSHEET_MIMETYPE]:
    /^(?:mimetype|workbook\.json|names\.txt|media\.txt|sheets\/[a-km-z2-9]{6}\.gst|styles\/[0-9a-f]{6,64}\.txt|cache\/[a-km-z2-9]{6}\.tsv)$|^(?:marks|parts|media)\//,
  [GLAD_MIMETYPE]: /^(?:mimetype|kind|document\.json|pages\/[^/]+\.json)$/,
}

/**
 * The entries a package's reader reads, given its read manifest: the fixed ones, a
 * `.gladdoc`'s parts (each its `file`, the `.gdt` files of its `dir`, the `.xml` files of its
 * `entities`) and any `.glad` medium name. Nothing for another media type.
 */
export function readerReads(mimetype: string, manifest: object): (path: string) => boolean {
  const own = PACKAGE_ENTRY[mimetype]
  if (!own) return () => false
  const listed = mimetype === GLADDOC_MIMETYPE ? (manifest as { parts?: unknown }).parts : []
  const parts = (Array.isArray(listed) ? listed : []).filter(
    (part): part is { file?: unknown; dir?: unknown; entities?: unknown } =>
      typeof part === 'object' && part !== null,
  )
  const below = (folder: unknown, path: string, ext: string) =>
    typeof folder === 'string' && path.startsWith(`${folder}/`) && path.endsWith(ext)
  const media = mimetype === GLAD_MIMETYPE
  return (path) =>
    own.test(path) ||
    (media && GLAD_MEDIA.test(path)) ||
    parts.some(
      (part) =>
        part.file === path || below(part.dir, path, '.gdt') || below(part.entities, path, '.xml'),
    )
}

/**
 * A package folder as a save sees it: the paths of its files (from the save's one listing)
 * and a reader of one file's bytes, bounded, which a format calls only for the text it reads
 * (a manifest, a page, an index), never a medium.
 */
export interface PackageListing {
  names: readonly string[]
  read(path: string): Promise<Uint8Array>
}

/**
 * What a folder save asks the package's own format (docs/spec/gladdoc.md, Ownership):
 * `listedEntries`, the paths of the folder's previous entries its package references, read
 * with the format's own reader from its text alone (`gladdocListedEntries`,
 * `gladsheetListedEntries`, `gladListedEntries`; null when they are no package it reads: then
 * nothing is the package's); `refuses`, why its structural checker would refuse the folder as
 * the save leaves it (undefined when it opens).
 */
export interface PackageFormat {
  listedEntries(listing: PackageListing): Promise<ReadonlySet<string> | null>
  refuses(listing: PackageListing): Promise<string | undefined>
}

const NO_BYTES = new Uint8Array()

/** A package's entries already in memory (the CLI's unpacked ones) as a listing. */
export const listingOf = (entries: ReadonlyMap<string, Uint8Array>): PackageListing => ({
  names: [...entries.keys()],
  read: async (path) => entries.get(path) ?? NO_BYTES,
})

/**
 * The entries of a listing as a codec reads them: every name, the text entries (`isText`)
 * read, every other entry (a medium) present with no bytes, never read.
 */
export async function textEntries(
  listing: PackageListing,
  isText: (path: string) => boolean,
): Promise<Map<string, Uint8Array>> {
  const entries = new Map<string, Uint8Array>()
  for (const path of listing.names)
    entries.set(path, isText(path) ? await listing.read(path) : NO_BYTES)
  return entries
}

/** An issue a package's checker reports. */
interface CheckIssue {
  severity: string
  code?: string
  path?: string
  message: string
}

/**
 * A format from its listing function and its structural checker, over the text entries
 * (`isText`): the folder as a save leaves it is refused with the checker's first error (or
 * the error it throws). A medium is never read, so the checker's `media` hash errors are not
 * the save's to find.
 */
export function checkedFormat(
  listedEntries: (entries: Map<string, Uint8Array>) => ReadonlySet<string> | null,
  check: (entries: Map<string, Uint8Array>) => readonly CheckIssue[],
  isText: (path: string) => boolean,
): PackageFormat {
  return {
    async listedEntries(listing) {
      return listedEntries(await textEntries(listing, isText))
    },
    async refuses(listing) {
      try {
        const error = check(await textEntries(listing, isText)).find(
          (issue) => issue.severity === 'error' && issue.code !== 'media',
        )
        return error && (error.path ? `${error.path}: ${error.message}` : error.message)
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    },
  }
}

const formats = new Map<string, PackageFormat>()

/** The format of a package's media type, registered by the code that reads it (an editor's
 * codec module), before any folder of it is saved. */
export function registerPackageFormat(mimetype: string, format: PackageFormat): void {
  formats.set(mimetype, format)
}

/** The registered format of a media type: without one, a folder save removes nothing. */
export const packageFormat = (mimetype: string): PackageFormat | undefined => formats.get(mimetype)
