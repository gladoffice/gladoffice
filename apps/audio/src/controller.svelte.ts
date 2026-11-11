// SPDX-License-Identifier: Apache-2.0
/**
 * The Audio editor's state and commands (docs/spec/audio.md, Editor): the document, the
 * selection, the view, the transport and recording. The components only draw it.
 */
import {
  AudioDoc,
  mix,
  remap,
  resample,
  type Channels,
  type Clipboard,
  type TrackPatch,
} from '@gladoffice/audio-core'
import { decodeAudio } from './decode'
import type { Effect } from './effects'
import { en, text, uiLang, type Key, type Strings } from './i18n'
import { Player } from './player'
import type { Recording } from './recorder'

export interface Selection {
  track: string
  /** frames; start === end is the cursor */
  start: number
  end: number
}

/** seconds of a preview */
const PREVIEW = 10

export class AudioController {
  /** the document; `version` changes whenever it does */
  doc: AudioDoc
  version = $state(0)
  strings = $state.raw<Strings>(en)
  lang = $state('en')
  selection = $state<Selection>({ track: '', start: 0, end: 0 })
  /** frames per pixel */
  zoom = $state(1)
  /** the frame at the left edge */
  scroll = $state(0)
  playing = $state(false)
  playhead = $state(0)
  loop = $state(false)
  /** the UI theme: the waveforms redraw in its colours */
  theme = $state('light')
  recording = $state(false)
  level = $state(0)
  busy = $state(false)
  message = $state('')
  noiseProfile = $state.raw<Channels | undefined>(undefined)
  clipboard: Clipboard | undefined
  player = new Player()
  #recording: Recording | undefined
  #frame = 0
  #mixed: { tracks: unknown; channels: Channels } | undefined

  constructor(
    doc: AudioDoc,
    /** after every change to the document */
    readonly onChange: () => void,
    readonly onPlaying: (playing: boolean) => void,
    readonly pickFile: () => Promise<File | null>,
  ) {
    this.doc = doc
    this.selection = { track: doc.tracks[0]?.id ?? '', start: 0, end: 0 }
    this.player.onEnded = () => this.#stopped()
  }

  t(key: Key, params?: Record<string, string | number>): string {
    return text(this.strings, uiLang(this.lang), key, params)
  }

  get rate(): number {
    return this.doc.sampleRate
  }

  /** the selected range, or the whole track when only the cursor is placed */
  range(): [number, number] {
    const { start, end, track } = this.selection
    return start < end ? [start, end] : [0, this.#trackEnd(track)]
  }

  get hasRange(): boolean {
    return this.selection.start < this.selection.end
  }

  #trackEnd(id: string): number {
    return this.doc.tracks.some((t) => t.id === id) ? this.doc.trackEnd(id) : 0
  }

  #changed(): void {
    this.version++
    const ids = this.doc.tracks.map((t) => t.id)
    if (!ids.includes(this.selection.track))
      this.selection = { track: ids[0] ?? '', start: 0, end: 0 }
    this.onChange()
  }

  /** run an edit on the selected track */
  #edit(fn: (id: string) => void): void {
    if (!this.selection.track) return
    this.stop()
    fn(this.selection.track)
    this.#changed()
  }

  /** the selection; the playhead follows its start while stopped */
  select(selection: Selection): void {
    this.selection = selection
    if (!this.playing) this.playhead = selection.start
  }

  selectAll(): void {
    this.select({ ...this.selection, start: 0, end: this.#trackEnd(this.selection.track) })
  }

  cursorTo(frame: number): void {
    this.select({ ...this.selection, start: frame, end: frame })
  }

  copy(): void {
    if (this.hasRange) this.clipboard = this.doc.copy(this.selection.track, ...this.range())
  }

  cut(): void {
    if (!this.hasRange) return
    const [a, b] = this.range()
    this.#edit((id) => (this.clipboard = this.doc.cut(id, a, b)))
    this.cursorTo(a)
  }

  paste(): void {
    const clip = this.clipboard
    if (!clip) return
    const at = this.selection.start
    this.#edit((id) => {
      if (this.hasRange) this.doc.remove(id, ...this.range())
      this.doc.paste(id, at, clip)
    })
    this.select({ ...this.selection, start: at, end: at + clip.length })
  }

  remove(): void {
    if (!this.hasRange) return
    const [a, b] = this.range()
    this.#edit((id) => this.doc.remove(id, a, b))
    this.cursorTo(a)
  }

  trim(): void {
    if (!this.hasRange) return
    const [a, b] = this.range()
    this.#edit((id) => this.doc.trim(id, a, b))
    this.select({ ...this.selection, start: 0, end: b - a })
  }

  split(): void {
    this.#edit((id) => this.doc.split(id, this.selection.start))
  }

  silence(): void {
    if (!this.hasRange) return
    this.#edit((id) => this.doc.silence(id, ...this.range()))
  }

  undo(): void {
    this.stop()
    if (this.doc.undo()) this.#changed()
  }

  redo(): void {
    this.stop()
    if (this.doc.redo()) this.#changed()
  }

  /** a file decoded to the document's rate and channel count */
  async #load(file: Blob): Promise<Channels | undefined> {
    this.busy = true
    this.message = ''
    try {
      const decoded = await decodeAudio(new Uint8Array(await file.arrayBuffer()))
      return remap(resample(decoded.channels, decoded.sampleRate, this.rate), this.doc.channelCount)
    } catch {
      this.message = this.t('cannotDecode', { name: (file as File).name ?? '' })
      return undefined
    } finally {
      this.busy = false
    }
  }

  /** Join: a file after the end of the selected track */
  async join(): Promise<void> {
    const file = await this.pickFile()
    const channels = file && (await this.#load(file))
    if (channels) this.#edit((id) => this.doc.insert(id, this.doc.trackEnd(id), channels))
  }

  #newTrack(name: string, channels: Channels, at: number): void {
    const length = channels[0]?.length ?? 0
    this.stop()
    const track = this.doc.addTrack(name, [{ source: channels, offset: 0, length, at }])
    this.#changed()
    this.select({ track: track.id, start: at, end: at + length })
  }

  addTrack(): void {
    this.stop()
    const track = this.doc.addTrack(this.t('trackName', { n: this.doc.tracks.length + 1 }))
    this.#changed()
    this.select({ track: track.id, start: 0, end: 0 })
  }

  async importAudio(): Promise<void> {
    const file = await this.pickFile()
    const channels = file && (await this.#load(file))
    if (channels) this.#newTrack(file.name.replace(/\.[^.]+$/, ''), channels, this.selection.start)
  }

  removeTrack(id: string): void {
    this.stop()
    this.doc.removeTrack(id)
    this.#changed()
  }

  setTrack(id: string, patch: TrackPatch): void {
    this.doc.setTrack(id, patch)
    this.#changed()
    if (this.playing) this.play()
  }

  /** an effect on the selection (or the whole track), one undo step */
  async applyEffect(effect: Effect, values: number[]): Promise<void> {
    const [a, b] = this.range()
    if (b <= a) return
    this.stop()
    this.busy = true
    try {
      const out = await effect.run(
        this.doc.renderTrack(this.selection.track, a, b),
        this.rate,
        values,
        this.noiseProfile,
      )
      this.doc.replace(this.selection.track, a, b, out)
      this.select({ ...this.selection, start: a, end: a + (out[0]?.length ?? 0) })
      this.#changed()
    } finally {
      this.busy = false
    }
  }

  /** up to ten seconds of the selection with the effect, played once */
  async preview(effect: Effect, values: number[]): Promise<void> {
    const [a, b] = this.range()
    if (b <= a) return
    this.stop()
    this.busy = true
    try {
      const part = this.doc.renderTrack(
        this.selection.track,
        a,
        Math.min(b, a + PREVIEW * this.rate),
      )
      this.#play(await effect.run(part, this.rate, values, this.noiseProfile), 0)
    } finally {
      this.busy = false
    }
  }

  takeNoiseProfile(): void {
    if (this.hasRange)
      this.noiseProfile = this.doc.renderTrack(this.selection.track, ...this.range())
  }

  /** the mix, made again only after an edit */
  #mix(): Channels {
    if (this.#mixed?.tracks !== this.doc.tracks)
      this.#mixed = { tracks: this.doc.tracks, channels: mix(this.doc) }
    return this.#mixed.channels
  }

  #play(channels: Channels, from: number, loop?: [number, number]): void {
    this.player.play(channels, this.rate, from, loop)
    if (!this.player.playing) return
    this.playing = true
    this.onPlaying(true)
    const tick = () => {
      this.playhead = this.player.position()
      this.#frame = requestAnimationFrame(tick)
    }
    tick()
  }

  /** from the playhead; round and round the selection with Loop */
  play(): void {
    const loop = this.loop && this.hasRange ? this.range() : undefined
    const from = this.playing ? this.player.position() : this.playhead
    this.player.stop()
    this.#play(this.#mix(), loop ? loop[0] : from >= this.doc.length ? 0 : from, loop)
  }

  pause(): void {
    if (!this.playing) return
    this.playhead = this.player.position()
    this.player.stop()
    this.#stopped()
  }

  togglePlay(): void {
    if (this.playing) this.pause()
    else this.play()
  }

  /** stop and go back to the cursor */
  stop(): void {
    this.player.stop()
    this.#stopped()
    this.playhead = this.selection.start
  }

  #stopped(): void {
    cancelAnimationFrame(this.#frame)
    if (this.playing) {
      this.playing = false
      this.onPlaying(false)
    }
  }

  async toggleRecord(): Promise<void> {
    if (this.#recording) {
      const recording = this.#recording
      this.#recording = undefined
      this.recording = false
      const channels = await this.#load(await recording.stop())
      if (channels)
        this.#newTrack(
          this.t('recordingName', { n: this.doc.tracks.length + 1 }),
          channels,
          this.selection.start,
        )
      return
    }
    this.stop()
    this.message = ''
    try {
      const { startRecording } = await import('./recorder')
      this.#recording = await startRecording((level) => (this.level = level))
      this.recording = true
    } catch {
      this.message = this.t('noMicrophone')
    }
  }

  dispose(): void {
    this.stop()
    void this.#recording?.stop()
    this.player.dispose()
  }
}
