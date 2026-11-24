// SPDX-License-Identifier: Apache-2.0
/**
 * The `.glad` file (docs/spec/editors/design.md, The .glad file): a ZIP package with a
 * stored `mimetype` first, the document's `kind` (stored, when it has one), a deflated
 * `document.json` (gladoffice-file.ts) and every embedded file once under `media/`. The
 * model in memory keeps `data:` URLs; only the file boundary changes. Loaded when a file
 * is saved or opened, never with the editor.
 */
import { zipSync, type Zippable } from 'fflate'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { isGladPackage } from '@gladoffice/platform/zip-head'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import type { ArtboardDocument } from '../types'
import { GLADOFFICE_MIME } from './formats'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { GLAD_DOC_KINDS } from './glad-schema'

/** A media type, its extension (one each way, so a `data:` URL comes back exactly) and
 * whether the format is compressed already (stored, not deflated). */
const MEDIA: readonly (readonly [type: string, ext: string, stored: boolean])[] = [
  ['image/webp', 'webp', true],
  ['image/jpeg', 'jpg', true],
  ['image/png', 'png', true],
  ['image/gif', 'gif', true],
  ['image/avif', 'avif', true],
  ['image/svg+xml', 'svg', false],
  ['audio/mpeg', 'mp3', true],
  ['audio/mp4', 'm4a', true],
  ['audio/aac', 'aac', true],
  ['audio/ogg', 'ogg', true],
  ['audio/opus', 'opus', true],
  ['audio/flac', 'flac', true],
  ['audio/webm', 'weba', true],
  ['audio/wav', 'wav', false],
  ['video/mp4', 'mp4', true],
  ['video/webm', 'webm', true],
  ['video/quicktime', 'mov', true],
  ['model/gltf-binary', 'glb', false],
  ['application/vnd.gladoffice.music+json', 'gladmusic', false],
]
const EXT_OF = new Map(MEDIA.map(([type, ext]) => [type, ext]))
const TYPE_OF = new Map(MEDIA.map(([type, ext]) => [ext, type]))
const STORED = new Set(MEDIA.filter(([, , stored]) => stored).map(([, ext]) => ext))

/** a whole JSON string that is a base64 `data:` URL (JSON never escapes these characters) */
const DATA_URL_STRING = /"data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})"/g
/** a whole JSON string that is a media path */
const MEDIA_STRING = /"(media\/[0-9a-f]{16}\.([a-z0-9]{1,10}))"/g

/** every entry's date: fixed, so an unchanged document saves to the same bytes */
const MTIME = new Date(1980, 0, 1)

const LIMITS = { entry: 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }

async function mediaName(bytes: Uint8Array, ext: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
  const hex = Array.from(digest.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
  return `media/${hex}.${ext}`
}

/** A `data:` URL's medium as the package holds it. */
interface PackedMedia {
  type: string
  /** the URL's base64, a string of its own (a match would keep the whole JSON alive) */
  base64: string
  name: string
  bytes: Uint8Array
  level: 0 | 6
}

/**
 * The media of one document's last write, by their base64: a recovery copy or save of a
 * document whose media did not change decodes, re-encodes and hashes none of them again
 * (docs/spec/editors/design.md, Media). Each write replaces its contents with the media of
 * the document it wrote, so it holds no bytes of a medium the document lost.
 */
export type GladMediaCache = Map<string, PackedMedia>

/** The medium of a data URL, or undefined when the URL stays inline. */
async function pack(type: string, base64: string): Promise<PackedMedia | undefined> {
  const ext = EXT_OF.get(type)
  if (!ext) return undefined
  const bytes = fromBase64(base64)
  const encoded = toBase64(bytes)
  // only a URL that comes back exactly leaves the JSON
  if (encoded !== base64) return undefined
  const level = STORED.has(ext) ? 0 : 6
  return { type, base64: encoded, name: await mediaName(bytes, ext), bytes, level }
}

/** The document as a `.glad` package; `cache` (one per document) spares unchanged media. */
export async function writeGlad(
  doc: ArtboardDocument,
  cache?: GladMediaCache,
): Promise<Uint8Array> {
  const json = serializeDoc(doc)
  const files: Zippable = {
    mimetype: [new TextEncoder().encode(GLADOFFICE_MIME), { level: 0 }],
  }
  if (typeof doc.kind === 'string' && (GLAD_DOC_KINDS as readonly string[]).includes(doc.kind))
    files.kind = [new TextEncoder().encode(doc.kind), { level: 0 }]
  // each data URL once: its path, or itself when it stays inline
  const paths = new Map<string, string>()
  const kept: GladMediaCache = new Map()
  const media: Zippable = {}
  for (const match of json.matchAll(DATA_URL_STRING)) {
    const [whole, type, base64] = match
    if (paths.has(whole)) continue
    const known = cache?.get(base64!)
    const packed = known?.type === type ? known : await pack(type!, base64!)
    if (!packed) {
      paths.set(whole, whole)
      continue
    }
    paths.set(whole, `"${packed.name}"`)
    kept.set(packed.base64, packed)
    media[packed.name] ??= [packed.bytes, { level: packed.level }]
  }
  if (cache) {
    cache.clear()
    for (const [base64, packed] of kept) cache.set(base64, packed)
  }
  const text = paths.size ? json.replace(DATA_URL_STRING, (whole) => paths.get(whole)!) : json
  files['document.json'] = [new TextEncoder().encode(text), { level: 6 }]
  Object.assign(files, media)
  return zipSync(files, { mtime: MTIME })
}

/** Read a `.glad` package; throws "Not a valid .glad design file: …" on anything malformed. */
export async function readGlad(bytes: Uint8Array): Promise<ArtboardDocument> {
  const fail = (reason: string): never => {
    throw new Error(`Not a valid .glad design file: ${reason}`)
  }
  if (!isGladPackage(bytes)) fail('not a GladOffice package')
  let entries: Record<string, Uint8Array> = {}
  try {
    entries = unzipCapped(bytes, LIMITS)
  } catch (error) {
    fail(error instanceof Error ? error.message : 'not a readable zip')
  }
  const document = entries['document.json']
  if (!document) fail('no document.json')
  const json = new TextDecoder().decode(document)
  // a file is named by its hash: one whose bytes do not match was changed or swapped
  for (const path of new Set(Array.from(json.matchAll(MEDIA_STRING), (m) => m[1]!))) {
    const file = entries[path]
    if (file && (await mediaName(file, path.slice(path.lastIndexOf('.') + 1))) !== path)
      fail(`${path} does not match its contents`)
  }
  const text = json.replace(MEDIA_STRING, (whole, path: string, ext: string) => {
    const file = entries[path]
    const type = TYPE_OF.get(ext)
    return file && type ? `"data:${type};base64,${toBase64(file)}"` : whole
  })
  return parseGladOfficeFile(text)
}
