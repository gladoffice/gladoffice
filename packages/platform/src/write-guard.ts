// SPDX-License-Identifier: Apache-2.0
/**
 * The one check before any write over a file or folder (docs/format/gladaudio.md, Versions
 * and extensions): an audio project of a newer version is never written over, in any format
 * (a project, a WAV, a FLAC), by any path (Save, Save As, a folder's Save, the CLI and MCP).
 * Only the target's `project.json` is read: in a ZIP by its central directory, never the
 * whole file. A target that is not there passes; one that is there but cannot be read back
 * to learn its version is refused, never passed in silence.
 */
import { inflateSync } from 'fflate'
import { AUDIO_PACKAGE_LIMITS, GLADAUDIO_VERSION } from './audio-package'
import { PlatformError } from './errors'
import { sniffMagic } from './magic'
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

/** `project.json`'s schema and minor, or undefined when it is not JSON or names none */
export function versionOf(json: Uint8Array | undefined): [number, number] | undefined {
  if (!json) return undefined
  try {
    const { schema, minor = 0 } = JSON.parse(new TextDecoder().decode(json)) as {
      schema?: unknown
      minor?: unknown
    }
    return typeof schema === 'number' && typeof minor === 'number' ? [schema, minor] : undefined
  } catch {
    return undefined
  }
}

const isNewer = ([schema, minor]: [number, number]) =>
  schema > GLADAUDIO_VERSION[0] || (schema === GLADAUDIO_VERSION[0] && minor > GLADAUDIO_VERSION[1])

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
  if (isNewer(version)) throw newer(target)
}

/** an audio project, or a sound: what is written over an audio project in place */
const isAudioOutput = (bytes: Uint8Array) =>
  storedMimetype(bytes) === GLADAUDIO_MIMETYPE ||
  ['wav', 'flac', 'mp3', 'ogg', 'm4a', 'aac', 'opus', 'webm'].includes(sniffMagic(bytes)?.id ?? '')

/**
 * Refuse to write over `target` when it holds an audio project of a newer version, or holds
 * one whose version cannot be read. `bytes` is what is about to be written. A target that
 * cannot be read back at all (Android's saved documents) passes for a plain Save to the
 * tab's own document (`own`), checked when it was read or written, and for output other
 * than audio; a Save As or any other write of audio over it is refused.
 */
export async function assertWritableTarget(
  target: WriteTarget,
  bytes?: Uint8Array,
  { own = false }: { own?: boolean } = {},
): Promise<void> {
  if (target.kind === 'folder') return folderTarget(target)
  let file: RangeReader | undefined
  try {
    file = await target.open()
  } catch (error) {
    // a plain Save to the document the tab opened or last saved (Android's saved document,
    // which is never read back): its version was checked when it was read or written
    if (own || (bytes && !isAudioOutput(bytes))) return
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
    if (!file('mimetype')) return
    const type = new TextDecoder()
      .decode(await dir.read('mimetype', AUDIO_PACKAGE_LIMITS.mimetypeBytes))
      .trim()
    const project = file('project.json')
    if (type !== GLADAUDIO_MIMETYPE || !project) return
    // its size from the listing first, when the folder gives it (the desktop app's)
    if ((project.size ?? 0) <= AUDIO_PACKAGE_LIMITS.jsonBytes)
      json = await dir.read('project.json', AUDIO_PACKAGE_LIMITS.jsonBytes)
  } catch (error) {
    throw unchecked(target, error)
  }
  judge(target, json)
}

/**
 * A ZIP's entry `name`, read by its central directory without reading the rest; undefined
 * when it is not there, declares more than `max` bytes, or the ZIP is not a plain one.
 */
async function zipEntryOf(
  file: RangeReader,
  name: string,
  max: number,
): Promise<Uint8Array | undefined> {
  const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    const tail = await file.read(Math.max(0, file.size - 22 - 0xffff), file.size)
    const t = view(tail)
    let eocd = -1
    for (let i = tail.length - 22; i >= 0 && eocd < 0; i--)
      if (t.getUint32(i, true) === 0x06054b50) eocd = i
    if (eocd < 0) return undefined
    const size = t.getUint32(eocd + 12, true)
    const offset = t.getUint32(eocd + 16, true)
    // the central directory of the most entries a project holds, at its longest names
    if (offset + size > file.size || size > AUDIO_PACKAGE_LIMITS.entries * 512) return undefined
    const dir = await file.read(offset, offset + size)
    const d = view(dir)
    for (let i = 0; i + 46 <= dir.length;) {
      if (d.getUint32(i, true) !== 0x02014b50) return undefined
      const nameLength = d.getUint16(i + 28, true)
      if (new TextDecoder().decode(dir.subarray(i + 46, i + 46 + nameLength)) === name) {
        const method = d.getUint16(i + 10, true)
        const csize = d.getUint32(i + 20, true)
        const usize = d.getUint32(i + 24, true)
        if (usize > max || (method !== 0 && method !== 8)) return undefined
        const local = d.getUint32(i + 42, true)
        const head = view(await file.read(local, local + 30))
        if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) return undefined
        const start = local + 30 + head.getUint16(26, true) + head.getUint16(28, true)
        const data = await file.read(start, start + csize)
        return method === 0 ? data : inflateSync(data, { out: new Uint8Array(usize) })
      }
      i += 46 + nameLength + d.getUint16(i + 30, true) + d.getUint16(i + 32, true)
    }
  } catch {
    return undefined
  }
  return undefined
}
