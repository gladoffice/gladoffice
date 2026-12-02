// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladaudio` project (docs/format/gladaudio.md): a ZIP, or a folder with the same
 * entries, of a stored `mimetype`, `project.json` and every sound a clip plays under
 * `media/`, kept as the bytes it came as. `readProject` checks a package without decoding a
 * sound; `decodeProject` makes the editor's document of it; `writeProject` gives the entries
 * of a document, `packProject` their ZIP form. DOM-free and loaded on use.
 */
import { unzipSync, zipSync, type Zippable } from 'fflate'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { GLADAUDIO_MIMETYPE, storedMimetype } from '@gladoffice/platform/zip-head'
import { assertZipInflatesWithinLimits } from '@gladoffice/zip-gate'
import { readFlac } from './flac-decode'
import { AudioDoc, isSilent, silentClips, type Channels, type Clip, type Track } from './model'
import {
  GLADAUDIO_MINOR,
  GLADAUDIO_SCHEMA,
  LIMITS,
  MEDIA_FILE,
  type MediaExt,
} from './project-fields'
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
import {
  extensionAgrees,
  headerFrames,
  isVideoBytes,
  mediaExtOf,
  mediaHash,
  renderSourceBytes,
} from './project-media'
import { keepableSource } from './source-keep'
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
  | 'unplayable_source'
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

/**
 * Whether a `project.json` names a version newer than this one (a newer minor or major): such
 * a project is never written over (Versions and extensions). Not JSON: false.
 */
export function isNewerProject(json: string): boolean {
  try {
    const { schema, minor = 0 } = JSON.parse(json) as { schema?: unknown; minor?: unknown }
    if (typeof schema !== 'number' || typeof minor !== 'number') return false
    return schema > GLADAUDIO_SCHEMA || (schema === GLADAUDIO_SCHEMA && minor > GLADAUDIO_MINOR)
  } catch {
    return false
  }
}

/** A ZIP whose first entry is the stored `mimetype` of an audio project. */
export const isProjectPackage = (bytes: Uint8Array): boolean =>
  storedMimetype(bytes) === GLADAUDIO_MIMETYPE

const fail = (detail: string): never => {
  throw new ProjectError(detail)
}

/**
 * The entries of a project's ZIP form, within the limits, every entry's inflation metered; a
 * stored sound is a view into `bytes`, not a copy.
 */
export async function unpackProject(bytes: Uint8Array): Promise<ProjectEntries> {
  if (!isProjectPackage(bytes)) fail('the first entry is not a stored mimetype of an audio project')
  const limits = {
    maxParts: LIMITS.entries,
    maxPartBytes: LIMITS.entryBytes,
    maxTotalBytes: LIMITS.totalBytes,
  }
  let raw: Record<string, Uint8Array> = {}
  // project.json's own limit, by the size its entry declares, before anything inflates
  // (fflate never grows an entry past it)
  let declared = 0
  try {
    unzipSync(bytes, {
      filter: (file) => {
        if (file.name === 'project.json') declared = file.originalSize
        return false
      },
    })
  } catch (error) {
    fail((error as Error).message)
  }
  if (declared > LIMITS.jsonBytes) fail('project.json declares more than 64 MiB')
  try {
    await assertZipInflatesWithinLimits(bytes, limits)
    raw = unzipCapped(
      bytes,
      { entry: LIMITS.entryBytes, total: LIMITS.totalBytes, count: LIMITS.entries },
      (name) => name.startsWith('media/'),
    )
  } catch (error) {
    fail((error as Error).message)
  }
  return new Map(Object.entries(raw).filter(([name]) => !name.endsWith('/')))
}

/** what reading a package may report and be stopped by */
export interface ReadOptions {
  signal?: AbortSignal
  /** the share of the sounds hashed, 0 to 1 */
  progress?: (share: number) => void
  /**
   * the entries are a folder's (The package): a file outside `media/` it does not know is
   * someone's (a note, a cover) and left alone with a warning; a ZIP form refuses it
   */
  folder?: boolean
}

/** the sizes of the entries within the limits (Limits) */
function checkSizes(entries: ProjectEntries): void {
  if (entries.size > LIMITS.entries) fail(`more than ${LIMITS.entries} entries`)
  let total = 0
  for (const [name, bytes] of entries) {
    total += bytes.length
    if (bytes.length > LIMITS.entryBytes) fail(`${name}: larger than 2 GiB`)
  }
  if (total > LIMITS.totalBytes) fail('larger than 2 GiB in all')
}

/** the project with the clips of `file` silent and its source gone (a newer minor's) */
function silenced(project: ProjectJson, file: string): void {
  project.sources = project.sources.filter((s) => s.file !== file)
  for (const track of project.tracks)
    for (const clip of track.clips)
      if (clip.src === file) {
        delete clip.src
        delete clip.in
      }
}

/**
 * The entries checked (Validation): `project.json` first, so a newer minor's entries and
 * sources are judged by its version; then the names and every source's bytes, hashed with
 * `progress` and stopped by `signal`.
 */
export async function readProjectEntries(
  entries: ProjectEntries,
  { signal, progress, folder }: ReadOptions = {},
): Promise<ProjectPackage> {
  checkSizes(entries)
  const mimetype = entries.get('mimetype')
  if (!mimetype || new TextDecoder().decode(mimetype).trim() !== GLADAUDIO_MIMETYPE)
    fail(`mimetype: not ${GLADAUDIO_MIMETYPE}`)
  const json = entries.get('project.json')
  if (!json) fail('project.json is missing')
  if (json!.length > LIMITS.jsonBytes) fail('project.json is larger than 64 MiB')
  const text = new TextDecoder('utf-8', { fatal: false }).decode(json).replace(/\r\n/g, '\n')
  const { project, newer, unplayable } = parseProjectJson(text)
  checkTimeline(project)
  const warnings: ProjectWarning[] = []
  const media: ProjectEntries = new Map()
  for (const [name, bytes] of entries) {
    if (name === 'mimetype' || name === 'project.json') continue
    if (MEDIA_FILE.test(name)) media.set(name, bytes)
    // a newer minor may have entries this version does not know, and a folder a person's
    // files beside the project: left alone
    else if (!newer && !(folder && !name.startsWith('media/')))
      fail(`${name}: not an entry of an audio project`)
    else if (!unplayable.includes(name))
      warnings.push({
        code: 'unknown_entry',
        message: `${name}: not an entry this version knows; left alone`,
        file: name,
      })
  }
  const played = new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.src)))
  const size = project.sources.reduce((n, s) => n + (media.get(s.file)?.length ?? 0), 0)
  let hashed = 0
  for (const source of [...project.sources]) {
    signal?.throwIfAborted()
    const bytes = media.get(source.file)
    if (!bytes) fail(`${source.file}: the entry is missing`)
    const [, hash, ext] = MEDIA_FILE.exec(source.file)!
    if ((await mediaHash(bytes!)) !== hash) fail(`${source.file} does not match its contents`)
    hashed += bytes!.length
    progress?.(size ? hashed / size : 1)
    if (!extensionAgrees(ext!, bytes!)) {
      if (!newer) fail(`${source.file} is not a .${ext} file`)
      silenced(project, source.file)
      unplayable.push(source.file)
      continue
    }
    if (!played.has(source.file))
      warnings.push({
        code: 'unused_source',
        message: `${source.file}: no clip plays it; it is left out at the next save`,
        file: source.file,
      })
  }
  signal?.throwIfAborted()
  progress?.(1)
  const listed = new Set(project.sources.map((s) => s.file))
  for (const name of media.keys())
    if (!listed.has(name) && !unplayable.includes(name))
      warnings.push({
        code: 'unknown_entry',
        message: `${name}: not a source of the project; it is left out at the next save`,
        file: name,
      })
  for (const file of new Set(unplayable))
    warnings.push({
      code: 'unplayable_source',
      message: `${file}: a sound this version cannot play; its clips are silent here`,
      file,
    })
  return { project, newer, media, warnings }
}

/** A project's ZIP bytes, or the entries of its folder form, read and checked. */
export async function readProject(
  input: Uint8Array | ProjectEntries,
  options: ReadOptions = {},
): Promise<ProjectPackage> {
  return readProjectEntries(
    input instanceof Uint8Array ? await unpackProject(input) : input,
    options,
  )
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

/**
 * The decoded size of the sources the clips play, checked before any is decoded (Security):
 * each as its decoder gives it, and all together as the document keeps them, at the project's
 * rate and channels.
 */
function checkDecodedSize(project: ProjectJson, media: ProjectEntries, files: string[]): void {
  const { sampleRate, channels: count } = project
  let total = 0
  for (const file of files) {
    const source = project.sources.find((s) => s.file === file)!
    let frames = source.frames
    let channels = source.channels
    let header: ReturnType<typeof headerFrames>
    try {
      header = headerFrames(media.get(file)!)
    } catch {
      fail(`${file} is empty or damaged`)
    }
    if (header) {
      frames = Math.max(frames, header.frames)
      channels = Math.max(channels, header.channels)
    }
    if (frames > LIMITS.frames) fail(`${file}: more than ${LIMITS.frames} frames (max_decoded)`)
    const kept = Math.round((frames * sampleRate) / source.rate) * count * 4
    total += kept
    if (frames * channels * 4 > LIMITS.decodedBytes || total > LIMITS.decodedBytes)
      fail('the sounds decode to more than 4 GiB of samples (max_decoded)')
  }
}

/**
 * The timeline within the decoded-size limit (Limits): its mix, as long as its last clip
 * ends, at the project's channels, may not pass 4 GiB of samples either, so a small file
 * with one clip near hour 24 never asks a playback or a render for tens of gigabytes.
 */
function checkTimeline(project: ProjectJson): void {
  let end = 0
  for (const track of project.tracks)
    for (const clip of track.clips) end = Math.max(end, clip.at + clip.length)
  if (end * project.channels * 4 > LIMITS.decodedBytes)
    fail('the timeline mixes to more than 4 GiB of samples (max_decoded)')
}

/** the sources the clips play, in the order of the timeline */
const playedFiles = (project: ProjectJson): string[] => [
  ...new Set(
    project.tracks
      .flatMap((t) => t.clips)
      .filter((c) => c.src)
      .sort((a, b) => a.at - b.at)
      .map((c) => c.src!),
  ),
]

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
  const warnings = [...pkg.warnings]
  const unplayable = (file: string) => {
    silenced(project, file)
    warnings.push({
      code: 'unplayable_source',
      message: `${file}: a sound this version cannot play; its clips are silent here`,
      file,
    })
  }
  // a newer minor's sound whose header this version refuses is silent, not the project
  if (pkg.newer)
    for (const file of playedFiles(project))
      try {
        headerFrames(pkg.media.get(file)!)
      } catch {
        unplayable(file)
      }
  const files = playedFiles(project)
  checkDecodedSize(project, pkg.media, files)
  const missing = files.filter((f) => !OWN.has(MEDIA_FILE.exec(f)![2] as MediaExt))
  if (missing.length && !decode) throw new SourceUnavailableError(missing)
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
      if (!pkg.newer) throw new ProjectError(`${file} is empty or damaged`)
      // a newer minor's sound this version cannot decode: its clips are silent
      unplayable(file)
      continue
    }
    const length = channels[0]?.length ?? 0
    if (length !== source.frames)
      warnings.push({
        code: 'source_length',
        message: `${file}: decoded to ${length} frames, the project says ${source.frames}; fitted to ${source.frames}`,
        file,
      })
    const fit = fitted(channels, source.frames)
    const toRate = (c: Channels) =>
      source.rate === rate ? c : resampleTo(c, Math.round((source.frames * rate) / source.rate))
    // the fewer channels are resampled: a source with more is mixed down first, so no buffer
    // passes the size the decoded-size check counted
    const out = fit.length > count ? toRate(remap(fit, count)) : remap(toRate(fit), count)
    const note: SourceMedia = {
      bytes,
      rate: source.rate,
      channels: source.channels,
      frames: source.frames,
      file,
      ...(source.name !== undefined ? { name: source.name } : {}),
      ...(source.origin !== undefined ? { origin: source.origin } : {}),
      ...(source.extensions ? { extensions: source.extensions } : {}),
    }
    decoded.set(file, keepSourceMedia(out, note))
  }
  const clipOf = (c: ProjectClip): Clip[] => {
    const own = {
      id: c.id,
      ...(c.volume !== undefined ? { volume: c.volume } : {}),
      ...(c.fadeIn ? { fadeIn: c.fadeIn } : {}),
      ...(c.fadeOut ? { fadeOut: c.fadeOut } : {}),
      ...(c.extensions ? { extensions: c.extensions } : {}),
    }
    // a silence keeps its own fields on its first block; the rest carry none, so a save
    // writes them back as one clip
    if (!c.src) return silentClips(c.at, c.length).map((s, i) => (i ? s : { ...s, ...own }))
    return [{ source: decoded.get(c.src)!, offset: c.in ?? 0, length: c.length, at: c.at, ...own }]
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
    ...(l.extensions ? { extensions: l.extensions } : {}),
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

/**
 * a source's note, a render source made and noted when it has none, or one the project may not
 * keep (`keepableSource`: an unknown format, a WAV or FLAC the reader would not read the same,
 * a video)
 */
async function mediaFor(channels: Channels, rate: number): Promise<SourceMedia> {
  const known = sourceMediaOf(channels)
  // an opened project's source was read back already; a video among them is still left out
  if (
    known &&
    (known.file ? !isVideoBytes(known.bytes) : keepableSource(known.bytes, known.frames))
  )
    return known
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
export async function writeProject(
  doc: AudioDoc,
  info: ProjectInfo,
  /** filled with the note of each source written, by its entry */
  notes?: Map<string, SourceMedia>,
): Promise<ProjectEntries> {
  const rate = doc.sampleRate
  const sources = new Map<string, ProjectSource>()
  const media: ProjectEntries = new Map()
  const fileOf = async (channels: Channels): Promise<string> => {
    const note = await mediaFor(channels, rate)
    note.file ??= `media/${await mediaHash(note.bytes)}.${mediaExtOf(note.bytes)!}`
    if (!sources.has(note.file)) {
      sources.set(note.file, {
        file: note.file,
        rate: note.rate,
        channels: note.channels,
        frames: note.frames,
        ...(note.name !== undefined ? { name: note.name } : {}),
        ...(note.origin !== undefined && note.origin !== 'import' ? { origin: note.origin } : {}),
        ...(note.extensions ? { extensions: note.extensions } : {}),
      })
      media.set(note.file, note.bytes)
      notes?.set(note.file, note)
    }
    return note.file
  }
  const used = new Set<string>()
  const unnamed: ProjectClip[] = []
  const tracks: ProjectTrack[] = []
  for (const track of doc.tracks) {
    const clips: ProjectClip[] = []
    const sorted = [...track.clips].sort((a, b) => a.at - b.at)
    // the silent clips written so far, by the frame each ends at
    const silences = new Map<number, ProjectClip>()
    for (const clip of sorted) {
      const silent = isSilent(clip.source)
      // a silence goes on as one silent clip, whatever blocks the document keeps it in, even
      // with another clip starting inside it; a block with fields of its own (an id, a gain,
      // fades, extensions) starts a clip, so none is lost
      if (silent) {
        const own =
          clip.id !== undefined ||
          clip.extensions !== undefined ||
          clip.volume !== undefined ||
          clip.fadeIn !== undefined ||
          clip.fadeOut !== undefined
        const open = silences.get(clip.at)
        if (!own && open) {
          silences.delete(clip.at)
          open.length += clip.length
          silences.set(open.at + open.length, open)
          continue
        }
      }
      const out: ProjectClip = { id: clip.id ?? '', at: clip.at, length: clip.length }
      if (!silent) {
        out.src = await fileOf(clip.source)
        out.in = clip.offset
      }
      if (clip.volume !== undefined && clip.volume !== 1) out.volume = clip.volume
      if (clip.fadeIn) out.fadeIn = { ...clip.fadeIn }
      if (clip.fadeOut) out.fadeOut = { ...clip.fadeOut }
      if (clip.extensions) out.extensions = { ...clip.extensions }
      clips.push(out)
      if (silent) silences.set(out.at + out.length, out)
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
            ...(l.extensions ? { extensions: { ...l.extensions } } : {}),
          })),
        }
      : {}),
    ...(info.extensions ? { extensions: info.extensions } : {}),
  }
  // in the ZIP form's order: mimetype, then by name
  const json = new TextEncoder().encode(projectJsonText(project))
  writable(json, media)
  media.set('project.json', json)
  const entries: ProjectEntries = new Map([
    ['mimetype', new TextEncoder().encode(GLADAUDIO_MIMETYPE)],
  ])
  for (const name of [...media.keys()].sort()) entries.set(name, media.get(name)!)
  return entries
}

/** A project GladOffice will not write, because its reader would refuse it (Limits). */
export class ProjectWriteError extends Error {
  readonly code = 'project_limits'
  readonly detail: string
  constructor(detail: string) {
    super(`Cannot save as .gladaudio: ${detail}`)
    this.name = 'ProjectWriteError'
    this.detail = detail
  }
}

/**
 * What is about to be written, checked against the limits the reader holds to (one table,
 * `LIMITS`), and its `project.json` read by the reader itself: a project this version writes
 * always opens again.
 */
function writable(json: Uint8Array, media: ProjectEntries): void {
  const refuse = (detail: string): never => {
    throw new ProjectWriteError(detail)
  }
  if (media.size + 2 > LIMITS.entries) refuse(`more than ${LIMITS.entries} entries`)
  if (json.length > LIMITS.jsonBytes) refuse('project.json would be larger than 64 MiB')
  let total = json.length
  for (const [name, bytes] of media) {
    if (bytes.length > LIMITS.entryBytes) refuse(`${name}: larger than 2 GiB`)
    total += bytes.length
  }
  if (total > LIMITS.totalBytes) refuse('larger than 2 GiB in all')
  try {
    const { project } = parseProjectJson(new TextDecoder().decode(json))
    // decoded as the reader decodes it: the timeline and the sounds within 4 GiB
    checkTimeline(project)
    checkDecodedSize(project, media, playedFiles(project))
  } catch (error) {
    if (error instanceof ProjectError) refuse(error.detail)
    throw error
  }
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

/**
 * A document's project as ZIP bytes. Each source written now reads its bytes from the new
 * file (a view into it), so the file it was opened from, or an earlier save, is not held.
 */
export async function projectBytes(doc: AudioDoc, info: ProjectInfo): Promise<Uint8Array> {
  const notes = new Map<string, SourceMedia>()
  const zip = packProject(await writeProject(doc, info, notes))
  const views = unzipCapped(
    zip,
    { entry: LIMITS.entryBytes, total: LIMITS.totalBytes, count: LIMITS.entries },
    (name) => notes.has(name),
  )
  for (const [file, note] of notes) if (views[file]) note.bytes = views[file]
  return zip
}
