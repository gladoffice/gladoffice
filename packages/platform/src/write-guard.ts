// SPDX-License-Identifier: Apache-2.0
/**
 * The one check before any write over a file or folder (docs/format/gladaudio.md, Versions
 * and extensions): an audio project of a newer version is never written over, in any format
 * (a project, a WAV, a FLAC), by any path (Save, Save As, a folder's Save, the CLI and MCP).
 * Only the target's `project.json` is read: in a ZIP by its central directory, never the
 * whole file. A target that is not there passes; one that is there but cannot be read back
 * to learn its version is refused, never passed in silence.
 */
import { AUDIO_PACKAGE_LIMITS, isNewerVersion, versionOf } from './audio-package'
import { PlatformError } from './errors'
import { inflateWithin } from './unzip-capped'
import { GLADAUDIO_MIMETYPE, storedMimetype } from './zip-head'

/** a folder as the check reads it (package-folder's PackageDirectory, or the CLI's) */
export interface GuardedFolder {
  list(): Promise<{ name: string; kind: 'file' | 'directory'; size?: number }[]>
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
  | { kind: 'file'; name: string; open(): Promise<RangeReader | undefined> }
  | { kind: 'folder'; name: string; dir: GuardedFolder }

const newer = (target: WriteTarget) =>
  new PlatformError(
    `${target.name} was made by a newer GladOffice; save it ${target.kind === 'file' ? 'under another name' : 'in another folder'}.`,
    target.kind === 'file' ? 'newer-file' : 'newer-package',
    'Save file',
    { params: { name: target.name } },
  )

const unchecked = (target: WriteTarget, cause?: unknown) =>
  new PlatformError(
    `${target.name} could not be read to check that it is not a newer GladOffice project; save it under another name.`,
    'unchecked-target',
    'Save file',
    { params: { name: target.name }, ...(cause === undefined ? {} : { cause }) },
  )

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
  if (storedMimetype(head) !== GLADAUDIO_MIMETYPE) return
  judge(target, await zipEntryOf(file, 'project.json', AUDIO_PACKAGE_LIMITS.jsonBytes))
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
    const tail = await file.read(base, file.size)
    const t = view(tail)
    let eocd = -1
    for (let i = tail.length - 22; i >= 0 && eocd < 0; i--)
      if (t.getUint32(i, true) === 0x06054b50) eocd = i
    if (eocd < 0) return undefined
    const size = t.getUint32(eocd + 12, true)
    const offset = t.getUint32(eocd + 16, true)
    // the central directory of the most entries a project holds, at its longest names
    if (offset + size > file.size || size > AUDIO_PACKAGE_LIMITS.entries * 512) return undefined
    // the directory ends where its end record starts: nothing hides between them
    if (offset + size !== base + eocd) return undefined
    const dir = await file.read(offset, offset + size)
    const d = view(dir)
    let found: number | undefined
    let records = 0
    let i = 0
    for (; i + 46 <= dir.length; records++) {
      if (d.getUint32(i, true) !== 0x02014b50) return undefined
      const nameLength = d.getUint16(i + 28, true)
      if (new TextDecoder().decode(dir.subarray(i + 46, i + 46 + nameLength)) === name) {
        // a second one (a newer project.json appended): which one counts is not known
        if (found !== undefined) return undefined
        found = i
      }
      i += 46 + nameLength + d.getUint16(i + 30, true) + d.getUint16(i + 32, true)
    }
    // the records fill the recorded length exactly, as many as the directory counts: else a
    // record the length leaves out (an appended project.json) could hide
    if (i !== dir.length || records !== t.getUint16(eocd + 10, true)) return undefined
    if (found === undefined) return undefined
    const method = d.getUint16(found + 10, true)
    const csize = d.getUint32(found + 20, true)
    const usize = d.getUint32(found + 24, true)
    if (usize > max || csize > max || (method !== 0 && method !== 8)) return undefined
    const local = d.getUint32(found + 42, true)
    const head = view(await file.read(local, local + 30))
    if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) return undefined
    const start = local + 30 + head.getUint16(26, true) + head.getUint16(28, true)
    const data = await file.read(start, start + csize)
    if (method === 0) return data.length === usize ? data : undefined
    return inflateWithin(data, usize, name)
  } catch {
    return undefined
  }
}
