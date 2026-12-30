// SPDX-License-Identifier: Apache-2.0
/**
 * The Audio editor's state and commands (docs/spec/audio.md, Editor): the document, the
 * selection, the view, the transport and recording. The components only draw it. Every
 * edit is an op of the shared catalogue (`@gladoffice/audio-core/ops`, docs/spec/audio.md,
 * AI), as the agent's edits are.
 */
import {
  type AudioDoc,
  MixTooLongError,
  type Channels,
  type Label,
  type Clipboard,
  type TrackPatch,
} from '@gladoffice/audio-core'
import {
  applyAudioOpsSync,
  prepareAudioOps,
  timing,
  type AudioOpEnv,
  type AudioOpModules,
  type AudioOpsResult,
} from '@gladoffice/audio-core/ops'
import { LIMITS } from '@gladoffice/audio-core/project-fields'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import type { EditorContext, LibraryApply } from '@gladoffice/platform'
import { COMPARED, documentEdits } from '@gladoffice/platform/document-edits'
import { inSlices } from '@gladoffice/platform/slices'
import { untilAborted, wholePercents } from '@gladoffice/platform/worker-task'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { effectOp, type Effect } from './effects'
import { en, text, uiLang, type Key, type Strings } from './i18n'
import { Player } from './player'
import type { Recording } from './recorder'
import {
  cancelled,
  HeardMix,
  PREVIEW,
  speechOp,
  takeOps,
  taskText,
  type Heard,
  type Selection,
  type SpeechMade,
  type Task,
} from './controller-parts'

// the effect runner and its Worker load with the first effect, not at Audio's opening
const effectRun = () => import('./effect-run')

/** frames whose copy to the player alone would hold the page (about 100 s) */
const LONG = 5_000_000

type Land = (write: () => AudioOpsResult) => AudioOpsResult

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
  /** Pause stopped it part-way: Play goes on from the playhead (docs/spec/shell.md, Playback control on the tab) */
  paused = $state(false)
  /** an effect's preview plays: nothing the tab's control can pause and resume */
  previewing = $state(false)
  playhead = $state(0)
  loop = $state(false)
  /** the UI theme: the waveforms redraw in its colours */
  theme = $state('light')
  recording = $state(false)
  /** seconds recorded so far, shown as the time while recording */
  elapsed = $state(0)
  level = $state(0)
  #busy = $state(0) // Working… holds until the last of overlapping steps ends
  get busy(): boolean {
    return this.#busy > 0
  }
  set busy(on: boolean) {
    this.#busy = Math.max(0, this.#busy + (on ? 1 : -1))
  }
  /** the long action the toolbar's status shows, with its Cancel */
  task = $state.raw<Task | null>(null)
  #message = $state('')
  /** the message is a note, not an error */
  note = $state(false)
  noiseProfile = $state.raw<Channels | undefined>(undefined)
  clipboard = $state.raw<Clipboard | undefined>(undefined)
  /** the label whose text the label strip is editing, or null (docs/spec/audio.md, Labels) */
  editingLabel = $state<string | null>(null)
  /** writes each range label's file through the shell's export (the mount sets it) */
  exportLabels: (() => Promise<void>) | undefined
  /** a take starts, or ends as a track or as its own bytes, `failed` to decode (the mount's) */
  onTake: ((recording: boolean, failed?: Blob) => void | Promise<void>) | undefined
  player = new Player()
  /** the shell's library opener (EditorContext.openLibrary), when the host has one */
  openLibrary: EditorContext['openLibrary']
  /** plays a sound effect's preview, apart from the transport */
  #audition = new Player()
  #recording: Recording | undefined
  /** aborted when the editor closes: a microphone request still pending then never records */
  #closed = new AbortController()
  /** the microphone request has not settled, or the last take is not in the document or saved */
  recordWaits = $state(false)
  #clock: ReturnType<typeof setInterval> | undefined
  #frame = 0
  #mix = new HeardMix()
  /** the Play still mixing, and the frame it will start from; Pause, Stop or a later Play ends it */
  #pending: { from: number } | undefined
  #heard: Heard | undefined

  /** The project's changes; the mount gives the ones it tells the shell. */
  edits = documentEdits({ onDirty() {} })
  /** the project as `edits` counted it last */
  #was: AudioDoc['state']

  constructor(
    doc: AudioDoc,
    /** after every change to the document */
    readonly onChange: () => void,
    readonly onPlaying: (playing: boolean) => void,
    readonly pickFile: () => Promise<File | null>,
  ) {
    this.doc = doc
    this.#was = doc.state
    this.selection = { track: doc.tracks[0]?.id ?? '', start: 0, end: 0 }
    // the sound ended where it was to stop, in front or behind (the playhead may rest there)
    this.player.onEnded = () => this.#ended(this.#playEnd)
  }

  /** the running task's step and its share done, as the toolbar and a dialog show it */
  get taskText(): string {
    return this.task ? taskText(this.task, this.lang) : ''
  }

  /** the toolbar's line: what went wrong with the last command */
  get message(): string {
    return this.#message
  }

  set message(text: string) {
    this.#message = text
    this.note = false
  }

  /** a note in the toolbar's line, cleared like a message */
  inform(text: string): void {
    this.#message = text
    this.note = true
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
    const [was, now] = [this.#was, (this.#was = this.doc.state)]
    // the model also reports what is no change of the project
    if (was.tracks !== now.tracks || was.labels !== now.labels || was.meta !== now.meta)
      this.edits.changed(COMPARED)
    this.version++
    const ids = this.doc.tracks.map((t) => t.id)
    if (!ids.includes(this.selection.track))
      this.selection = { track: ids[0] ?? '', start: 0, end: 0 }
    else {
      // within the sound (an undo can shorten the track under the cursor)
      const end = this.#trackEnd(this.selection.track)
      const { start, end: last } = this.selection
      if (last > end)
        this.select({ ...this.selection, start: Math.min(start, end), end: Math.min(last, end) })
    }
    this.onChange()
  }

  /** the ops' view of the selection, the clipboard and the noise profile */
  #env(host: Partial<AudioOpEnv> = {}): AudioOpEnv {
    return {
      selection: { ...this.selection },
      ...(this.clipboard ? { clipboard: this.clipboard } : {}),
      ...(this.noiseProfile ? { noiseProfile: this.noiseProfile } : {}),
      ...host,
    }
  }

  /** a batch's selection, clipboard and changes taken into the editor */
  #took(result: AudioOpsResult): AudioOpsResult {
    if ('failure' in result) {
      this.message = result.failure.error
      return result
    }
    this.clipboard = result.clipboard
    if (result.changed) this.#changed()
    this.select(result.selection)
    return result
  }

  /** ops with all they need at hand, as one undo step; false when one failed */
  #do(ops: Record<string, unknown>[], modules?: AudioOpModules): boolean {
    return !('failure' in this.#took(applyAudioOpsSync(this.doc, ops, this.#env(), modules)))
  }

  /** ops that need no code or file loaded (the edit commands); false when one failed */
  #run(ops: Record<string, unknown>[], modules?: AudioOpModules): boolean {
    if (!this.doc.tracks.length) return false
    this.stop()
    this.message = ''
    return this.#do(ops, modules)
  }

  /**
   * A batch of ops (docs/spec/audio.md, AI): one undo step, or nothing and the failing
   * op's index. The agent edits through this, as the effects do, with its run's `commit`.
   */
  async apply(
    ops: readonly unknown[],
    { commit = (write) => write(), ...host }: Partial<AudioOpEnv> & { commit?: Land } = {},
  ): Promise<AudioOpsResult> {
    this.stop()
    this.busy = true
    this.message = ''
    try {
      // "Working…" shows before the work holds the page (docs/spec/shell.md, Long actions)
      await nextPaint()
      const env = this.#env(host)
      const batch = await prepareAudioOps(ops, env)
      if ('failure' in batch) return this.#took(batch)
      return commit(() => this.#took(applyAudioOpsSync(this.doc, batch.ops, env, batch.modules)))
    } finally {
      this.busy = false
    }
  }

  /**
   * `work` behind its step in the toolbar's status, painted before it starts, with Cancel
   * unless `cancellable` is false (docs/spec/audio.md, Long actions). Cancel aborts the
   * signal and rejects with its AbortError at once, also for work that cannot stop.
   */
  async runTask<T>(
    label: () => string,
    work: (signal: AbortSignal, progress: (share: number) => void) => Promise<T>,
    cancellable = true,
  ): Promise<T> {
    const abort = new AbortController()
    const task: Task = { label, ...(cancellable ? { cancel: () => abort.abort() } : {}) }
    this.busy = true
    this.task = task
    try {
      await nextPaint()
      abort.signal.throwIfAborted()
      const progress = wholePercents((share) => {
        if (this.task?.label === label) this.task = { ...task, progress: share }
      })
      return await untilAborted(work(abort.signal, progress), abort.signal)
    } finally {
      this.busy = false
      this.task = null
    }
  }

  /** the range the edit commands act on, in seconds */
  #range(): { track: string; from: number; to: number } {
    const [a, b] = this.range()
    const end = this.#trackEnd(this.selection.track)
    return {
      track: this.selection.track,
      from: Math.min(a, end) / this.rate,
      to: Math.min(b, end) / this.rate,
    }
  }

  /**
   * The selection; the playhead follows its start while stopped. With `seek` (the user
   * placed the cursor: a click, Home, End, an arrow), playing goes on from the cursor.
   */
  select(selection: Selection, seek = false): void {
    this.selection = selection
    if (!this.playing) this.playhead = selection.start
    else if (seek && selection.start === selection.end) void this.play(selection.start)
  }

  selectAll(): void {
    this.select({ ...this.selection, start: 0, end: this.#trackEnd(this.selection.track) })
  }

  cursorTo(frame: number): void {
    this.select({ ...this.selection, start: frame, end: frame }, true)
  }

  copy(): void {
    if (this.hasRange) this.#run([{ op: 'copy', ...this.#range() }])
  }

  cut(): void {
    if (this.hasRange) this.#run([{ op: 'cut', ...this.#range() }])
  }

  paste(): void {
    if (this.clipboard) this.#run([{ op: 'paste', track: this.selection.track }])
  }

  remove(): void {
    if (this.hasRange) this.#run([{ op: 'delete', ...this.#range() }])
  }

  trim(): void {
    if (this.hasRange) this.#run([{ op: 'trim', ...this.#range() }])
  }

  /** the cursor is inside the selected track's sound */
  get canSplit(): boolean {
    void this.version
    const at = this.selection.start
    return at > 0 && at < this.#trackEnd(this.selection.track)
  }

  /** Crossfade needs the cursor alone, inside the sound: a part on each side of it */
  get canCrossfade(): boolean {
    return this.canSplit && !this.hasRange
  }

  /** the crossfade op at the cursor, its length in seconds */
  #crossfadeOp(length: number, at = this.selection.start) {
    return { op: 'crossfade', at: at / this.rate, length }
  }

  split(): void {
    if (this.canSplit)
      this.#run([
        { op: 'split', track: this.selection.track, at: this.selection.start / this.rate },
      ])
  }

  silence(): void {
    if (this.hasRange) this.#run([{ op: 'silence', ...this.#range() }])
  }

  /** the document's labels, in time order */
  get labels(): readonly Label[] {
    void this.version
    return this.doc.labels
  }

  /** a label at the selection, a range when it is one; its text then opens for typing */
  addLabel(): void {
    const id = this.doc.nextLabelId()
    const { start, end } = this.selection
    const text = this.t('labelName', { n: this.doc.labels.length + 1 })
    const op = { op: 'addLabel', text, at: start / this.rate, to: end / this.rate }
    if (this.#run([op])) this.editingLabel = id
  }

  /** a label's text, or its place in frames (a range keeps its length), as one undo step */
  setLabel(id: string, patch: { text?: string; at?: number }): void {
    const old = this.doc.labels.find((l) => l.id === id)
    if (!old) return
    const text = patch.text?.trim()
    const same = (text === undefined || text === old.text) && (patch.at ?? old.at) === old.at
    if (same || text === '') return
    const at = patch.at === undefined ? {} : { at: patch.at / this.rate }
    this.#run([{ op: 'setLabel', label: id, ...(text ? { text } : {}), ...at }])
  }

  removeLabel(id: string): void {
    this.#run([{ op: 'removeLabel', label: id }])
  }

  /** a label's place selected on the selected track (a point places the cursor) */
  selectLabel(id: string): void {
    const label = this.doc.labels.find((l) => l.id === id)
    if (!label) return
    const end = this.#trackEnd(this.selection.track)
    this.select({
      ...this.selection,
      start: Math.min(label.at, end),
      end: Math.min(label.end, end),
    })
  }

  undo(): void {
    this.stop()
    if (this.doc.undo()) this.#changed()
  }

  redo(): void {
    this.stop()
    if (this.doc.redo()) this.#changed()
  }

  /** a file decoded to the document's rate and channel count; "Decoding…" with Cancel, or
   * without it for a recording, which must not be lost */
  async #load(file: Blob, cancellable = true): Promise<Channels | undefined> {
    this.message = ''
    let bytes = new Uint8Array()
    // out of the first open (docs/spec/audio.md, Budgets)
    let decoder: typeof import('./decode') | undefined
    try {
      return await this.runTask(
        () => this.t('decoding'),
        async (signal) => {
          decoder = await import('./decode')
          // a Cancel during the load or the read starts no decoding
          signal.throwIfAborted()
          bytes = new Uint8Array(await file.arrayBuffer())
          signal.throwIfAborted()
          const decoded = await decoder.decodeAudio(bytes, { signal })
          signal.throwIfAborted()
          // read before the decoded buffers move to the encode Worker
          const source = {
            rate: decoded.sampleRate,
            channels: decoded.channels.length,
            frames: decoded.channels[0]?.length ?? 0,
          }
          const { prepare } = await import('./encode/save')
          const channels = await prepare(
            decoded.channels,
            decoded.sampleRate,
            this.doc.channelCount,
            this.rate,
            signal,
          )
          // a project keeps the file's own bytes when its reader takes them back the same
          // (docs/format/gladaudio.md, Media), judged by the bytes, never the name; a
          // project's mix and a video's sound are written as render sources
          const name = (file as File).name ?? ''
          if (!decoded.mixed)
            (await import('@gladoffice/audio-core/source-keep')).keepImported(channels, {
              bytes,
              ...source,
              ...(name ? { name } : { origin: 'recording' }),
            })
          return channels
        },
        cancellable,
      )
    } catch (error) {
      // a project imported as its mix may be too long to mix in memory
      if (error instanceof MixTooLongError) this.message = this.t('mixTooLong')
      else if (!cancelled(error))
        // a decoder that did not load says why, and the next try loads it again
        this.message = decoder
          ? this.t(decoder.decodeFailure(bytes, error), { name: (file as File).name ?? '' })
          : error instanceof Error
            ? error.message
            : String(error)
      return undefined
    }
  }

  /** Join: a file after the end of the selected track */
  async join(): Promise<void> {
    const file = await this.pickFile()
    const channels = file && (await this.#load(file))
    if (channels)
      this.#run([{ op: 'join', track: this.selection.track, file: file.name }], {
        files: new Map([[file.name, channels]]),
      })
  }

  #newTrack(name: string, channels: Channels, at: number): void {
    this.stop()
    this.message = ''
    this.#do([{ op: 'addTrack', name, file: name, at: at / this.rate }], {
      files: new Map([[name, channels]]),
    })
  }

  addTrack(): void {
    this.stop()
    this.#do([{ op: 'addTrack', name: this.t('trackName', { n: this.doc.tracks.length + 1 }) }])
  }

  async importAudio(): Promise<void> {
    const file = await this.pickFile()
    const channels = file && (await this.#load(file))
    if (!channels) return
    const name = [...file.name.replace(/\.[^.]+$/, '')].slice(0, LIMITS.trackName).join('')
    this.#newTrack(name, channels, this.selection.start)
  }

  /** a built-in sound effect, rendered at the document's rate, played once on its own */
  async previewSound(id: SfxId): Promise<void> {
    const { renderSfx } = await import('@gladoffice/music-core/sfx')
    this.#audition.play([renderSfx(id, this.rate)], this.rate, 0)
  }

  /**
   * A built-in sound effect as a clip at the playhead on the selected track, one undo step
   * (docs/spec/audio.md, Sound effects); with no track, a new one named `name`.
   */
  async insertSound(id: SfxId, name: string): Promise<boolean> {
    const result = await this.apply([this.#soundOp(id, name)])
    return !('failure' in result)
  }

  /** the insertSound op at the cursor (the playhead while playing), as the popover puts it */
  #soundOp(id: SfxId, name: string): Record<string, unknown> {
    const at = this.playing ? this.player.position() : this.selection.start
    return {
      op: 'insertSound',
      sound: id,
      at: at / this.rate,
      ...(this.doc.tracks.length ? {} : { name }),
    }
  }

  /**
   * A library sound (libraries.md, 3 and 5): its code loaded, changing nothing, then the step
   * that puts it in at the cursor as insertSound does, one undo step; the shell runs the step
   * only while the file is writable. False when the sound cannot be made.
   */
  async prepareSound(id: SfxId, name: string): Promise<LibraryApply | false> {
    const prepared = await prepareAudioOps([this.#soundOp(id, name)])
    if ('failure' in prepared) return false
    return () => {
      // a read-only project takes nothing, and its playback goes on (review r6)
      if (this.doc.readOnly) return false
      // the place first: stopping moves the playhead back to the selection
      const ops = [this.#soundOp(id, name)]
      this.stop()
      this.message = ''
      return this.#do(ops, prepared.modules)
    }
  }

  /**
   * Insert speech… (docs/spec/tts.md, 8): the speech dialog, loaded on use, then the speech
   * in at the cursor (the playhead while playing), one undo step; false when cancelled.
   */
  async insertSpeech(target?: HTMLElement): Promise<boolean> {
    const at = this.playing ? this.player.position() : this.selection.start
    const { openSpeechDialog } = await import('@gladoffice/tts-ui')
    const result = await openSpeechDialog({
      mode: 'insert',
      lang: this.lang,
      ...(target ? { target } : {}),
    })
    return result ? this.putSpeech(result, at) : false
  }

  /** speech made by the dialog, through the `tts` op at frame `at`: one undo step */
  putSpeech(result: SpeechMade, at = this.selection.start): boolean {
    this.stop()
    this.message = ''
    const spoken = { ...result.speech }
    const name = this.doc.tracks.length ? {} : { name: this.t('speechTrack') }
    const op = { ...speechOp(result), at: at / this.rate, ...name }
    return this.#do([op], { speech: () => spoken })
  }

  removeTrack(id: string): void {
    this.#run([{ op: 'removeTrack', track: id }])
  }

  setTrack(id: string, patch: TrackPatch): void {
    const ducking = 'ducking' in patch ? { ducking: patch.ducking ?? null } : {}
    this.trackOp({ op: 'setTrack', track: id, ...patch, ...ducking })
  }

  /** an op on a track's place in the mix, heard at once */
  trackOp(op: object): void {
    const playing = this.playing
    this.#took(applyAudioOpsSync(this.doc, [op], this.#env()))
    if (playing) void this.play()
  }

  /**
   * An effect on the selection (or the whole track), one undo step: its op on a copy of
   * the part in a Worker, with its step, its share done and Cancel (docs/spec/audio.md,
   * Long actions). False when it failed, was cancelled or its track changed meanwhile.
   */
  async applyEffect(effect: Effect, values: number[]): Promise<boolean> {
    // at the cursor, not on a range: quick, on the page
    if (effect.op === 'crossfade')
      return (
        this.canCrossfade &&
        this.#run([{ track: this.selection.track, ...this.#crossfadeOp(values[0]!) }])
      )
    const track = this.selection.track
    const end = this.#trackEnd(track)
    const [a, b] = this.range().map((frame) => Math.min(frame, end)) as [number, number]
    if (b <= a) return true
    this.stop()
    this.message = ''
    const op = effectOp(effect, values)
    const clips = () => this.doc.tracks.find((t) => t.id === track)?.clips
    const before = clips()
    try {
      const out = await this.runTask(
        () => this.t('applyingEffect', { effect: this.t(effect.id) }),
        async (signal, progress) =>
          (await effectRun()).runEffect(
            {
              part: this.doc.renderTrack(track, a, b),
              rate: this.rate,
              op,
              ...(this.noiseProfile ? { noiseProfile: this.noiseProfile } : {}),
            },
            { signal, progress },
          ),
      )
      // Undo, Cut or Paste meanwhile: the result fits no part of the track any more
      if (clips() !== before) {
        this.message = this.t('effectOutdated', { effect: this.t(effect.id) })
        return false
      }
      this.doc.replace(track, a, b, out, timing(op.op))
      this.#changed()
      this.select({ track, start: a, end: a + (out[0]?.length ?? 0) })
      return true
    } catch (error) {
      if (!cancelled(error)) this.message = error instanceof Error ? error.message : String(error)
      return false
    }
  }

  /**
   * up to ten seconds of the selection with the effect, played once; a crossfade with two
   * seconds on each side of it
   */
  async preview(effect: Effect, values: number[]): Promise<void> {
    const cursor = this.selection.start
    const crossfade = effect.op === 'crossfade'
    if (crossfade && !this.canCrossfade) return
    const around = crossfade ? Math.round((values[0]! + 2) * this.rate) : 0
    const [a, b] = crossfade
      ? [
          Math.max(0, cursor - around),
          Math.min(this.#trackEnd(this.selection.track), cursor + around),
        ]
      : this.range()
    if (b <= a) return
    this.stop()
    // as a Play still mixing: a Stop, or the dialog's close, before it is ready wins
    const pending = (this.#pending = { from: this.playhead })
    this.busy = true
    try {
      await nextPaint()
      const part = this.doc.renderTrack(
        this.selection.track,
        a,
        crossfade ? b : Math.min(b, a + PREVIEW * this.rate),
      )
      // the same op on a copy of the part, outside the document and its history
      const out = await (
        await effectRun()
      ).effectOnPart({
        part,
        rate: this.rate,
        op: crossfade ? this.#crossfadeOp(values[0]!, cursor - a) : effectOp(effect, values),
        ...(this.noiseProfile ? { noiseProfile: this.noiseProfile } : {}),
      })
      if (pending === this.#pending) this.#play(out, 0, undefined, undefined, true)
    } catch (error) {
      if (pending !== this.#pending) return
      this.#pending = undefined
      this.message = error instanceof Error ? error.message : String(error)
    } finally {
      this.busy = false
    }
  }

  takeNoiseProfile(): void {
    if (this.hasRange)
      this.noiseProfile = this.doc.renderTrack(this.selection.track, ...this.range())
  }

  /** makes the mix, and the player's copy of it */
  *#prepare(): Generator<void, void> {
    yield* this.player.load(yield* this.#mix.make(this.doc), this.rate)
  }

  /** `#prepare`, again after an edit in between, while `pending` is the Play to come */
  *#prepareFor(pending: object): Generator<void, void> {
    for (let tracks; tracks !== this.doc.tracks;) {
      tracks = this.doc.tracks
      const steps = this.#prepare()
      while (tracks === this.doc.tracks && !steps.next().done) {
        yield
        if (pending !== this.#pending) return
      }
    }
  }

  /** the frame a playing sound stops at by itself: the selection's end, else the sound's */
  #playEnd = 0
  #play(
    channels: Channels,
    from: number,
    loop?: [number, number],
    until?: number,
    preview = false,
    /** where the played range starts (a selection played once), for the tab's seeks */
    start = 0,
  ): void {
    // one animation loop at a time, whatever starts the next playback
    cancelAnimationFrame(this.#frame)
    this.#pending = undefined
    this.#playEnd = until !== undefined && until > from ? until : (channels[0]?.length ?? 0)
    this.player.play(channels, this.rate, from, loop, until)
    if (!this.player.playing) return
    this.#heard = { channels, tracks: this.doc.tracks, loop, start, until }
    this.previewing = preview
    this.playing = true
    this.paused = false
    this.onPlaying(true)
    this.#follow()
  }

  /** the playhead follows the sound, while the tab is in front */
  #follow(): void {
    cancelAnimationFrame(this.#frame)
    if (!this.#front || !this.playing) return
    const tick = () => {
      this.playhead = this.player.position()
      this.#frame = requestAnimationFrame(tick)
    }
    tick()
  }

  #front = true
  /**
   * Behind another tab the sound and a recording go on, but the playhead, the meter and the
   * clock stop; in front they catch up (docs/spec/shell.md, Background tabs rest).
   */
  setFront(front: boolean): void {
    this.#front = front
    this.#follow()
    this.#recording?.meter(front)
    this.#tickClock()
  }

  /**
   * From the playhead; round and round the selection with Loop, else once through it to
   * its end (docs/spec/audio.md, Where am I). A mix that needs work shows "Working…"
   * first; a Stop meanwhile wins.
   */
  async play(at?: number): Promise<void> {
    const range = this.hasRange ? this.range() : undefined
    const loop = this.loop ? range : undefined
    let from = at ?? this.#pending?.from ?? (this.playing ? this.player.position() : this.playhead)
    // a selection plays from its start unless the playhead is inside it
    const inside = (frame: number) =>
      range && !loop && (frame < range[0] || frame >= range[1]) ? range[0] : frame
    from = inside(from)
    // a paused playback goes on where it paused, in its loop too, with the same sound
    // (docs/spec/shell.md, Playback control on the tab)
    const resume = this.paused && at === undefined
    const heard = this.#heard
    const same = resume && heard?.tracks === this.doc.tracks ? heard.channels : undefined
    this.player.stop()
    if (same) {
      this.#play(
        same,
        from >= this.doc.length ? 0 : from,
        loop,
        loop ? undefined : range?.[1],
        false,
        range?.[0] ?? 0,
      )
      return
    }
    try {
      const ready = this.#mix.ready(this.doc)
      if (!ready || (this.doc.length > LONG && !this.player.holds(ready, this.rate))) {
        const pending = (this.#pending = { from })
        this.player.wake()
        this.busy = true
        try {
          await nextPaint()
          if (pending !== this.#pending) return
          await inSlices(this.#prepareFor(pending))
        } finally {
          this.busy = false
        }
        if (pending !== this.#pending) return
        from = inside(pending.from)
      }
    } catch (error) {
      this.pause()
      // a timeline longer than memory mixes: said, and the project stays open to edit
      if (!(error instanceof MixTooLongError)) throw error
      this.message = this.t('mixTooLong')
      return
    }
    this.#play(
      this.#mix.ready(this.doc)!,
      loop && !resume ? loop[0] : from >= this.doc.length ? 0 : from,
      loop,
      loop ? undefined : range?.[1],
      false,
      range?.[0] ?? 0,
    )
  }

  pause(): void {
    const from = this.#pending?.from
    this.#pending = undefined
    if (!this.playing) return
    this.playhead = from ?? this.player.position()
    this.player.stop()
    // an effect's preview does not resume: Play plays the document
    this.paused = !this.previewing
    this.#stopped()
  }

  /**
   * The tab's seek (docs/spec/shell.md, Playback control on the tab): playing, on from
   * `frame` with the same sound, loop and end, no new mix or copy; paused, Play goes on from
   * there. The selection stays.
   */
  seekTo(frame: number): void {
    let at = Math.max(0, Math.min(Math.round(frame), this.doc.length))
    if (this.#pending) {
      this.#pending.from = this.playhead = at
      return
    }
    const heard = this.#heard
    if (!heard || this.previewing || (!this.playing && !this.paused)) {
      this.playhead = at
      return
    }
    if (!heard.loop && heard.until !== undefined) {
      // a selection played once: the seek stays inside the range that started playing,
      // whatever is selected since, and past its end it ends there, as at its natural end
      if (at >= heard.until) return this.#ended(heard.until)
      at = Math.max(at, heard.start)
    }
    // paused: Play goes on from there
    if (!this.playing) {
      this.playhead = at
      return
    }
    this.#play(heard.channels, at, heard.loop, heard.until, false, heard.start)
  }

  /** Playback is over (its end, or a seek past it): nothing resumes, its buffer goes. */
  #ended(at?: number): void {
    this.#pending = undefined
    this.player.stop()
    this.player.release()
    this.#heard = undefined
    this.paused = false
    this.#stopped()
    if (at !== undefined) this.playhead = at
  }

  /** Loop on or off, heard at once while playing */
  toggleLoop(): void {
    this.loop = !this.loop
    if (this.playing) void this.play()
  }

  togglePlay(): void {
    if (this.playing || this.#pending) this.pause()
    else void this.play()
  }

  /** stop and go back to the cursor */
  stop(): void {
    this.#pending = undefined
    this.player.stop()
    // a stopped sound is not resumed: its buffer goes, and so does the kept sound
    this.player.release()
    this.#heard = undefined
    this.paused = false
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

  /**
   * The recording as a track at the cursor, one undo step: "Recording n", the first free
   * number; a document of one empty track (a new one) records into it. False when it did not
   * go in (a read-only project, no memory left), and the message says why.
   */
  #recorded(channels: Channels): boolean {
    const at = this.selection.start / this.rate
    const { name, ops } = takeOps(this.doc, (n) => this.t('recordingName', { n }), at)
    this.stop()
    this.message = ''
    try {
      const files = new Map([[name, channels]])
      return !('failure' in this.#took(applyAudioOpsSync(this.doc, ops, this.#env(), { files })))
    } catch (error) {
      this.message = error instanceof Error ? error.message : String(error)
      return false
    }
  }
  #recordStart = 0
  /** the recording's clock runs while recording in front; it reads the time, so it catches up */
  #tickClock(): void {
    clearInterval(this.#clock)
    this.#clock = undefined
    if (!this.#recording) return
    const read = () => (this.elapsed = (performance.now() - this.#recordStart) / 1000)
    read()
    if (this.#front) this.#clock = setInterval(read, 100)
  }

  async toggleRecord(): Promise<void> {
    if (this.#recording) {
      const recording = this.#recording
      this.#recording = undefined
      this.recording = false
      this.recordWaits = true
      clearInterval(this.#clock)
      const take = await recording.stop()
      const channels = await this.#load(take, false)
      const kept = !!channels && this.#recorded(channels)
      await this.onTake?.(false, kept ? undefined : take)
      this.recordWaits = false
      return
    }
    // a second Record while the browser still asks for the microphone does nothing: one
    // request, one recorder, which Stop or the editor's close then ends
    if (this.recordWaits) return
    this.recordWaits = true
    this.stop()
    this.message = ''
    try {
      // the decoder is there before the microphone starts: a take is never lost to a
      // decoder that cannot load at Stop
      await import('./decode')
    } catch (error) {
      this.recordWaits = false
      this.message = error instanceof Error ? error.message : String(error)
      return
    }
    try {
      const { startRecording } = await import('./recorder')
      const recording = await startRecording((level) => (this.level = level), this.#closed.signal)
      this.#recording = recording
      // a microphone that disappears ends the recording as Stop does
      void recording.done.then(() => {
        if (this.#recording === recording && !this.#closed.signal.aborted)
          return this.toggleRecord()
      })
      this.recordWaits = false
      this.recording = true
      this.onTake?.(true)
      this.#recordStart = performance.now()
      this.elapsed = 0
      recording.meter(this.#front)
      this.#tickClock()
    } catch (error) {
      this.recordWaits = false
      if (this.#closed.signal.aborted) return
      // the user or the page's settings said no: say where to allow it
      const blocked = error instanceof DOMException && error.name === 'NotAllowedError'
      this.message = this.t(blocked ? 'microphoneBlocked' : 'noMicrophone')
    }
  }

  dispose(): void {
    this.#closed.abort()
    clearInterval(this.#clock)
    this.stop()
    void this.#recording?.stop()
    this.player.dispose()
    this.#audition.dispose()
  }
}
