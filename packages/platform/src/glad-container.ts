// SPDX-License-Identifier: Apache-2.0
/**
 * The container of a `.glad` package (docs/spec/editors/design.md, The .glad file and The
 * folder form): its entries in their order, the ZIP GladOffice writes of them, and the same
 * entries as the files of a folder. It knows nothing of `document.json`; the artboard's
 * glad-package.ts makes the entries of a document and reads a document from them.
 */
import { zipSync, type Zippable } from 'fflate'
import { GLAD_MIMETYPE, isGladPackage } from './zip-head'
import { unzipCapped } from './unzip-capped'

/** The entries of a package by name: `mimetype`, `kind`, `document.json`, `media/…`. */
export type GladEntries = Record<string, Uint8Array>

/** A media type, its extension (one each way, so a `data:` URL comes back exactly) and
 * whether the format is compressed already (stored, not deflated). */
export const GLAD_MEDIA: readonly (readonly [type: string, ext: string, stored: boolean])[] = [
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
const STORED = new Set(GLAD_MEDIA.filter(([, , stored]) => stored).map(([, ext]) => ext))

/** a media entry's name: the first 16 hex digits of its SHA-256 and its extension */
const MEDIA_ENTRY = /^media\/[0-9a-f]{16}\.[a-z0-9]{1,10}$/

/** every entry's date: fixed, so an unchanged document saves to the same bytes */
const MTIME = new Date(1980, 0, 1)

/** The limits a package is read within (docs/spec/quality.md, Malformed files). */
export const GLAD_LIMITS = { entry: 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }

/** An entry a package may hold; anything else is not written and is ignored when read. */
export const isGladEntry = (name: string): boolean =>
  name === 'mimetype' || name === 'kind' || name === 'document.json' || MEDIA_ENTRY.test(name)

/** The package's entries in their order: `mimetype`, `kind`, `document.json`, then the
 * media by name. */
export function gladEntryNames(entries: GladEntries): string[] {
  const fixed = ['mimetype', 'kind', 'document.json'].filter((name) => entries[name])
  const media = Object.keys(entries)
    .filter((name) => MEDIA_ENTRY.test(name))
    .sort()
  return [...fixed, ...media]
}

/** The ZIP GladOffice writes of these entries: the same entries give the same bytes. */
export function zipGlad(entries: GladEntries): Uint8Array {
  const files: Zippable = {}
  for (const name of gladEntryNames(entries)) {
    const ext = name.slice(name.lastIndexOf('.') + 1)
    const stored = name === 'mimetype' || name === 'kind' || (name !== 'document.json' && STORED.has(ext))
    files[name] = [entries[name]!, { level: stored ? 0 : 6 }]
  }
  return zipSync(files, { mtime: MTIME })
}

/** The entries of a `.glad` ZIP (only those a package may hold); throws the reason when the
 * bytes are not a package. */
export function unzipGlad(bytes: Uint8Array): GladEntries {
  if (!isGladPackage(bytes)) throw new Error('not a GladOffice package')
  let all: GladEntries
  try {
    all = unzipCapped(bytes, GLAD_LIMITS)
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'not a readable zip')
  }
  const entries: GladEntries = {}
  for (const name of gladEntryNames(all)) entries[name] = all[name]!
  return entries
}

/**
 * A folder as the folder form uses it: the names of the files in the folder itself (`''`)
 * or in its `media` folder (none when there is no such folder), and reading, writing and removing a
 * file by its path inside the folder (`document.json`, `media/…`). The desktop app, the
 * browser's directory handles and the command line each give one.
 */
export interface GladFolder {
  list(dir: '' | 'media'): Promise<string[]>
  read(path: string): Promise<Uint8Array>
  write(path: string, bytes: Uint8Array): Promise<void>
  remove(path: string): Promise<void>
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** The package entries a folder holds; other files are ignored. Throws when the folder's
 * `mimetype` file does not name a `.glad` package. A final newline (or CR LF) a person or a
 * checkout added to `mimetype` or `kind` is not part of the entry. */
export async function readGladFolder(folder: GladFolder): Promise<GladEntries> {
  const top = new Set(await folder.list(''))
  const trimmed = async (name: string) => text(await folder.read(name)).replace(/\r?\n$/, '')
  if (!top.has('mimetype') || (await trimmed('mimetype')) !== GLAD_MIMETYPE)
    throw new Error('not a GladOffice package folder (no mimetype file naming a .glad package)')
  const encode = (value: string) => new TextEncoder().encode(value)
  const entries: GladEntries = { mimetype: encode(GLAD_MIMETYPE) }
  if (top.has('kind')) entries.kind = encode(await trimmed('kind'))
  if (top.has('document.json')) entries['document.json'] = await folder.read('document.json')
  for (const name of await folder.list('media')) {
    const path = `media/${name}`
    if (MEDIA_ENTRY.test(path)) entries[path] = await folder.read(path)
  }
  return entries
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * Write a package's entries into a folder: only the files whose bytes change are written,
 * new media before `document.json` (so an interrupted save never leaves the document naming
 * a file that is not there), then `kind` and `mimetype`; last, the media files and the
 * `kind` the package no longer has are removed. Other files (`.git`, a README) are left.
 */
export async function writeGladFolder(folder: GladFolder, entries: GladEntries): Promise<void> {
  const top = new Set(await folder.list(''))
  const media = new Set(await folder.list('media'))
  const names = gladEntryNames(entries)
  const order = [
    ...names.filter((name) => name.startsWith('media/')),
    ...['document.json', 'kind', 'mimetype'].filter((name) => entries[name]),
  ]
  for (const name of order) {
    const exists = name.startsWith('media/') ? media.has(name.slice(6)) : top.has(name)
    // a media file is named by its hash: one that is there already holds these bytes
    if (exists && name.startsWith('media/')) continue
    if (exists && same(await folder.read(name), entries[name]!)) continue
    await folder.write(name, entries[name]!)
  }
  for (const name of media)
    if (MEDIA_ENTRY.test(`media/${name}`) && !entries[`media/${name}`])
      await folder.remove(`media/${name}`)
  if (top.has('kind') && !entries.kind) await folder.remove('kind')
}
