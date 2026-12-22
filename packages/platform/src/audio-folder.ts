// SPDX-License-Identifier: Apache-2.0
/**
 * An audio project's folder form (docs/format/gladaudio.md, The package): GladOffice owns
 * only `mimetype`, `project.json` and `media/<hash>.<ext>`, and reads, writes, replaces and
 * removes nothing else. The package-folder code (`package-folder.ts`) sends an audio project
 * here; its line-end rule comes in as `keep`, so the two modules form no cycle.
 */
import { AUDIO_MEDIA_PATH, AUDIO_PACKAGE_LIMITS, referencedMedia } from './audio-package'
import { PlatformError } from './errors'
import type { PackageDirectory, PackageFiles } from './package-folder'

/** a folder's listing limit: room for the dot-files beside a full project */
const LISTED = AUDIO_PACKAGE_LIMITS.entries + 64

const largerThan = (name: string, max: number) =>
  new Error(`${name} is larger than the ${max} bytes a document may hold`)

/** a file of a folder, its size checked from the listing when there is one, then read */
async function readSized(
  folder: PackageDirectory,
  entry: { name: string; size?: number },
  path: string,
  max: number,
): Promise<Uint8Array> {
  if (entry.size !== undefined && entry.size > max) throw largerThan(path, max)
  return folder.read(entry.name, max)
}

/**
 * An audio project's folder: only what GladOffice owns, `mimetype`, `project.json` and the
 * sounds under `media/` that `project.json` names, each held to the limits by its listed size
 * before it is read. Every other file (a note, a sound a save cut short left behind) is never
 * read; a link is never one of them. The entries in the order they were read.
 */
export async function readAudioFolder(dir: PackageDirectory): Promise<PackageFiles> {
  const L = AUDIO_PACKAGE_LIMITS
  const files: PackageFiles = new Map()
  const top = await dir.list(LISTED)
  const at = (name: string, kind: 'file' | 'directory') =>
    top.find((e) => e.name === name && e.kind === kind)
  let total = 0
  const take = async (
    folder: PackageDirectory,
    entry: { name: string; size?: number },
    path: string,
    max: number,
  ) => {
    const bytes = await readSized(folder, entry, path, Math.min(max, L.totalBytes - total))
    total += bytes.length
    files.set(path, bytes)
  }
  const mimetype = at('mimetype', 'file')
  if (mimetype) await take(dir, mimetype, 'mimetype', L.mimetypeBytes)
  const json = at('project.json', 'file')
  if (json) await take(dir, json, 'project.json', L.jsonBytes)
  const wanted = referencedMedia(files.get('project.json'))
  if (!wanted.size || !at('media', 'directory')) return files
  const media = await dir.directory('media')
  for (const entry of await media.list(LISTED)) {
    const path = `media/${entry.name}`
    if (entry.kind !== 'file' || !wanted.has(path)) continue
    if (files.size >= L.entries) throw new Error(`more than ${L.entries} files`)
    await take(media, entry, path, L.entryBytes)
  }
  return files
}

/** a file's size: the listing's, or asked (a browser's listing gives none) */
const listedSizeOf = async (dir: PackageDirectory, entry: { name: string; size?: number }) =>
  entry.size ?? (await dir.size?.(entry.name))

const notOurs = (dir: PackageDirectory, name: string) =>
  new PlatformError(
    `${name} in ${dir.name} is not what an audio project keeps there; nothing was written.`,
    'not-a-package',
    'Save file',
    { params: { name: dir.name } },
  )

/**
 * An audio project into its folder: writes, replaces and removes only what GladOffice owns,
 * never a folder, and never through a link or anything else that is not a regular file (or
 * the `media` folder) where one of them goes. The sounds first (one already there by its hash
 * name is the same sound, not read again), `project.json` last, so a save cut short leaves
 * the previous one whole; then the owned sounds the project no longer names go, each still a
 * regular file. `keep`: what to write over a text file's old bytes, or undefined when nothing
 * (`keepLineEnds`). Returns the owned entries as the folder holds them now, unsorted.
 */
export async function writeAudioEntries(
  dir: PackageDirectory,
  files: PackageFiles,
  keep: (name: string, old: Uint8Array, bytes: Uint8Array) => Uint8Array | undefined,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  const written: string[] = []
  const removed: string[] = []
  const entries: PackageFiles = new Map()
  const top = new Map((await dir.list(LISTED)).map((e) => [e.name, e]))
  const sounds = [...files].filter(([path]) => AUDIO_MEDIA_PATH.test(path))
  const mediaThere = top.get('media')
  if (mediaThere && mediaThere.kind !== 'directory') throw notOurs(dir, 'media')
  const hasMedia = sounds.length > 0 || mediaThere?.kind === 'directory'
  const media = hasMedia ? await dir.directory('media', true) : undefined
  const there = new Map(media ? (await media.list(LISTED)).map((e) => [e.name, e]) : [])
  for (const [path, bytes] of sounds) {
    const name = path.slice('media/'.length)
    const old = there.get(name)
    if (old && old.kind !== 'file') throw notOurs(dir, path)
    entries.set(path, bytes)
    // one there by its hash name at the size it should be is the same sound; one a failed
    // write left short, or of a size not known, is written again
    if (old && (await listedSizeOf(media!, old)) === bytes.length) continue
    await media!.write(name, bytes)
    written.push(path)
  }
  // every sound written is there whole before project.json names it
  if (written.length) {
    const now = new Map((await media!.list(LISTED)).map((e) => [e.name, e]))
    for (const path of written) {
      const entry = now.get(path.slice('media/'.length))
      if (
        !entry ||
        entry.kind !== 'file' ||
        (await listedSizeOf(media!, entry)) !== files.get(path)!.length
      )
        throw new PlatformError(
          `${path} in "${dir.name}" was not written whole; project.json was not written.`,
          'io-error',
          'Save file',
          { params: { detail: `${path} was not written whole` } },
        )
    }
  }
  for (const name of ['mimetype', 'project.json']) {
    const bytes = files.get(name)
    if (!bytes) continue
    const old = top.get(name)
    if (old && old.kind !== 'file') throw notOurs(dir, name)
    const before = old ? await dir.read(name, AUDIO_PACKAGE_LIMITS.jsonBytes) : undefined
    const out = before ? keep(name, before, bytes) : bytes
    entries.set(name, out ?? before!)
    if (!out) continue
    await dir.write(name, out)
    written.push(name)
  }
  for (const [name, entry] of there) {
    const path = `media/${name}`
    if (entry.kind !== 'file' || !AUDIO_MEDIA_PATH.test(path) || files.has(path)) continue
    await media!.remove(name, 'file')
    removed.push(path)
  }
  return { written, removed, entries }
}
