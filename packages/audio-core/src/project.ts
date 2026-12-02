// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladaudio` project (docs/format/gladaudio.md): a ZIP, or a folder with the same
 * entries, of a stored `mimetype`, `project.json` and every sound a clip plays under
 * `media/`, kept as the bytes it came as. `readProject` checks a package without decoding a
 * sound; `decodeProject` makes the editor's document of it; `writeProject` gives the entries
 * of a document, `packProject` their ZIP form. DOM-free and loaded on use.
 */
import { zipSync, type Zippable } from 'fflate'
import { sha256Hex } from '@gladoffice/platform/sha256'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { GLADAUDIO_MIMETYPE, storedMimetype } from '@gladoffice/platform/zip-head'
import { assertZipInflatesWithinLimits } from '@gladoffice/zip-gate'
import { readFlac } from './flac-decode'
import { AudioDoc, isSilent, silentClips, type Channels, type Clip, type Track } from './model'
import { GLADAUDIO_SCHEMA, LIMITS, MEDIA_FILE, type MediaExt } from './project-fields'
import {
  parseProjectJson,
  ProjectError,
  projectJsonText,
  type ProjectClip,
  type ProjectExtensions,
  type ProjectJson,
  type ProjectMeta,
  type ProjectSource,
  type ProjectTrack,
} from './project-json'
import { extensionAgrees, headerFrames, mediaExtOf, renderSourceBytes } from './project-media'
import { remap, resampleTo } from './resample'
import { keepSourceMedia, sourceMediaOf, type SourceMedia } from './source-media'
import { readWav } from './wav'

export { ProjectError, type ProjectJson, type ProjectMeta } from './project-json'

/** a package's entries by their `/` path */
export type ProjectEntries = Map<string, Uint8Array>

export type ProjectWarningCode =
  | 'unused_source'
  | 'source_length'
  | 'unknown_entry'
  | 'clipping'
  | 'unknown_effect'

export interface ProjectWarning {
  code: ProjectWarningCode
  message: string
  /** the media entry it is about */
  file?: string
}

/** a package read and checked, its sounds not decoded */
export interface ProjectPackage {
  project: ProjectJson
  /** a newer minor: opens read-only until Save As (README, Versions and extensions) */
  newer: boolean
  media: ProjectEntries
  warnings: ProjectWarning[]
}

/** what a project keeps beside the editor's document */
export interface ProjectInfo {
  /** the depth a render of the mix takes by default */
  bits: 16 | 24
  name?: string
  meta?: ProjectMeta
  extensions?: ProjectExtensions
  /** the file's minor when it is newer than this version's: read-only until Save As */
  newer?: { schema: number; minor: number }
}

/** A ZIP whose first entry is the stored `mimetype` of an audio project. */
export const isProjectPackage = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADAUDIO_MIMETYPE

const fail = (detail: string): never => {
  throw new ProjectError(detail)
}

/** The entries of a project's ZIP form, within the limits, every entry's inflation metered. */
export async function unpackProject(bytes: Uint8Array): Promise<ProjectEntries> {
  if (!isProjectPackage(bytes)) fail('the first entry is not a stored mimetype of an audio project')
  const limits = {
    maxParts: LIMITS.entries,
    maxPartBytes: LIMITS.entryBytes,
    maxTotalBytes: LIMITS.totalBytes,
  }
  let raw: Record<string, Uint8Array> = {}
  try {
    await assertZipInflatesWithinLimits(bytes, limits)
    raw = unzipCapped(bytes, {
      entry: LIMITS.entryBytes,
      total: LIMITS.totalBytes,
      count: LIMITS.entries,
    })
  } catch (error) {
    fail((error as Error).message)
  }
  return new Map(Object.entries(raw).filter(([name]) => !name.endsWith('/')))
}

/** The entries checked (Validation): names, `project.json`, every source's bytes. */
export function readProjectEntries(entries: ProjectEntries): ProjectPackage {
  if (entries.size > LIMITS.entries) fail(`more than ${LIMITS.entries} entries`)
  const mimetype = entries.get('mimetype')
  if (!mimetype || new TextDecoder().decode(mimetype).trim() !== GLADAUDIO_MIMETYPE)
    fail(`mimetype: not ${GLADAUDIO_MIMETYPE}`)
  const media: ProjectEntries = new Map()
  let total = 0
  for (const [name, bytes] of entries) {
    total += bytes.length
    if (bytes.length > LIMITS.entryBytes) fail(`${name}: larger than 1 GiB`)
    if (name === 'mimetype' || name === 'project.json') continue
    if (!MEDIA_FILE.test(name)) fail(`${name}: not an entry of an audio project`)
    media.set(name, bytes)
  }
  if (total > LIMITS.totalBytes) fail('larger than 2 GiB in all')
  const json = entries.get('project.json')
  if (!json) fail('project.json is missing')
  if (json!.length > LIMITS.jsonBytes) fail('project.json is larger than 64 MiB')
  const text = new TextDecoder('utf-8', { fatal: false }).decode(json).replace(/\r\n/g, '\n')
  const { project, newer } = parseProjectJson(text)
  const warnings: ProjectWarning[] = []
  const played = new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.src)))
  for (const source of project.sources) {
    const bytes = media.get(source.file)
    if (!bytes) fail(`${source.file}: the entry is missing`)
    const [, hash, ext] = MEDIA_FILE.exec(source.file)!
    if (sha256Hex(bytes!).slice(0, 16) !== hash) fail(`${source.file} does not match its contents`)
    if (!extensionAgrees(ext!, bytes!)) fail(`${source.file} is not a .${ext} file`)
    if (!played.has(source.file))
      warnings.push({
        code: 'unused_source',
        message: `${source.file}: no clip plays it; it is left out at the next save`,
        file: source.file,
      })
  }
  const listed = new Set(project.sources.map((s) => s.file))
  for (const name of media.keys())
    if (!listed.has(name))
      warnings.push({
        code: 'unknown_entry',
        message: `${name}: not a source of the project; it is left out at the next save`,
        file: name,
      })
  return { project, newer, media, warnings }
}

/** A project's ZIP bytes, or the entries of its folder form, read and checked. */
export async function readProject(input: Uint8Array | ProjectEntries): Promise<ProjectPackage> {
  return readProjectEntries(input instanceof Uint8Array ? await unpackProject(input) : input)
}

/** decodes a source the format's own readers do not (MP3, AAC, Opus, Vorbis, WebM) */
export type SourceDecoder = (
  bytes: Uint8Array,
  source: ProjectSource,
) => Promise<{ channels: Channels; sampleRate: number }>

/** A source no decoder here reads: the browser's decoders are needed. */
export class SourceUnavailableError extends Error {
  readonly code = 'unavailable'
  readonly files: string[]
  constructor(files: string[]) {
    super(`a browser is needed to decode ${files.join(', ')}`)
    this.name = 'SourceUnavailableError'
    this.files = files
  }
}

const OWN = new Set<MediaExt>(['wav', 'flac'])

/** The decoded size of the sources the clips play, checked before any is decoded (Security). */
function checkDecodedSize(pkg: ProjectPackage, files: string[]): void {
  let total = 0
  for (const file of files) {
    const source = pkg.project.sources.find((s) => s.file === file)!
    let frames = source.frames
    let channels = source.channels
    const header = headerFrames(pkg.media.get(file)!)
    if (header) {
      frames = Math.max(frames, header.frames)
      channels = Math.max(channels, header.channels)
    }
    if (frames > LIMITS.frames) fail(`${file}: more than ${LIMITS.frames} frames (max_decoded)`)
    total += frames * channels * 4
    if (total > LIMITS.decodedBytes)
      fail('the sounds decode to more than 4 GiB of samples (max_decoded)')
  }
}

/** the samples cut or padded with silence to `frames` */
function fitted(channels: Channels, frames: number): Channels {
  return channels.map((c) => {
    if (c.length === frames) return c
    if (c.length > frames) return c.slice(0, frames)
    const out = new Float32Array(frames)
    out.set(c)
    return out
  })
}

/**
 * The editor's document of a package: each source a clip plays decoded once (WAV and FLAC
 * here, the rest by `decode`), at the project's rate and channels, its bytes noted for the
 * next save; then the tracks, clips and labels. Sources decode one at a time, in the order of
 * the timeline.
 */
export async function decodeProject(
  pkg: ProjectPackage,
  { decode, signal }: { decode?: SourceDecoder; signal?: AbortSignal } = {},
): Promise<{ doc: AudioDoc; info: ProjectInfo; warnings: ProjectWarning[] }> {
  const { project } = pkg
  const rate = project.sampleRate
  const count = project.channels
  const order = project.tracks
    .flatMap((t) => t.clips)
    .filter((c) => c.src)
    .sort((a, b) => a.at - b.at)
  const files = [...new Set(order.map((c) => c.src!))]
  checkDecodedSize(pkg, files)
  const missing = files.filter((f) => !OWN.has(MEDIA_FILE.exec(f)![2] as MediaExt))
  if (missing.length && !decode) throw new SourceUnavailableError(missing)
  const warnings = [...pkg.warnings]
  const decoded = new Map<string, Channels>()
  for (const file of files) {
    signal?.throwIfAborted()
    const source = project.sources.find((s) => s.file === file)!
    const bytes = pkg.media.get(file)!
    const ext = MEDIA_FILE.exec(file)![2] as MediaExt
    let channels: Channels
    try {
      channels = OWN.has(ext)
        ? (ext === 'wav' ? readWav(bytes) : readFlac(bytes)).channels
        : (await decode!(bytes, source)).channels
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error
      throw new ProjectError(`${file} is empty or damaged`)
    }
    const length = channels[0]?.length ?? 0
    if (length !== source.frames)
      warnings.push({
        code: 'source_length',
        message: `${file}: decoded to ${length} frames, the project says ${source.frames}; fitted to ${source.frames}`,
        file,
      })
    const fit = fitted(channels, source.frames)
    const atRate =
      source.rate === rate ? fit : resampleTo(fit, Math.round((source.frames * rate) / source.rate))
    const out = remap(atRate, count)
    const note: SourceMedia = {
      bytes,
      rate: source.rate,
      channels: source.channels,
      frames: source.frames,
      file,
      ...(source.name !== undefined ? { name: source.name } : {}),
      ...(source.origin !== undefined ? { origin: source.origin } : {}),
    }
    decoded.set(file, keepSourceMedia(out, note))
  }
  const clipOf = (c: ProjectClip): Clip[] => {
    if (!c.src) return silentClips(c.at, c.length).map((s, i) => (i ? s : { ...s, id: c.id }))
    return [
      {
        source: decoded.get(c.src)!,
        offset: c.in ?? 0,
        length: c.length,
        at: c.at,
        id: c.id,
        ...(c.volume !== undefined ? { volume: c.volume } : {}),
        ...(c.fadeIn ? { fadeIn: c.fadeIn } : {}),
        ...(c.fadeOut ? { fadeOut: c.fadeOut } : {}),
        ...(c.extensions ? { extensions: c.extensions } : {}),
      },
    ]
  }
  const tracks: Track[] = project.tracks.map((t) => ({
    id: t.id,
    name: t.name,
    clips: t.clips.flatMap(clipOf),
    volume: t.volume ?? 1,
    mute: t.mute ?? false,
    solo: t.solo ?? false,
    ...(t.ducking ? { ducking: t.ducking } : {}),
    ...(t.pan ? { pan: t.pan } : {}),
    ...(t.colour !== undefined ? { colour: t.colour } : {}),
    ...(t.extensions ? { extensions: t.extensions } : {}),
  }))
  const labels = (project.labels ?? []).map((l) => ({
    id: l.id,
    at: l.at,
    end: l.end ?? l.at,
    text: l.text,
  }))
  const doc = new AudioDoc(rate, count, tracks, labels)
  const info: ProjectInfo = {
    bits: project.bits ?? 16,
    ...(project.name !== undefined ? { name: project.name } : {}),
    ...(project.meta ? { meta: project.meta } : {}),
    ...(project.extensions ? { extensions: project.extensions } : {}),
    ...(pkg.newer ? { newer: { schema: GLADAUDIO_SCHEMA, minor: project.minor ?? 0 } } : {}),
  }
  return { doc, info, warnings }
}

/** a source's note, a render source made and noted when it has none (or an unknown format) */
async function mediaFor(channels: Channels, rate: number): Promise<SourceMedia> {
  const known = sourceMediaOf(channels)
  if (known && (known.file || mediaExtOf(known.bytes))) return known
  const note: SourceMedia = {
    bytes: await renderSourceBytes(channels, rate),
    rate,
    channels: channels.length,
    frames: channels[0]?.length ?? 0,
    origin: 'render',
  }
  keepSourceMedia(channels, note)
  return note
}

/** a clip id: c1, c2…, the first free number */
const CLIP_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/**
 * The entries of a document's project (Layout): every sound a clip plays once under
 * `media/`, its own bytes or a render source; the clips with their ids (a new or repeated
 * one takes the first free number); nothing of the save itself, so the same project gives
 * the same entries.
 */
export async function writeProject(doc: AudioDoc, info: ProjectInfo): Promise<ProjectEntries> {
  const rate = doc.sampleRate
  const sources = new Map<string, ProjectSource>()
  const media: ProjectEntries = new Map()
  const fileOf = async (channels: Channels): Promise<string> => {
    const note = await mediaFor(channels, rate)
    note.file ??= `media/${sha256Hex(note.bytes).slice(0, 16)}.${mediaExtOf(note.bytes)!}`
    if (!sources.has(note.file)) {
      sources.set(note.file, {
        file: note.file,
        rate: note.rate,
        channels: note.channels,
        frames: note.frames,
        ...(note.name !== undefined ? { name: note.name } : {}),
        ...(note.origin !== undefined && note.origin !== 'import' ? { origin: note.origin } : {}),
      })
      media.set(note.file, note.bytes)
    }
    return note.file
  }
  const used = new Set<string>()
  const unnamed: ProjectClip[] = []
  const tracks: ProjectTrack[] = []
  for (const track of doc.tracks) {
    const clips: ProjectClip[] = []
    const sorted = [...track.clips].sort((a, b) => a.at - b.at)
    for (const clip of sorted) {
      const last = clips[clips.length - 1]
      // a silence goes on as one silent clip, whatever blocks the document keeps it in
      if (isSilent(clip.source)) {
        if (last && !last.src && last.at + last.length === clip.at) {
          last.length += clip.length
          continue
        }
        clips.push({ id: clip.id ?? '', at: clip.at, length: clip.length })
      } else {
        const out: ProjectClip = {
          id: clip.id ?? '',
          at: clip.at,
          length: clip.length,
          src: await fileOf(clip.source),
          in: clip.offset,
        }
        if (clip.volume !== undefined && clip.volume !== 1) out.volume = clip.volume
        if (clip.fadeIn) out.fadeIn = { ...clip.fadeIn }
        if (clip.fadeOut) out.fadeOut = { ...clip.fadeOut }
        if (clip.extensions) out.extensions = { ...clip.extensions }
        clips.push(out)
      }
      const added = clips[clips.length - 1]!
      if (CLIP_ID.test(added.id) && !used.has(added.id)) used.add(added.id)
      else unnamed.push(added)
    }
    tracks.push({
      id: track.id,
      name: track.name,
      ...(track.volume !== 1 ? { volume: track.volume } : {}),
      ...(track.pan ? { pan: track.pan } : {}),
      ...(track.mute ? { mute: true } : {}),
      ...(track.solo ? { solo: true } : {}),
      ...(track.ducking ? { ducking: { ...track.ducking } } : {}),
      ...(track.colour !== undefined ? { colour: track.colour } : {}),
      clips,
      ...(track.extensions ? { extensions: { ...track.extensions } } : {}),
    })
  }
  let n = 1
  for (const clip of unnamed) {
    while (used.has(`c${n}`)) n++
    clip.id = `c${n}`
    used.add(clip.id)
  }
  for (const track of tracks)
    track.clips.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const project: ProjectJson = {
    format: 'gladaudio',
    schema: GLADAUDIO_SCHEMA,
    sampleRate: rate,
    channels: doc.channelCount,
    ...(info.bits === 24 ? { bits: 24 as const } : {}),
    ...(info.name !== undefined ? { name: info.name } : {}),
    ...(info.meta && Object.keys(info.meta).length ? { meta: info.meta } : {}),
    sources: [...sources.values()].sort((a, b) => (a.file < b.file ? -1 : 1)),
    tracks,
    ...(doc.labels.length
      ? {
          labels: doc.labels.map((l) => ({
            id: l.id,
            at: l.at,
            ...(l.end !== l.at ? { end: l.end } : {}),
            text: l.text,
          })),
        }
      : {}),
    ...(info.extensions ? { extensions: info.extensions } : {}),
  }
  // in the ZIP form's order: mimetype, then by name
  media.set('project.json', new TextEncoder().encode(projectJsonText(project)))
  const entries: ProjectEntries = new Map([
    ['mimetype', new TextEncoder().encode(GLADAUDIO_MIMETYPE)],
  ])
  for (const name of [...media.keys()].sort()) entries.set(name, media.get(name)!)
  return entries
}

const MTIME = new Date(1980, 0, 1)

/**
 * The ZIP form (The package): `mimetype` first and stored, the other entries by name,
 * `project.json` deflated and every sound stored, fixed dates; the same entries give the
 * same bytes as the shared package code (`packPackage`).
 */
export function packProject(entries: ProjectEntries): Uint8Array {
  const files: Zippable = {}
  const names = [...entries.keys()].filter((n) => n !== 'mimetype').sort()
  for (const name of ['mimetype', ...names]) {
    const bytes = entries.get(name)
    if (bytes) files[name] = [bytes, { level: name === 'project.json' ? 6 : 0, mtime: MTIME }]
  }
  return zipSync(files)
}

/** A document's project as ZIP bytes. */
export async function projectBytes(doc: AudioDoc, info: ProjectInfo): Promise<Uint8Array> {
  return packProject(await writeProject(doc, info))
}
