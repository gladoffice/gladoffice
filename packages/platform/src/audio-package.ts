// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladaudio` package's own limits and paths (docs/format/gladaudio.md, The package,
 * Limits), held once for every reader: audio-core's, the platform's folder and ZIP reads, the
 * CLI's and the desktop app's. GladOffice owns only `mimetype`, `project.json` and
 * `media/<hash>.<ext>` of a project; a reader counts only the sounds `project.json` names.
 */
import { unzipSync } from 'fflate'
import { unzipCapped } from './unzip-capped'

/**
 * The project version this build writes: audio-core's GLADAUDIO_SCHEMA and GLADAUDIO_MINOR
 * (whose table imports nothing, for the site build), kept equal by a test
 */
export const GLADAUDIO_VERSION: readonly [schema: number, minor: number] = [1, 0]

export const AUDIO_PACKAGE_LIMITS = {
  entries: 20_000,
  /**
   * bytes of one entry: the whole package (a ZIP is one buffer for fflate and the browser), so
   * a 2 GiB 16-bit WAV, which decodes to 4 GiB of samples, fits; ZIP32-safe
   */
  entryBytes: 2 * 1024 ** 3,
  /** bytes of `mimetype`, `project.json` and the sounds it names, together */
  totalBytes: 2 * 1024 ** 3,
  jsonBytes: 64 * 1024 ** 2,
  /** bytes of `mimetype` a reader reads */
  mimetypeBytes: 4096,
} as const

/** a sound of a project, of any version: `media/<16 hex>.<extension>` */
export const AUDIO_MEDIA_PATH = /^media\/[0-9a-f]{16}\.[a-z0-9]{1,10}$/

/** a path GladOffice owns in an audio project; every other file is someone else's */
export const isOwnedAudioPath = (path: string): boolean =>
  path === 'mimetype' || path === 'project.json' || AUDIO_MEDIA_PATH.test(path)

/**
 * The sounds a `project.json` names (its sources' `file`), read leniently: what is not JSON,
 * or names no sound, names none (the strict reader says why).
 */
export function referencedMedia(json: Uint8Array | undefined): Set<string> {
  const files = new Set<string>()
  if (!json) return files
  try {
    const { sources } = JSON.parse(new TextDecoder().decode(json)) as { sources?: unknown }
    if (Array.isArray(sources))
      for (const source of sources) {
        const file = (source as { file?: unknown } | null)?.file
        if (typeof file === 'string' && AUDIO_MEDIA_PATH.test(file)) files.add(file)
      }
  } catch {
    // not JSON: no sound is read
  }
  return files
}

/**
 * The bytes a reader holds a project to (Limits): `mimetype`, `project.json` and the sounds
 * `project.json` names; the writer counts the same. Throws the sentence of the first limit
 * passed.
 */
export function checkAudioSizes(entries: Map<string, Uint8Array>): void {
  if (entries.size > AUDIO_PACKAGE_LIMITS.entries)
    throw new Error(`more than ${AUDIO_PACKAGE_LIMITS.entries} entries`)
  const json = entries.get('project.json')
  if (json && json.length > AUDIO_PACKAGE_LIMITS.jsonBytes)
    throw new Error('project.json is larger than 64 MiB')
  const counted = referencedMedia(json)
  let total = 0
  for (const [name, bytes] of entries) {
    if (bytes.length > AUDIO_PACKAGE_LIMITS.entryBytes)
      throw new Error(`${name}: larger than 2 GiB`)
    if (name === 'mimetype' || name === 'project.json' || counted.has(name)) total += bytes.length
  }
  if (total > AUDIO_PACKAGE_LIMITS.totalBytes) throw new Error('larger than 2 GiB in all')
}

/**
 * The entries of a project's ZIP form within the limits, before anything inflates: a name
 * twice (two `project.json`) is refused, `project.json` declaring more than 64 MiB too; the
 * stored sounds are views into `bytes`. Folders left out. Throws the sentence of the refusal.
 */
export function unzipAudioPackage(bytes: Uint8Array): Map<string, Uint8Array> {
  const names = new Set<string>()
  unzipSync(bytes, {
    filter: (file) => {
      if (names.has(file.name)) throw new Error(`${file.name}: the entry is there twice`)
      names.add(file.name)
      if (file.name === 'project.json' && file.originalSize > AUDIO_PACKAGE_LIMITS.jsonBytes)
        throw new Error('project.json declares more than 64 MiB')
      return false
    },
  })
  const raw = unzipCapped(
    bytes,
    {
      entry: AUDIO_PACKAGE_LIMITS.entryBytes,
      total: AUDIO_PACKAGE_LIMITS.totalBytes,
      count: AUDIO_PACKAGE_LIMITS.entries,
    },
    (name) => name.startsWith('media/'),
  )
  return new Map(Object.entries(raw).filter(([name]) => !name.endsWith('/')))
}
