// SPDX-License-Identifier: Apache-2.0
/**
 * The checks before any write over a file or folder. First (docs/format/gladaudio.md, Versions
 * and extensions): an audio project of a newer version is never written over, in any format
 * (a project, a WAV, a FLAC), by any path (Save, Save As, a folder's Save, the CLI and MCP).
 * Only the target's `project.json` is read: in a ZIP by its central directory, never the
 * whole file. A target that is not there passes; one that is there but cannot be read back
 * to learn its version is refused, never passed in silence. Then, for a Save, whether the
 * file is still as last read or written (docs/spec/shell.md, A file changed on disk).
 */
import {
  AUDIO_DIRECTORY_CAPS,
  AUDIO_PACKAGE_LIMITS,
  isNewerVersion,
  versionOf,
} from './audio-package'
import { PlatformError } from './errors'
import { sameBytes } from './same-bytes'
import { centralDirectoryOf, centralRecords, inflateWithin } from './unzip-capped'
import { GLADAUDIO_MIMETYPE, storedMimetype } from './zip-head'

/** a folder as the check reads it (package-folder's PackageDirectory, or the CLI's) */
export interface GuardedFolder {
  list(): Promise<{ name: string; kind: 'file' | 'directory' | 'other'; size?: number }[]>
  /** a file's bytes; refused, unread, when it is larger than `max` */
  read(name: string, max?: number): Promise<Uint8Array>
}

/** a file read by ranges, as large as it is, without reading it whole */
export interface RangeReader {
  readonly size: number
  read(from: number, to: number): Promise<Uint8Array>
}

export const blobReader = (blob: Blob): RangeReader => ({
  size: blob.size,
  read: async (from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer()),
})

export type WriteTarget =
  /** `open` gives undefined when the file is not there (a new file) */
  | {
      kind: 'file'
      name: string
      open(): Promise<RangeReader | undefined>
      /** a Save's: the only contents it may replace */
      expected?: readonly Uint8Array[] | undefined
    }
  | { kind: 'folder'; name: string; dir: GuardedFolder }

const newer = (target: WriteTarget) =>
  new PlatformError(
    `${target.name} was made by a newer GladOffice; save it ${target.kind === 'file' ? 'under another name' : 'in another folder'}.`,
    target.kind === 'file' ? 'newer-file' : 'newer-package',
    'Save file',
    { params: { name: target.name } },
  )

/**
 * `cause` itself, or what it says when the drive or folder of `name` is not there or has no room
 * (browser storage throws the same QuotaExceededError when it is full itself).
 */
export function diskFault(name: string, cause: unknown): unknown {
  const fault = (cause as { name?: unknown } | null)?.name
  if (fault === 'NotFoundError')
    return new PlatformError(
      `The drive or folder of ${name} cannot be found.`,
      'folder-missing',
      'Save file',
      { cause },
    )
  if (fault === 'QuotaExceededError')
    return new PlatformError(
      `There is not enough space on the disk for ${name}.`,
      'disk-full',
      'Save file',
      { cause },
    )
  return cause
}

const unchecked = (target: WriteTarget, cause?: unknown) => {
  const known = diskFault(target.name, cause)
  if ((known as { code?: unknown } | undefined)?.code === 'folder-missing') return known
  return new PlatformError(
    `${target.name} could not be read to check that it is not a newer GladOffice project; save it under another name.`,
    'unchecked-target',
    'Save file',
    { params: { name: target.name }, ...(cause === undefined ? {} : { cause }) },
  )
}

export const changedOnDisk = (name: string) =>
  new PlatformError(
    `${name} was changed on disk by another program since it was opened here. Nothing was written; save it under another name.`,
    'changed-on-disk',
    'Save file',
    { params: { name } },
  )

const COMPARED_BYTES = 4 << 20

/**
 * Whether the file holds these bytes: by its size, then its content in pieces, so a large file
 * is neither held twice nor compared in one long task. Never by its date, which a sync changes,
 * a copy keeps and the desktop app's handles do not tell.
 */
async function holds(file: RangeReader, bytes: Uint8Array): Promise<boolean> {
  if (file.size !== bytes.byteLength) return false
  for (let at = 0; at < file.size; at += COMPARED_BYTES) {
    const to = Math.min(at + COMPARED_BYTES, file.size)
    if (!sameBytes(await file.read(at, to), bytes.subarray(at, to))) return false
  }
  return true
}

/** what the version of `json` says about writing over it */
function judge(target: WriteTarget, json: Uint8Array | undefined): void {
  const version = versionOf(json)
  if (!version) throw unchecked(target)
  if (isNewerVersion(version)) throw newer(target)
}

/**
 * Refuse to write over `target` when it holds an audio project of a newer version, or holds
 * one whose version cannot be read: a target that cannot be read back is refused (a platform
 * that never reads documents back opens nothing to check, platform.ts `openTarget`).
 */
export async function assertWritableTarget(target: WriteTarget): Promise<void> {
  if (target.kind === 'folder') return folderTarget(target)
  let file: RangeReader | undefined
  try {
    file = await target.open()
  } catch (error) {
    throw unchecked(target, error)
  }
  if (!file) return
  let head: Uint8Array
  try {
    head = await file.read(0, Math.min(file.size, 128))
  } catch (error) {
    throw unchecked(target, error)
  }
  if (storedMimetype(head) === GLADAUDIO_MIMETYPE)
    judge(target, await zipEntryOf(file, 'project.json', AUDIO_PACKAGE_LIMITS.jsonBytes))
  if (!target.expected) return
  for (const bytes of target.expected) if (await holds(file, bytes)) return
  throw changedOnDisk(target.name)
}

async function folderTarget(target: WriteTarget & { kind: 'folder' }): Promise<void> {
  const { dir } = target
  let json: Uint8Array | undefined
  try {
    const listed = await dir.list()
    const file = (name: string) => listed.find((e) => e.name === name && e.kind === 'file')
    const mimetype = file('mimetype')
    if (!mimetype) return
    // larger than any package's, from the listing: not read (the desktop app sends it whole)
    if ((mimetype.size ?? 0) > AUDIO_PACKAGE_LIMITS.mimetypeBytes)
      throw new Error('mimetype is larger than a package has')
    const type = new TextDecoder()
      .decode(await dir.read('mimetype', AUDIO_PACKAGE_LIMITS.mimetypeBytes))
      .trim()
    if (type !== GLADAUDIO_MIMETYPE) return
    // an audio folder without its project.json (a sync cut short) cannot be checked
    const project = file('project.json')
    // its size from the listing first, when the folder gives it (the desktop app's)
    if (project && (project.size ?? 0) <= AUDIO_PACKAGE_LIMITS.jsonBytes)
      json = await dir.read('project.json', AUDIO_PACKAGE_LIMITS.jsonBytes)
  } catch (error) {
    throw unchecked(target, error)
  }
  judge(target, json)
}

/**
 * A ZIP's entry `name`, read by its central directory without reading the rest; undefined
 * when it is not there, is there twice, declares more than `max` bytes (compressed or not),
 * or the ZIP is not a plain one.
 */
async function zipEntryOf(
  file: RangeReader,
  name: string,
  max: number,
): Promise<Uint8Array | undefined> {
  const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    const base = Math.max(0, file.size - 22 - 0xffff)
    // the same count, length and end checks as the project reader, before a name is read
    const { start, length, count } = centralDirectoryOf(
      await file.read(base, file.size),
      base,
      AUDIO_DIRECTORY_CAPS,
    )
    const records = centralRecords(await file.read(start, start + length), count)
    const found = records.filter((record) => record.name === name)
    // none, or a second one (a newer project.json appended): which one counts is not known
    if (found.length !== 1) return undefined
    const { method, csize, size: usize, local } = found[0]!
    if (usize > max || csize > max || (method !== 0 && method !== 8)) return undefined
    const head = view(await file.read(local, local + 30))
    if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) return undefined
    const at = local + 30 + head.getUint16(26, true) + head.getUint16(28, true)
    const data = await file.read(at, at + csize)
    if (method === 0) return data.length === usize ? data : undefined
    return inflateWithin(data, usize, name)
  } catch {
    return undefined
  }
}
