// SPDX-License-Identifier: Apache-2.0
/**
 * What each package's reader reads (docs/spec/gladdoc.md, Ownership), in one copy: the
 * entries the gladdoc, gladsheet and `.glad` checkers do not warn `unknown-entry` about. What
 * a folder save may remove is not a name pattern: it is what the folder's previous package
 * lists, and its own format says that (`PackageFormat`, from the shell's one table of them,
 * `setPackageFormats`). No imports but the media types, so a checker loads nothing more with it.
 */
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from './zip-head'

/** A package's limits: entry count, bytes of one entry, bytes in all (zip-gate's shape). */
export interface FolderLimits {
  maxParts: number
  maxPartBytes: number
  maxTotalBytes: number
}

/**
 * The limits each package is read again within, by its media type (docs/spec/quality.md,
 * Malformed files): a `.gladdoc` and a `.gladsheet` are opened as their ZIP form, within the
 * codec's (zip-gate's `DEFAULT_ZIP_LIMITS`; a test keeps them equal), a `.glad` within the
 * folder reader's. A folder save checks the folder as it will be against them, by the sizes
 * its listing gives, before it reads anything.
 */
export const FOLDER_LIMITS: Readonly<Record<string, FolderLimits>> = {
  [GLADDOC_MIMETYPE]: {
    maxParts: 10_000,
    maxPartBytes: 256 * 1024 ** 2,
    maxTotalBytes: 512 * 1024 ** 2,
  },
  [GLADSHEET_MIMETYPE]: {
    maxParts: 10_000,
    maxPartBytes: 256 * 1024 ** 2,
    maxTotalBytes: 512 * 1024 ** 2,
  },
  [GLAD_MIMETYPE]: { maxParts: 20_000, maxPartBytes: 1024 ** 3, maxTotalBytes: 2 * 1024 ** 3 },
}

/** A medium: `media/<16 hex>.<ext>`, named by its bytes' hash, so the same name holds the same
 * bytes; a `.glad` reads one only when the document names it. */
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

/** What a listing holds at a path: a file, a folder, or `other` (a link, a special file, a
 * name that is not UTF-8), which no package folder may hold. */
export type ListedKind = 'file' | 'directory' | 'other'

/** One listed entry, or one a save will write (a file, and each folder it needs). */
export interface ListedName {
  path: string
  kind: ListedKind
}

/** Why a listing is no folder a package can be in (docs/spec/gladdoc.md, Names). */
export type NameProblem =
  | { reason: 'other'; path: string }
  | { reason: 'bom'; path: string }
  | { reason: 'separator'; path: string }
  | { reason: 'twins'; path: string; twin: string }

/** A name as a case-insensitive or normalising volume sees it (NFKC, then upper, then lower). */
export const foldName = (name: string) => name.normalize('NFKC').toUpperCase().toLowerCase()

/**
 * The one name rule of every listing, the app's and the CLI's, on open, save planning and the
 * save's own names alike (docs/spec/gladdoc.md, Names): a package folder holds only regular
 * files and folders with UTF-8 names (dot-entries apart, never listed here), so an `other` is
 * refused; a name that starts with U+FEFF is one a ZIP reader decodes without it; a name
 * whose NFKC form holds `/` or `\` reads as a path separator; two full paths
 * that fold alike are case twins (the same path twice is one entry). The first problem, or
 * none.
 */
export function classifyListing(entries: Iterable<ListedName>): NameProblem | undefined {
  const folded = new Map<string, string>()
  for (const { path, kind } of entries) {
    if (kind === 'other') return { reason: 'other', path }
    const leaf = path.slice(path.lastIndexOf('/') + 1)
    // a ZIP reader decodes a file name with the byte-order mark dropped: U+FEFF then `a`, and
    // `a`, would be one entry there
    if (leaf.charCodeAt(0) === 0xfeff) return { reason: 'bom', path }
    if (/[/\\]/.test(leaf.normalize('NFKC'))) return { reason: 'separator', path }
    const key = foldName(path)
    const twin = folded.get(key)
    if (twin !== undefined && twin !== path) return { reason: 'twins', path, twin }
    folded.set(key, path)
  }
  return undefined
}

/** A save's names as listed entries: each file and every folder it needs. */
export function namesOf(paths: Iterable<string>): ListedName[] {
  const out: ListedName[] = []
  for (const path of paths) {
    for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1))
      out.push({ path: path.slice(0, i), kind: 'directory' })
    out.push({ path, kind: 'file' })
  }
  return out
}

/**
 * A package folder as a save sees it: the paths of its files (from the save's one listing)
 * and a reader of one file's bytes, bounded, which a format calls only for the text it reads
 * (a manifest, a page, an index), never a medium.
 */
export interface PackageListing {
  names: readonly string[]
  read(path: string): Promise<Uint8Array>
  /** a file's size from the listing, else its metadata, never its bytes: checked before it
   * is read */
  size?(path: string): number | undefined | Promise<number | undefined>
}

/**
 * What a folder save asks the package's own format (docs/spec/gladdoc.md, Ownership):
 * `listedEntries`, the paths of the folder's previous entries its package references, read
 * with the format's own reader from its text alone (`gladdocListedEntries`,
 * `gladsheetListedEntries`, `gladListedEntries`; null when they are no package it reads: then
 * nothing is the package's; `PackageOverLimits` thrown when the files its reader reads are over
 * the package's limits by their listed sizes); `refuses`, why its structural checker would refuse the folder as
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

/** What a codec's format is made of (`checkedFormat`). */
export interface CodecFormat {
  mimetype: string
  /** the manifest its reader starts from (`document.json`, `workbook.json`) */
  manifest: string
  listedEntries: (entries: Map<string, Uint8Array>) => ReadonlySet<string> | null
  check: (entries: Map<string, Uint8Array>) => readonly CheckIssue[]
  /** an entry of text: read; any other is present with no bytes */
  isText: (path: string) => boolean
  /** entries the reader reads only when the rest names them (`.gladdoc` raw fragments,
   * `.gladsheet` sheet caches): `named` gives those it reads, from the entries read first */
  later?: { test: RegExp; named: (entries: Map<string, Uint8Array>) => Iterable<string> }
}

/**
 * The files a package's reader reads are over its limits by their listed sizes: it reads none
 * of them. `listedEntries` throws it, so a save takes the folder as owning nothing and an open
 * refuses it from the listing, never reading the folder whole.
 */
export class PackageOverLimits extends Error {
  /** the file that went over, or '' for the count */
  readonly path: string
  constructor(path: string, detail: string) {
    super(`the package is larger than its reader opens (${detail})`)
    this.path = path
  }
}

/**
 * A package's entries as every path counts them against its limit (open, save, convert, the
 * CLI and the platform alike): its files and the folders that hold them.
 */
export function entryCount(paths: Iterable<string>): number {
  const all = new Set<string>()
  for (const path of paths) {
    all.add(path)
    for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1))
      all.add(path.slice(0, i + 1))
  }
  return all.size
}

/**
 * `paths` within the package's limits by their listed sizes (a size the listing lacks: 0),
 * before any is read: their entries (`entryCount`), each file and the bytes in all; else
 * `PackageOverLimits`. Only the paths given count: a file beside the package never does.
 */
export async function assertWithin(
  listing: PackageListing,
  paths: readonly string[],
  mimetype: string,
) {
  const limits = FOLDER_LIMITS[mimetype]
  if (!limits) return
  let total = 0
  const over = (path: string, detail: string) => {
    throw new PackageOverLimits(path, detail)
  }
  if (entryCount(paths) > limits.maxParts) over('', `over ${limits.maxParts} entries`)
  for (const path of paths) {
    const size = (await listing.size?.(path)) ?? 0
    if (size > limits.maxPartBytes) over(path, `${path} is over ${limits.maxPartBytes} bytes`)
    if ((total += size) > limits.maxTotalBytes)
      over(path, `over ${limits.maxTotalBytes} bytes in all`)
  }
}

/**
 * The entries of a listing as a codec reads them: only those its reader reads, by the
 * manifest (`readerReads`; a file it does not read is no reference source of the check);
 * of them the text entries read, every other (a medium) present with no bytes, never read.
 * Before any is read but the manifest, they are held to the package's limits by their listed
 * sizes; an entry read only when named (`later`) and not named is not there at all.
 */
async function textEntries(
  listing: PackageListing,
  { mimetype, manifest, isText, later }: CodecFormat,
): Promise<Map<string, Uint8Array>> {
  if (listing.names.includes(manifest)) await assertWithin(listing, [manifest], mimetype)
  let json: object = {}
  if (listing.names.includes(manifest))
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(await listing.read(manifest)))
      if (parsed && typeof parsed === 'object') json = parsed
    } catch {
      // a manifest that does not parse names nothing; the check says why
    }
  const reads = readerReads(mimetype, json)
  const first = listing.names.filter((path) => reads(path) && !later?.test.test(path))
  // only what is read is held to the limits here: a medium, read never, is held to them only
  // once it is known to be the package's (by the open and the save, from the listing)
  const isRead = (path: string) => isText(path) && !GLAD_MEDIA.test(path)
  await assertWithin(listing, first.filter(isRead), mimetype)
  const entries = new Map<string, Uint8Array>()
  const read = async (path: string) =>
    entries.set(path, isRead(path) ? await listing.read(path) : NO_BYTES)
  for (const path of first) await read(path)
  if (!later) return entries
  let named: Set<string>
  try {
    named = new Set(later.named(entries))
  } catch {
    // the rest does not read: it names nothing, and its check says why
    return entries
  }
  const more = listing.names.filter((path) => later.test.test(path) && named.has(path))
  await assertWithin(listing, [...first, ...more].filter(isRead), mimetype)
  for (const path of more) await read(path)
  return entries
}

/** An issue a package's checker reports. */
interface CheckIssue {
  severity: string
  code?: string
  path?: string
  message: string
}

/** A medium's hash error: a well-formed name whose bytes the save never read. */
const unreadHash = (issue: CheckIssue) =>
  issue.code === 'media' && !!issue.path && GLAD_MEDIA.test(issue.path)

/**
 * A format from its listing function and its structural checker, over the entries its reader
 * reads (`textEntries`): the folder as a save leaves it is refused with the checker's first
 * error (or the error it throws). A medium is never read, so a well-formed medium's hash is
 * not the save's to check; a malformed medium name still refuses it.
 */
export function checkedFormat(codec: CodecFormat): PackageFormat {
  return {
    // over its limits by the listed sizes: `PackageOverLimits`, thrown
    async listedEntries(listing) {
      return codec.listedEntries(await textEntries(listing, codec))
    },
    async refuses(listing) {
      try {
        const error = codec
          .check(await textEntries(listing, codec))
          .find((issue) => issue.severity === 'error' && !unreadHash(issue))
        return error && (error.path ? `${error.path}: ${error.message}` : error.message)
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    },
  }
}

/** A format, loaded when a save first asks for it. */
export type FormatLoader = () => Promise<PackageFormat>

let formats: Readonly<Record<string, FormatLoader>> = {}

/**
 * The shell's one table of the package formats by media type (apps/web/src/package-formats.ts),
 * each a lazy import of its codec's module: the shell writes every folder, so it, not an
 * editor's frame, says what a package lists.
 */
export function setPackageFormats(table: Readonly<Record<string, FormatLoader>>): void {
  formats = table
}

/** The format of a media type, loaded on first use; none for a media type the table lacks. */
export async function packageFormat(mimetype: string): Promise<PackageFormat | undefined> {
  return Object.hasOwn(formats, mimetype) ? formats[mimetype]!() : undefined
}
