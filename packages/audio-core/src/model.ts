// SPDX-License-Identifier: Apache-2.0
/**
 * The audio document (docs/spec/audio.md, Document): tracks of clips, each clip a slice of
 * a decoded buffer at a position. Every edit replaces the tracks with new ones that share
 * the untouched clips and buffers, so an undo step holds the old track list, never a copy
 * of the samples; only an effect allocates, and only for its selection.
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import { goneLabels, movedLabels, movesSound, type Moved } from './label-moves'
import { firstChars, LIMITS } from './project-fields'
import { remap } from './resample'
import { speakersOf } from './speakers'
import type { ProjectMeta } from './project-meta'
import { keepVersion, pastedSource, sourceMediaOf } from './source-media'
import { movedCurves, type TrackCurves } from './track-curves'

/** one Float32Array per channel, all the same length */
export type Channels = Float32Array[]

/**
 * A sound made `count` channels at another rate, `toRate` resampling it: mixed down before it
 * is resampled, spread after, so only the fewer channels are resampled (an import, a join, an
 * attachment).
 */
export const fitChannels = (
  channels: Channels,
  count: number,
  toRate: (channels: Channels) => Channels,
): Channels =>
  channels.length > count ? toRate(remap(channels, count)) : remap(toRate(channels), count)

/** each buffer under the channels once, for a Worker's transfer list */
export const channelBuffers = (channels: Channels): ArrayBuffer[] => [
  ...new Set(channels.map((c) => c.buffer as ArrayBuffer)),
]

/** how a fade's gain rises (docs/format/gladaudio.md, Clips): a name from a growing list */
export type FadeCurve = 'linear' | 'equalPower' | 's' | (string & {})

export interface Fade {
  /** frames */
  readonly length: number
  /** absent: linear; an unknown name plays as linear and is kept */
  readonly curve?: FadeCurve
}

/** data of other programs, kept verbatim (docs/format/README.md, Versions and extensions) */
export type Extensions = Readonly<Record<string, unknown>>

export interface Clip {
  /** the decoded samples, shared by reference */
  readonly source: Channels
  /** where the slice starts in `source`, in frames */
  readonly offset: number
  readonly length: number
  /** where it plays on the timeline, in frames */
  readonly at: number
  /** the project file's clip id (c1, c2…), kept from the file; a new clip gets one on save */
  readonly id?: string
  /** linear gain on this clip (default 1) */
  readonly volume?: number
  readonly fadeIn?: Fade
  readonly fadeOut?: Fade
  readonly extensions?: Extensions
}

export interface Ducking {
  /** how far the other tracks go down, in dB */
  amount: number
  /** seconds to go down and to come back */
  attack: number
  release: number
}

export interface Track {
  readonly id: string
  readonly name: string
  readonly clips: readonly Clip[]
  /** linear gain, 1 = as recorded */
  readonly volume: number
  readonly mute: boolean
  readonly solo: boolean
  /** this track lowers the others while it sounds */
  readonly ducking?: Ducking
  /** -1 (left) to 1 (right), default 0: the far side goes down linearly (`balance`'s law) */
  readonly pan?: number
  /** its volume and pan over time (docs/format/gladaudio.md, Curves) */
  readonly curves?: TrackCurves
  /** a colour name from a growing list (docs/format/gladaudio.md, Tracks) */
  readonly colour?: string
  readonly extensions?: Extensions
}

/** copied audio: clips placed from 0, still pointing at their buffers */
export interface Clipboard {
  readonly clips: readonly Clip[]
  readonly length: number
}

/**
 * A label on the document's timeline (docs/spec/audio.md, More effects › Labels): a point
 * (`end === at`) or a range, in frames; an edit of the only track moves them (`movedLabels`).
 */
export interface Label {
  /** unique within the document: l1, l2… */
  readonly id: string
  readonly at: number
  readonly end: number
  readonly text: string
  /** the project file's data of others, kept verbatim (docs/format/gladaudio.md, Labels) */
  readonly extensions?: Extensions
}

/** what an undo step holds: the track list, the labels and the meta, shared by reference */
interface Snapshot {
  readonly tracks: readonly Track[]
  readonly labels: readonly Label[]
  /** the project's tags (docs/format/gladaudio.md, The project's tags) */
  readonly meta: ProjectMeta
  /** another one after each edit that moved the sound in time (`AudioDoc.moved`) */
  readonly places: object
}

/** a track's fields no sound file holds */
const NOT_IN_SOUND: ReadonlySet<string> = new Set(['name', 'colour'])

/** whether two tracks sound the same: every field but those, by identity */
function sameSound(a: Track, b: Track): boolean {
  if (a === b) return true
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Track>
  return [...keys].every((key) => NOT_IN_SOUND.has(key) || a[key] === b[key])
}

export type TrackPatch = Partial<
  Pick<Track, 'name' | 'volume' | 'mute' | 'solo' | 'ducking' | 'pan' | 'curves' | 'colour'>
>

const end = (clip: Clip) => clip.at + clip.length

/** where the last clip ends, or 0; a loop, as a track may hold very many clips */
const lastEnd = (clips: readonly Clip[]) => clips.reduce((last, c) => Math.max(last, end(c)), 0)

/** a fade cut to `room` frames, or none */
const fadeWithin = (fade: Fade | undefined, room: number): Fade | undefined =>
  fade && (fade.length <= room ? fade : room > 0 ? { ...fade, length: room } : undefined)

/**
 * The two parts of a clip cut `head` frames in: the head keeps the id and the fade in, the
 * tail the fade out (a fade the cut crosses is shortened to its part); both keep the gain and
 * the extensions (docs/format/gladaudio.md, Versions and extensions).
 */
function cutClip(clip: Clip, head: number): [Clip, Clip] {
  const { id, fadeIn, fadeOut, ...rest } = clip
  const fin = fadeWithin(fadeIn, head)
  const fout = fadeWithin(fadeOut, clip.length - head)
  return [
    { ...rest, length: head, ...(id ? { id } : {}), ...(fin ? { fadeIn: fin } : {}) },
    {
      ...rest,
      offset: clip.offset + head,
      length: clip.length - head,
      at: clip.at + head,
      ...(fout ? { fadeOut: fout } : {}),
    },
  ]
}

/** the clips split so that none crosses `t` */
function splitAt(clips: readonly Clip[], t: number): Clip[] {
  const out: Clip[] = []
  for (const clip of clips)
    if (clip.at < t && t < end(clip)) out.push(...cutClip(clip, t - clip.at))
    else out.push(clip)
  return out
}

/** the clips with [from, to) taken out; later clips move left when `close` */
function without(clips: readonly Clip[], from: number, to: number, close: boolean): Clip[] {
  const shift = close ? to - from : 0
  return splitAt(splitAt(clips, from), to)
    .filter((c) => c.at >= to || end(c) <= from)
    .map((c) => (c.at >= to && shift ? { ...c, at: c.at - shift } : c))
}

/**
 * the marker every silent clip's source holds: no samples, so a silence of any length is one
 * clip and its zeros are made only where something asks for them (a mix adds nothing for it)
 */
const zeros = new Float32Array(0)

/** whether a clip's source is a silence (`silentClips`), which holds no samples */
export const isSilent = (source: Channels) => source.length === 1 && source[0] === zeros

/**
 * one silent clip covering [at, at + length) (none when `length` is 0), under a source of its
 * own, so a save tells this silence's parts from another's (`writeProject`)
 */
export const silentClips = (at: number, length: number): Clip[] =>
  length > 0 ? [{ source: [zeros], offset: 0, length, at }] : []

/** the clips ending at `frames` at the latest; a track that ends sooner gets silence up to it */
export function clipsTo(clips: readonly Clip[], frames: number): Clip[] {
  const last = lastEnd(clips)
  if (last > frames) return without(clips, frames, last, false)
  return [...clips, ...silentClips(last, frames - last)]
}

/** the clips with room made at `at` for `length` frames */
function opened(clips: readonly Clip[], at: number, length: number): Clip[] {
  return splitAt(clips, at).map((c) => (c.at >= at ? { ...c, at: c.at + length } : c))
}

/** The refusal of an edit to a project of a newer minor (docs/format/gladaudio.md, Versions). */
export const READ_ONLY =
  'read-only: the project was made by a newer GladOffice; save a copy with Save As to edit it'

export class AudioDoc {
  /** a project of a newer minor: every edit is refused until Save As (`READ_ONLY`) */
  readOnly = false
  /**
   * why this sound file's Info cannot be edited (`soundInfo`: its tags could not be read with
   * certainty, or it is no WAV or FLAC): setDocumentInfo is refused with it
   */
  infoLocked?: string
  /**
   * why new Info cannot be saved into the sound file (`infoFault`), or undefined:
   * setDocumentInfo is refused with it, so a save never writes less than was asked
   */
  infoCheck?: (meta: ProjectMeta) => string | undefined
  /**
   * a sound-changing edit was made since the sound was opened or last written (an op of a kind
   * outside `NON_SOUND_OPS`, a change of what the file holds; an undo or redo leaves it set
   * unless it comes back to the saved sound, `soundDiffers`): a save then
   * encodes, never keeps the file's bytes (docs/format/gladaudio.md, One save rule). The
   * editor and the CLI clear it when they write the sound.
   */
  soundEdited = false
  /**
   * a label alone is a sound edit: the file keeps labels, and is written again without a loss (a
   * WAV, a FLAC; docs/format/gladaudio.md, One save rule)
   */
  labelsHeld = true
  /** the labels that the last edit took out with their sound (`movedLabels`) */
  labelsGone: readonly Label[] = []

  /** whether two states differ in what the sound file holds: no track names or colours */
  soundDiffers(a: Pick<Snapshot, 'tracks' | 'labels'>, b: Pick<Snapshot, 'tracks' | 'labels'>) {
    if (this.labelsHeld && a.labels !== b.labels) return true
    return (
      a.tracks !== b.tracks &&
      (a.tracks.length !== b.tracks.length || a.tracks.some((t, i) => !sameSound(t, b.tracks[i]!)))
    )
  }
  #tracks: readonly Track[]
  #labels: readonly Label[]
  #meta: ProjectMeta
  #places: object = {}
  #undo: Snapshot[] = []
  #redo: Snapshot[] = []
  #saved: Snapshot
  /** the speakers of its channels, as the file it was made from names them (speakers.ts) */
  readonly speakers: number | undefined

  constructor(
    readonly sampleRate: number,
    readonly channelCount: number,
    tracks: readonly Track[] = [],
    labels: readonly Label[] = [],
    meta: ProjectMeta = {},
  ) {
    this.#tracks = tracks
    this.#labels = labels
    this.#meta = meta
    // sounds that do not agree have none, else one's voice could be left out as another's LFE;
    // one of fewer channels, its last copied out (`remap`), has no say
    const named = new Set(
      tracks
        .flatMap((t) => t.clips.map((c) => c.source))
        .filter((s) => s.length === channelCount && s.at(-1) !== s.at(-2))
        .map(speakersOf),
    )
    this.speakers = named.size === 1 ? [...named][0] : undefined
    this.#saved = this.state
  }

  /** a document of one track holding these channels */
  static fromChannels(channels: Channels, sampleRate: number, name: string): AudioDoc {
    const length = channels[0]?.length ?? 0
    const clips = length ? [{ source: channels, offset: 0, length, at: 0 }] : []
    return new AudioDoc(sampleRate, channels.length, [AudioDoc.newTrack(name, clips)])
  }

  /** a track with its defaults; ids are unique within a document (t1, t2…), so a file reads the same each time */
  static newTrack(name: string, clips: readonly Clip[] = [], id = 't1'): Track {
    return {
      id,
      name: firstChars(name, LIMITS.trackName),
      clips,
      volume: 1,
      mute: false,
      solo: false,
    }
  }

  get tracks(): readonly Track[] {
    return this.#tracks
  }

  /** the labels, in time order */
  get labels(): readonly Label[] {
    return this.#labels
  }

  /** the project's tags: title, authors, license… (`setMeta`, the setDocumentInfo op) */
  get meta(): ProjectMeta {
    return this.#meta
  }

  /** frames up to the end of the last clip */
  get length(): number {
    return this.#tracks.reduce((last, t) => Math.max(last, lastEnd(t.clips)), 0)
  }

  get canUndo(): boolean {
    return this.#undo.length > 0
  }

  get canRedo(): boolean {
    return this.#redo.length > 0
  }

  get dirty(): boolean {
    return (
      this.#tracks !== this.#saved.tracks ||
      this.#labels !== this.#saved.labels ||
      this.#meta !== this.#saved.meta
    )
  }

  /** the tracks, labels and meta now (all immutable), for a save that encodes them later */
  get state(): Snapshot {
    return {
      tracks: this.#tracks,
      labels: this.#labels,
      meta: this.#meta,
      places: this.#places,
    }
  }

  /**
   * whether an edit since the sound was opened or saved moved some of it in time, so a place that a
   * file names (a loop, a cue sheet's track) is not where it says; the length may be the same
   */
  get moved(): boolean {
    return this.#places !== this.#saved.places
  }

  /** the given state (by default the current one) is the one on disk */
  markSaved(state: Snapshot = this.state): void {
    this.#saved = state
  }

  track(id: string): Track {
    const track = this.#tracks.find((t) => t.id === id)
    if (!track) throw new Error(`No track ${id}`)
    return track
  }

  trackEnd(id: string): number {
    return lastEnd(this.track(id).clips)
  }

  /**
   * one undo step: the new track list, labels and meta (an op batch commits its result this way);
   * `moved`: some of the sound plays at another time than before
   */
  commit(
    tracks: readonly Track[],
    labels: readonly Label[] = this.#labels,
    meta: ProjectMeta = this.#meta,
    moved = false,
  ): void {
    if (this.readOnly) throw new Error(READ_ONLY)
    this.#checkLimits(tracks, labels)
    this.#undo.push(this.state)
    this.#redo = []
    this.labelsGone = []
    // a change of what the file holds is a sound edit, whatever made it (One save rule)
    if (this.soundDiffers({ tracks, labels }, this)) this.soundEdited = true
    this.#tracks = tracks
    this.#labels = labels
    this.#meta = meta
    if (moved) this.#places = {}
  }

  /**
   * refuses an edit past what a project holds (docs/format/gladaudio.md, Limits), so its Save
   * never has to; a sound opened past a limit takes every edit that adds nothing to it
   */
  #checkLimits(tracks: readonly Track[], labels: readonly Label[]): void {
    const clips = (list: readonly Track[]) => list.reduce((n, t) => n + t.clips.length, 0)
    const sounds = (list: readonly Track[]) =>
      new Set(list.flatMap((t) => t.clips.map((c) => c.source)).filter((s) => !isSilent(s))).size
    const points = (list: readonly Track[]) =>
      Math.max(
        0,
        ...list.flatMap((t) => [t.curves?.volume, t.curves?.pan].map((c) => c?.length ?? 0)),
      )
    const hours = (list: readonly Track[]) =>
      list.reduce((last, t) => Math.max(last, lastEnd(t.clips)), 0) / this.sampleRate / 3600
    const check = (now: number, before: number, most: number, what: string) => {
      if (now > most && now > before)
        throw new OpError(`a project holds no more than ${most} ${what}`, 'out_of_range')
    }
    check(labels.length, this.#labels.length, LIMITS.labels, 'labels')
    if (tracks === this.#tracks) return
    check(tracks.length, this.#tracks.length, LIMITS.tracks, 'tracks')
    check(clips(tracks), clips(this.#tracks), LIMITS.clips, 'clips')
    check(points(tracks), points(this.#tracks), LIMITS.curvePoints, 'points in a curve')
    check(sounds(tracks), sounds(this.#tracks), LIMITS.sources, 'separate sounds')
    check(hours(tracks), hours(this.#tracks), LIMITS.timelineSeconds / 3600, 'hours of sound')
  }

  /** one undo step: the project's tags replaced */
  setMeta(meta: ProjectMeta): void {
    this.commit(this.#tracks, this.#labels, meta)
  }

  /** one undo step: the labels replaced, sorted by time */
  setLabels(labels: readonly Label[]): void {
    this.commit(
      this.#tracks,
      [...labels].sort((a, b) => a.at - b.at || a.end - b.end),
    )
  }

  /** a label id no label has yet */
  nextLabelId(): string {
    let n = this.#labels.length + 1
    while (this.#labels.some((l) => l.id === `l${n}`)) n++
    return `l${n}`
  }

  /**
   * `moves`: what the edit did to the timeline, for the track's curves and the labels. Beside another track the labels stay: its
   * sound does, and a label is of the timeline, not of a track.
   */
  #withClips(id: string, clips: readonly Clip[], ...moves: Moved[]): void {
    const before = this.#labels
    const labels = this.#tracks.length > 1 ? before : moves.reduce(movedLabels, before)
    this.commit(
      this.#tracks.map((t) =>
        t.id === id
          ? { ...t, clips, ...(t.curves ? { curves: moves.reduce(movedCurves, t.curves) } : {}) }
          : t,
      ),
      labels,
      this.#meta,
      moves.some(movesSound),
    )
    this.labelsGone = goneLabels(before, labels)
  }

  /** the current state and up to `count - 1` before it, the latest last */
  recent(count: number): Snapshot[] {
    return [...this.#undo.slice(Math.max(0, this.#undo.length - count + 1)), this.state]
  }

  /** the state a redo would bring back */
  get next(): Snapshot | undefined {
    return this.#redo.at(-1)
  }

  /** the latest `count` steps become one (docs/spec/ai.md, Hear an AI edit before it is kept) */
  join(count: number): void {
    this.#undo.splice(this.#undo.length - count + 1)
  }

  undo(): boolean {
    const previous = this.#undo.pop()
    if (!previous) return false
    this.#redo.push(this.state)
    this.#restore(previous)
    return true
  }

  redo(): boolean {
    const next = this.#redo.pop()
    if (!next) return false
    this.#undo.push(this.state)
    this.#restore(next)
    return true
  }

  #restore(state: Snapshot): void {
    // an undo or redo back to the saved sound is no sound edit (the same rule as `dirty`)
    this.soundEdited = this.soundDiffers(state, this.#saved)
    this.labelsGone = []
    this.#tracks = state.tracks
    this.#labels = state.labels
    this.#meta = state.meta
    this.#places = state.places
  }

  /** the samples of a track's [from, to), as new buffers */
  renderTrack(id: string, from: number, to: number): Channels {
    return renderClips(this.track(id).clips, this.channelCount, from, to)
  }

  copy(id: string, from: number, to: number): Clipboard {
    const clips = splitAt(splitAt(this.track(id).clips, from), to)
      .filter((c) => c.at >= from && end(c) <= to)
      .map((c) => ({ ...c, at: c.at - from }))
    return { clips, length: to - from }
  }

  cut(id: string, from: number, to: number): Clipboard {
    const clip = this.copy(id, from, to)
    this.remove(id, from, to)
    return clip
  }

  paste(id: string, at: number, clip: Clipboard): void {
    const clips = at >= this.trackEnd(id) ? clipsTo(clip.clips, clip.length) : clip.clips
    const played = this.#tracks.flatMap((t) => t.clips.map((c) => c.source))
    const sources = new Map(clips.map((c) => [c.source, pastedSource(c.source, played)]))
    const placed = clips.map((c) => ({ ...c, source: sources.get(c.source)!, at: c.at + at }))
    this.#withClips(id, [...opened(this.track(id).clips, at, clip.length), ...placed], {
      from: at,
      to: at,
      length: clip.length,
    })
  }

  /** `to`, or Infinity where nothing of the track follows it */
  #allAfter(id: string, to: number): number {
    return to >= this.trackEnd(id) ? Infinity : to
  }

  /** Delete: the range goes and what follows moves up */
  remove(id: string, from: number, to: number): void {
    const last = this.trackEnd(id)
    const length = last - Math.max(0, Math.min(to, last) - from)
    this.#withClips(id, clipsTo(without(this.track(id).clips, from, to, true), length), {
      from,
      to: this.#allAfter(id, to),
      length: 0,
    })
  }

  /** keep only [from, to), moved to the start; a silence at its end, which has no clip, too */
  trim(id: string, from: number, to: number): void {
    this.#withClips(
      id,
      clipsTo(this.copy(id, from, to).clips, Math.min(to, this.trackEnd(id)) - from),
      ...(to < this.trackEnd(id) ? [{ from: to, to: Infinity, length: 0 }] : []),
      { from: 0, to: from, length: 0 },
    )
  }

  split(id: string, at: number): void {
    this.#withClips(id, splitAt(this.track(id).clips, at))
  }

  /** the range becomes silent and keeps its length, also at the track's end (a silent clip) */
  silence(id: string, from: number, to: number): void {
    const clips = this.track(id).clips
    this.#withClips(id, clipsTo(without(clips, from, to, false), this.trackEnd(id)))
  }

  /** the track ends at `frames`: the sound past it cut, or silence added up to it */
  setTrackLength(id: string, frames: number): void {
    const cut = { from: frames, to: Infinity, length: 0 }
    this.#withClips(
      id,
      clipsTo(this.track(id).clips, frames),
      ...(frames < this.trackEnd(id) ? [cut] : []),
    )
  }

  /** new samples at `at` (an import, a join at the end, a recording) */
  insert(id: string, at: number, channels: Channels): void {
    const length = channels[0]?.length ?? 0
    this.paste(id, at, { clips: [{ source: channels, offset: 0, length, at: 0 }], length })
  }

  /** run `fn` on a copy of [from, to) and put its result, of any length, in its place */
  effect(id: string, from: number, to: number, fn: (channels: Channels) => Channels): void {
    this.replace(id, from, to, fn(this.renderTrack(id, from, to)))
  }

  /** [from, to) replaced by these samples, of any length; `how`: they are the same sound */
  replace(
    id: string,
    from: number,
    to: number,
    channels: Channels,
    how?: 'stretched' | 'reversed',
  ): void {
    const length = channels[0]?.length ?? 0
    const clips = opened(without(this.track(id).clips, from, to, true), from, length)
    if (length) clips.push({ source: channels, offset: 0, length, at: from })
    this.#withClips(id, clips, { from, to, length, how })
  }

  /** new samples mixed on top at `at`: nothing moves (overlapping clips sum in renderClips) */
  overlay(id: string, at: number, channels: Channels): void {
    const length = channels[0]?.length ?? 0
    if (!length) return
    this.#withClips(id, [...this.track(id).clips, { source: channels, offset: 0, length, at }])
  }

  /**
   * every clip of `old` plays `next` from now on, where and as it was cut: one that ran to the
   * end of `old` runs to the end of `next`, one past that end goes; nothing else moves. A file
   * imported twice is one sound, as it is once the project was saved.
   */
  replaceSource(old: Channels, next: Channels): void {
    keepVersion(old, next)
    const file = sourceMediaOf(old)?.bytes
    const played = new Set([old])
    for (const { source } of file ? this.#tracks.flatMap((t) => t.clips) : []) {
      const bytes = played.has(source) ? undefined : sourceMediaOf(source)?.bytes
      if (bytes && sameBytes(bytes, file!)) played.add(source)
    }
    const was = old[0]?.length ?? 0
    const now = next[0]?.length ?? 0
    const swap = (clip: Clip): Clip[] => {
      if (!played.has(clip.source)) return [clip]
      const room = now - clip.offset
      const length = clip.offset + clip.length === was ? room : Math.min(clip.length, room)
      if (length <= 0) return []
      const { fadeIn, fadeOut, ...rest } = clip
      const fin = fadeWithin(fadeIn, length)
      const fout = fadeWithin(fadeOut, length - (fin?.length ?? 0))
      return [
        {
          ...rest,
          source: next,
          length,
          ...(fin ? { fadeIn: fin } : {}),
          ...(fout ? { fadeOut: fout } : {}),
        },
      ]
    }
    this.commit(
      this.#tracks.map((t) =>
        t.clips.some((c) => played.has(c.source)) ? { ...t, clips: t.clips.flatMap(swap) } : t,
      ),
      this.#labels,
      this.#meta,
      true,
    )
  }

  addTrack(name: string, clips: readonly Clip[] = []): Track {
    let n = this.#tracks.length + 1
    while (this.#tracks.some((t) => t.id === `t${n}`)) n++
    const track = AudioDoc.newTrack(name, clips, `t${n}`)
    this.commit([...this.#tracks, track])
    return track
  }

  removeTrack(id: string): void {
    const tracks = this.#tracks.filter((t) => t.id !== id)
    // what is left may be another sound, which has none of the file's places
    this.commit(tracks, this.#labels, this.#meta, true)
  }

  setTrack(id: string, patch: TrackPatch): void {
    this.commit(this.#tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  }
}

/**
 * A fade's gain at frame `i` of its `n` (docs/format/gladaudio.md, Clips): `linear`
 * `i / (n − 1)` (Fade in), `equalPower` `sin(π/2 · (i + ½) / n)` (Crossfade), `s` half a
 * cosine over `i / (n − 1)`; an unknown curve is linear. A fade out reads it from its end.
 */
export function fadeGain(curve: string | undefined, i: number, n: number): number {
  if (curve === 'equalPower') return Math.sin((Math.PI / 2) * ((i + 0.5) / n))
  const x = n > 1 ? i / (n - 1) : 0
  return curve === 's' ? 0.5 - 0.5 * Math.cos(Math.PI * x) : x
}

/** the gain of a clip's frame `k` (from its start): its volume times its fades */
function clipGain(clip: Clip, k: number): number {
  let g = clip.volume ?? 1
  const fin = clip.fadeIn
  if (fin && k < fin.length) g *= fadeGain(fin.curve, k, fin.length)
  const fout = clip.fadeOut
  const left = clip.length - 1 - k
  if (fout && left < fout.length) g *= fadeGain(fout.curve, left, fout.length)
  return g
}

/** the most samples a mix or a rendered track may hold at once: 4 GiB of 32-bit floats */
const MIX_BYTES = 4 * 1024 ** 3

/**
 * A mix or render longer than memory holds (docs/format/gladaudio.md, Limits): refused before
 * anything is allocated; the project still opens and edits.
 */
/**
 * what the MP3 encoder says of a sound past its WebAssembly memory (docs/spec/audio.md, Long
 * actions): a message, not a class, as it comes back from the encode Worker
 */
export const MP3_TOO_LONG = 'This sound is too long to save as MP3. Save it as FLAC or WAV.'

export class MixTooLongError extends Error {
  readonly code = 'mix_too_long'
  constructor() {
    super('This project is too long to mix in memory')
    this.name = 'MixTooLongError'
  }
}

/** refuse, before allocating, `frames` of `channels` past the mix limit */
export function assertMixable(frames: number, channels: number): void {
  if (Math.max(0, frames) * channels * 4 > MIX_BYTES) throw new MixTooLongError()
}

/**
 * the sum of the clips over [from, to), mono sources on every channel, each clip's gain and
 * fades applied; a silent clip adds nothing
 */
export function renderClips(
  clips: readonly Clip[],
  channelCount: number,
  from: number,
  to: number,
): Channels {
  assertMixable(to - from, channelCount)
  const out = Array.from({ length: channelCount }, () => new Float32Array(Math.max(0, to - from)))
  addClips(out, clips, from, to)
  return out
}

/**
 * Adds the clips over [from, to) into `out` (frame 0 of `out` is `from`), mono sources on
 * every channel, each clip's gain and fades applied, times `gain(c)` per channel and
 * `weight[i]` per frame when given; a silent clip adds nothing. The mix adds a track's clips
 * straight into its output with it, so a long mix holds no buffer per track.
 */
export function addClips(
  out: Channels,
  clips: readonly Clip[],
  from: number,
  to: number,
  gain: (c: number) => number = () => 1,
  weight?: Float32Array,
): void {
  for (const clip of clips) {
    const a = Math.max(from, clip.at)
    const b = Math.min(to, end(clip))
    if (a >= b || isSilent(clip.source)) continue
    const shaped = (clip.volume ?? 1) !== 1 || clip.fadeIn || clip.fadeOut
    for (let c = 0; c < out.length; c++) {
      const source = clip.source[Math.min(c, clip.source.length - 1)]!
      const start = clip.offset + a - clip.at
      const target = out[c]!
      const span = source.subarray(start, start + b - a)
      const g = gain(c)
      const at = a - from
      for (let i = 0; i < span.length; i++)
        target[at + i]! +=
          span[i]! *
          g *
          (shaped ? clipGain(clip, a - clip.at + i) : 1) *
          (weight ? weight[at + i]! : 1)
    }
  }
}
