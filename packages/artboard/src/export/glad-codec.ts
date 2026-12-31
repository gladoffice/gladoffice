// SPDX-License-Identifier: Apache-2.0
/**
 * The `.glad` file (docs/spec/editors/design.md, The .glad file): a ZIP package with a
 * stored `mimetype` first, the document's `kind` (stored, when it has one), a deflated
 * `document.json` (gladoffice-file.ts) and every embedded file once under `media/`. The
 * model in memory keeps `data:` URLs; only the file boundary changes. Loaded when a file
 * is saved or opened, never with the editor.
 */
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { GLAD_MIMETYPE, isGladPackage } from '@gladoffice/platform/zip-head'
import {
  assertWithin,
  GLAD_MEDIA as MEDIA_PATH,
  listingOf,
  PACKAGE_ENTRY,
  type PackageFormat,
  type PackageListing,
} from '@gladoffice/platform/package-entries'
import { packPackage, unpackPackage, type PackageFiles } from '@gladoffice/platform/package-folder'
import type { ArtboardDocument } from '../types'
import { normalizeText } from '../text/runs'
import { forEachDocumentElement } from '../utils/pages'
import { GLADOFFICE_MIME } from './formats'
import { documentObject, parseGladModel } from './gladoffice-file'
import { dropStrays } from './glad-strict'
import { assemblePackage, nestApp, newNotes, packageJson, type GladReadNotes } from './glad-files'
import {
  gladDocumentForWorker,
  gladDocumentFromWorker,
  isOpaque,
  isPoster,
  opaqueElement,
  type OpaqueJson,
} from './glad-unknown'
import { GLAD_DOC_KINDS } from './glad-schema'
import { docFontsOf } from './glad-fonts'
import type { EmbedFace, FontEmbedSetting } from '@gladoffice/platform/font-embed'

/** A media type and its extension, one each way, so a `data:` URL comes back exactly
 * (`packPackage` stores the compressed ones and deflates the rest). */
const GLAD_MEDIA: readonly (readonly [type: string, ext: string])[] = [
  ['image/webp', 'webp'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
  ['image/svg+xml', 'svg'],
  ['audio/mpeg', 'mp3'],
  ['audio/mp4', 'm4a'],
  ['audio/aac', 'aac'],
  ['audio/ogg', 'ogg'],
  ['audio/opus', 'opus'],
  ['audio/flac', 'flac'],
  ['audio/webm', 'weba'],
  // the sound of an audio-only QuickTime file (media/import.ts); QuickTime's audio extension
  ['audio/quicktime', 'qta'],
  ['audio/wav', 'wav'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
  ['model/gltf-binary', 'glb'],
  ['font/ttf', 'ttf'],
  ['font/otf', 'otf'],
  ['application/vnd.gladoffice.music+json', 'gladmusic'],
  // a code element's script (docs/spec/code-layer.md, 1)
  ['text/javascript', 'js'],
]
const EXT_OF = new Map(GLAD_MEDIA.map(([type, ext]) => [type, ext]))
const TYPE_OF = new Map(GLAD_MEDIA.map(([type, ext]) => [ext, type]))

/** a whole string that is a base64 `data:` URL */
const DATA_URL = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/
/** the package's own entries besides its media (the reader refuses a page file not listed) */
const OWN = PACKAGE_ENTRY[GLAD_MIMETYPE]!

async function mediaName(bytes: Uint8Array, ext: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
  const hex = Array.from(digest.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
  return `media/${hex}.${ext}`
}

/** every string of a JSON value through `map` (keys stay), as a new value */
function mapStrings(
  value: unknown,
  map: (text: string) => string,
  unknownElement?: (el: OpaqueJson) => void,
): unknown {
  if (typeof value === 'string') return map(value)
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map, unknownElement))
  if (!value || typeof value !== 'object') return value
  if (isOpaque(value)) {
    unknownElement?.(value)
    const { poster } = value
    return typeof poster === 'string' && (isPoster(poster) || MEDIA_PATH.test(poster))
      ? { ...value, poster: map(poster) }
      : value
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, mapStrings(item, map, unknownElement)]),
  )
}

/** A `data:` URL's medium as the package holds it. */
interface PackedMedia {
  type: string
  name: string
  bytes: Uint8Array
}

/**
 * The media of one document's last write, by their base64: a recovery copy or save of a
 * document whose media did not change decodes, re-encodes and hashes none of them again
 * (docs/spec/editors/design.md, Media). Each write replaces its contents with the media of
 * the document it wrote, so it holds no bytes of a medium the document lost.
 */
export type GladMediaCache = Map<string, PackedMedia>

/** The medium of a data URL, or undefined when the URL stays inline. */
async function pack(url: string): Promise<{ base64: string; packed: PackedMedia } | undefined> {
  const match = DATA_URL.exec(url)
  const ext = match && EXT_OF.get(match[1]!)
  if (!ext) return undefined
  const bytes = fromBase64(match![2]!)
  // only a URL that comes back exactly leaves the JSON
  if (!bytes || toBase64(bytes) !== match![2]) return undefined
  return {
    base64: match![2]!,
    packed: { type: match![1]!, name: await mediaName(bytes, ext), bytes },
  }
}

/**
 * The document's JSON as the reader keeps it, so that a file opens as it was written: `notes`
 * learns what the reader would reset, and each unknown field, which is left out (the reader
 * refuses a file with one). A document it would still refuse is written as it is, with the
 * refusal in `notes`: a save never fails with the person's work only in the editor
 * (docs/spec/editors/design.md, Resets are named). A library picture's address, `asset:<file>`,
 * passes as a picture and stays: the command line finds the file when it opens the design
 * (docs/spec/ai.md, Template pictures).
 */
function readableObject(doc: ArtboardDocument, notes = newNotes()): Record<string, unknown> {
  const copyOf = (d: ArtboardDocument) => gladDocumentFromWorker(gladDocumentForWorker(d))
  try {
    const copy = copyOf(doc)
    // what the reader tidies in a text (a run's weight equal to its text's) is no loss to tell,
    // nor SVG's name for the flat cap, which some library templates have
    forEachDocumentElement(copy, (el) => {
      if (el.type === 'text') normalizeText(el)
      else if (el.type === 'shape' && (el.strokeCap as string) === 'butt') delete el.strokeCap
    })
    for (const page of copy.pages) for (const c of page.comments ?? []) delete c.readOnly
    const object = documentObject(copy)
    const resets = dropStrays(object).map((path) => `${path}: unknown field was dropped`)
    const picture = 'data:image/png;base64,'
    const checked = mapStrings(copyOf(object as never), (text) =>
      text.startsWith('asset:') ? picture + text : text,
    )
    const read = documentObject(parseGladModel(checked, { notes: { resets } }))
    notes.resets?.push(...resets)
    if (!resets.length) return object
    return mapStrings(read, (text) =>
      text.startsWith(`${picture}asset:`) ? text.slice(picture.length) : text,
    ) as Record<string, unknown>
  } catch (error) {
    notes.resets?.push(error instanceof Error ? error.message : String(error))
    return documentObject(doc)
  }
}

/** The entries of the document's package: `mimetype`, `kind` when it has one, its
 * `document.json` and every embedded file once under `media/`. `cache` (one per document)
 * spares unchanged media; `notes` learns what the file cannot hold (`readableObject`). */
export async function gladEntries(
  doc: ArtboardDocument,
  cache?: GladMediaCache,
  notes?: GladReadNotes,
): Promise<PackageFiles> {
  const encode = (text: string) => new TextEncoder().encode(text)
  const entries: PackageFiles = new Map([['mimetype', encode(GLADOFFICE_MIME)]])
  if (typeof doc.kind === 'string' && (GLAD_DOC_KINDS as readonly string[]).includes(doc.kind))
    entries.set('kind', encode(doc.kind))
  const object = readableObject(doc, notes)
  const urls = new Set<string>()
  mapStrings(
    object,
    (text) => (text.startsWith('data:') && urls.add(text), text),
    (el) => {
      for (const [path, base64] of Object.entries(el[opaqueElement].media ?? {}))
        if (!entries.has(path)) entries.set(path, fromBase64(base64))
    },
  )
  // each data URL once; only a URL that comes back exactly leaves the JSON
  const paths = new Map<string, string>()
  const kept: GladMediaCache = new Map()
  for (const url of urls) {
    const match = DATA_URL.exec(url)
    const known = match ? cache?.get(match[2]!) : undefined
    const found =
      known && known.type === match![1] ? { base64: match![2]!, packed: known } : await pack(url)
    if (!found) continue
    const { base64, packed } = found
    kept.set(base64, packed)
    paths.set(url, packed.name)
    if (!entries.has(packed.name)) entries.set(packed.name, packed.bytes)
  }
  if (cache) {
    cache.clear()
    for (const [base64, packed] of kept) cache.set(base64, packed)
  }
  const json = paths.size ? mapStrings(object, (text) => paths.get(text) ?? text) : object
  for (const [path, text] of packageJson(nestApp(json as Record<string, unknown>)))
    entries.set(path, encode(text))
  return entries
}

/**
 * The package's JSON entries of a document, media left inline as `data:` URLs (which the
 * reader accepts): what a test or a tool writes without hashing, as laid-out text.
 */
export function gladJsonEntries(doc: ArtboardDocument): Map<string, string> {
  return packageJson(nestApp(documentObject(doc)))
}

/** The document as a `.glad` package; `cache` and `notes` as `gladEntries` takes them. */
export async function writeGlad(
  doc: ArtboardDocument,
  cache?: GladMediaCache,
  notes?: GladReadNotes,
): Promise<Uint8Array> {
  return packPackage(await gladEntries(doc, cache, notes))
}

/**
 * Read a document from a package's entries (a ZIP's or a folder's); throws "Not a valid
 * .glad design file: …" on anything malformed. `notes` (`newNotes()`) learns what the reader
 * reset, and whether the file is a newer minor's (which opens read-only).
 */
export async function readGladEntries(
  entries: PackageFiles,
  notes?: GladReadNotes,
): Promise<ArtboardDocument> {
  return (await readModel(entries, notes, true)).doc
}

/**
 * The reader itself: the design and the media paths it uses. `hashed` false is the folder
 * save's check (`gladStructure`): every step as on open but the media hashes, whose bytes it
 * never read.
 */
async function readModel(
  entries: PackageFiles,
  notes: GladReadNotes | undefined,
  hashed: boolean,
): Promise<{ doc: ArtboardDocument; used: Set<string> }> {
  const fail = (reason: string): never => {
    throw new Error(`Not a valid .glad design file: ${reason}`)
  }
  const decoder = new TextDecoder()
  const text = (path: string) => {
    const bytes = entries.get(path)
    return bytes && decoder.decode(bytes)
  }
  const found = notes ?? newNotes()
  const { doc, where } = assemblePackage(text, entries.keys(), fail, found)
  // a file is named by its hash: one whose bytes do not match was changed or swapped
  const used = new Set<string>()
  // one string per medium, however many elements use it (a shared background on every page)
  const base64 = new Map<string, string>()
  const dataUrls = new Map<string, string>()
  const fileAt = (value: string) => {
    if (!MEDIA_PATH.test(value)) return undefined
    used.add(value)
    return entries.get(value)
  }
  const base64Of = (value: string, file: Uint8Array) => {
    let text = base64.get(value)
    if (text === undefined) base64.set(value, (text = toBase64(file)))
    return text
  }
  const inline = mapStrings(
    doc,
    (value) => {
      const file = fileAt(value)
      const type = file && TYPE_OF.get(value.slice(value.lastIndexOf('.') + 1))
      if (!type) return value
      let url = dataUrls.get(value)
      if (url === undefined)
        dataUrls.set(value, (url = `data:${type};base64,${base64Of(value, file)}`))
      return url
    },
    (el) => {
      const { poster: _poster, ...payload } = el[opaqueElement].original
      mapStrings(payload, (value) => {
        const file = fileAt(value)
        if (file) (el[opaqueElement].media ??= {})[value] = base64Of(value, file)
        return value
      })
    },
  )
  for (const path of hashed ? used : []) {
    const file = entries.get(path)
    if (file && (await mediaName(file, path.slice(path.lastIndexOf('.') + 1))) !== path)
      fail(`${path} does not match its contents`)
  }
  // what is not part of the package (a note, a media file nothing uses): a save leaves it out
  notes?.extra?.push(...[...entries.keys()].filter((path) => !used.has(path) && !OWN.test(path)))
  return { doc: parseGladModel(inline, { notes, where, newer: !!found.newer }), used }
}

/**
 * The paths of a `.glad` package's entries its design uses (docs/spec/gladdoc.md, Ownership):
 * the files a folder save may replace or remove, from the package's entries: its own entries
 * (the reader refuses a page it does not list) and the media its document names. Null unless
 * the mimetype is a `.glad`'s and its reader opens the design: then none is.
 */
export function gladListedEntries(old: PackageFiles): Promise<Set<string> | null> {
  return gladFolderFormat.listedEntries(listingOf(old)) as Promise<Set<string> | null>
}

/** the entries a design's structure is read from: its manifest and its pages */
const STRUCTURE = (path: string) => path === 'document.json' || /^pages\/[^/]+\.json$/.test(path)
const NO_BYTES = new Uint8Array()

/** The listing's entries, only its JSON read: held to the limits by the listed sizes first. */
async function structureOf(listing: PackageListing): Promise<PackageFiles> {
  await assertWithin(listing, listing.names.filter(STRUCTURE), GLAD_MIMETYPE)
  const entries: PackageFiles = new Map()
  for (const path of listing.names)
    entries.set(path, STRUCTURE(path) ? await listing.read(path) : NO_BYTES)
  return entries
}

/**
 * The design as the reader reads it, from its JSON alone: every check of the reader (the
 * assembly, which refuses a page file the list does not name; the manifest's format, schema
 * and fields; every element) but the media hashes, since no medium is read. Then the entries
 * the package holds by its own names and the media its JSON names. Throws as the reader does.
 */
async function gladStructure(entries: PackageFiles): Promise<Set<string>> {
  const { used } = await readModel(entries, newNotes(), false)
  return new Set([...entries.keys()].filter((path) => used.has(path) || OWN.test(path)))
}

/** What a folder save asks the `.glad` format (the shell's table, `setPackageFormats`), from
 * the design's JSON alone: what the previous design uses, and why the reader would refuse the
 * folder as the save leaves it (a page file the list does not name, a manifest it refuses). */
export const gladFolderFormat: PackageFormat = {
  async listedEntries(listing) {
    if (!listing.names.includes('mimetype') || !listing.names.includes('document.json')) return null
    await assertWithin(listing, ['mimetype'], GLAD_MIMETYPE)
    const mimetype = new TextDecoder().decode(await listing.read('mimetype')).trim()
    if (mimetype !== GLAD_MIMETYPE) return null
    return gladStructure(await structureOf(listing)).catch(() => null)
  },
  async refuses(listing) {
    try {
      await gladStructure(await structureOf(listing))
      return undefined
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  },
}

/** Read a `.glad` package; throws "Not a valid .glad design file: …" on anything malformed.
 * `prepare` may edit the unpacked entries before `readGladEntries` reads them with `notes`. */
export async function readGlad(
  bytes: Uint8Array,
  notes?: GladReadNotes,
  prepare?: (entries: PackageFiles) => void,
): Promise<ArtboardDocument> {
  const fail = (reason: string): never => {
    throw new Error(`Not a valid .glad design file: ${reason}`)
  }
  if (!isGladPackage(bytes)) fail('not a GladOffice package')
  let entries: PackageFiles = new Map()
  try {
    entries = unpackPackage(bytes)
  } catch (error) {
    fail(error instanceof Error ? error.message : 'not a readable zip')
  }
  prepare?.(entries)
  return readGladEntries(entries, notes)
}

/**
 * A `.glad` file with `setting` stored and `faces` as its embedded fonts (docs/spec/
 * font-embedding.md, 5; the CLI's `--embed-fonts`): every face it carried before is replaced.
 */
export async function embedGladFonts(
  bytes: Uint8Array,
  faces: readonly EmbedFace[],
  setting: FontEmbedSetting,
): Promise<Uint8Array> {
  const doc = await readGlad(bytes)
  return writeGlad({ ...doc, fonts: docFontsOf(setting, faces) })
}
