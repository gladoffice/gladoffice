// SPDX-License-Identifier: Apache-2.0
/**
 * Playback (docs/spec/music.md, Transport): renders in a same-origin module Worker and
 * plays through `AudioBufferSourceNode`s. A render that arrives in chunks plays as soon
 * as the first seconds from the play position are there, in nodes scheduled back to back
 * up to a minute ahead; a short piece's finished render plays from one buffer. A new render
 * takes over at the same place once it has audio there; until then the old audio plays on, and
 * with none, the player waits (`waiting`) and starts by itself.
 */
import {
  arrange,
  checkScore,
  clickSamples,
  metronomeClicks,
  SAMPLE_RATE,
  type Click,
  type MusicDoc,
  type ReferenceMix,
} from '@gladoffice/music-core'
import type { MusicRenderer } from '@gladoffice/music-core/engine'
import { clicksIn, type MetronomeSettings } from './metronome'
import type { ScoreSound } from '@gladoffice/audio-core/score-sound'
import { openSound } from '@gladoffice/platform/sound-output'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { longLoop, samePlace, wrapPosition, wrapSample, type SampleLoop } from './loop'
import { PackedSound } from './packed-sound'
import type { RenderReply, WorkerRequest } from './render-worker'
import { renderFailed, type MusicMessage } from './strings'

export interface LoopRange {
  start: number
  end: number
}

/** seconds of audio that must be ready ahead of the play position before sound starts */
const LEAD = 0.5
/** seconds between scheduling a node and its start, so it starts on its sample */
const SCHEDULE_AHEAD = 0.03
/** seconds of a piece that plays from one buffer; a longer one plays in nodes of half of it */
const ONE_BUFFER = 60
const PART = ONE_BUFFER / 2
/** seconds scheduled ahead: more than a node lasts, so the next is there long before one ends */
const AHEAD = 45
/** the metronome schedules its clicks this far ahead, every CLICK_TICK ms */
const CLICK_AHEAD = 0.25
const CLICK_TICK = 50

/** The samples of one render, filled chunk by chunk. */
interface Track {
  id: number
  left: Float32Array | PackedSound
  right: Float32Array | PackedSound
  sampleRate: number
  /** the practice speed it was rendered at */
  speed: number
  /** sample ranges filled so far, sorted and merged */
  filled: [number, number][]
  /** every sample is there, none to be rendered again */
  complete: boolean
  /** sample ranges not to be rendered again, sorted and merged (an export's progress) */
  exact: [number, number][]
}

/**
 * Samples per second of the score as written. Every time the player gives or takes is in those
 * seconds, whatever the practice speed, so nothing outside it has to know the speed.
 */
const rateOf = (track: Track) => track.sampleRate / track.speed

const oneBuffer = (track: Track) => track.left.length <= ONE_BUFFER * track.sampleRate

/** What is playing: nodes scheduled back to back from `track`. */
interface Playback {
  track: Track
  nodes: AudioBufferSourceNode[]
  /** the sample the first node starts at, and when (context time) */
  from: number
  at: number
  /** the sample the scheduled audio ends at; in a long loop it counts on, round after round */
  end: number
  loop: LoopRange | null
  /** set where `loop` plays in parts, as a long piece does, not in one looped node */
  long: SampleLoop | null
  /** the score shown since `moveTo`: the one that sounds, and the other's time for its own */
  moved?: { from: MusicDoc; place: (seconds: number) => number }
}

export class Player {
  /** Play is on: sounding, or waiting for audio to sound */
  playing = $state(false)
  /** Play is on but there is no audio at the play position yet: preparing sound */
  waiting = $state(false)
  /** Pause stopped it part-way: Play goes on from `at` (docs/spec/shell.md, Playback control on the tab) */
  paused = $state(false)
  rendering = $state(false)
  error = $state<MusicMessage | null>(null)
  /** seconds of the latest render */
  duration = $state(0)
  /** what the latest render took, in ms, and whether it rebuilt everything */
  lastRender = $state<{ ms: number; rendered: number; full: boolean } | null>(null)
  loop = $state<LoopRange | null>(null)
  /** seconds: where playback is while nothing sounds (paused, stopped, waiting, or after a seek) */
  at = $state(0)
  /** A transport position has been established; the score keeps its cursor visible. */
  cursorVisible = $state(false)
  /**
   * The tab is in front. Behind, the song sounds on, but the score draws no systems and its
   * cursor and the transport clock wait (docs/spec/shell.md, Background tabs rest).
   */
  front = $state(true)
  private worker: Worker | null = null
  private fallback: MusicRenderer | null = null
  private context: AudioContext | null = null
  private buffer: { track: Track; buffer: AudioBuffer } | null = null
  private track: Track | null = null
  private playback: Playback | null = null
  /** Every score source until it ends, including one awaiting a render handover. */
  private sources = new Set<AudioBufferSourceNode>()
  private requested = 0
  private playRequest = 0
  /** changes with every Play, Pause and Stop */
  get plays(): number {
    return this.playRequest
  }
  private failure: Error | null = null
  private waiters: {
    resolve: () => void
    reject: (error: Error) => void
    progress?: (share: number) => void
  }[] = []
  private starters: { request: number; resolve: () => void; reject: (error: Error) => void }[] = []
  private preloaded = ''
  private sound: { id: number; figures: Promise<ScoreSound> } | null = null
  /** by render, what waits for its measurement */
  private measured = new Map<number, (sound: ScoreSound | string) => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private disposed = false
  /** the metronome (docs/spec/music.md, Metronome in the transport) */
  metronome = $state<MetronomeSettings>({ on: false, countIn: 0 })
  private score: MusicDoc | null = null
  private plain: MusicDoc | null = null
  /** slow practice (docs/spec/music/editor.md, Practice speed): the share of the tempo played */
  speed = $state(1)
  /** what the latest render plays at: `speed`, or as near as the song's slowest tempo allows */
  private asked = 1
  /** the share of the tempo what sounds, or sounded last, plays at */
  pace = 1
  private practice: typeof import('@gladoffice/music-core/practice') | null = null
  /** a take runs: its keys are timed by the playback, which nothing moves */
  recording = false
  private clicks: { list: Click[]; countInSeconds: number; doc: MusicDoc | null } = {
    list: [],
    countInSeconds: 0,
    doc: null,
  }
  private clickBuffers: { true: AudioBuffer; false: AudioBuffer } | null = null
  private clickNodes: { node: AudioBufferSourceNode; when: number }[] = []
  private clickTimer: ReturnType<typeof setInterval> | undefined
  /** seconds after the playback's start scheduled so far */
  private clicksUntil = 0
  /** a count-in to play before the next start (set by Play) */
  private leadIn = false
  /**
   * The reference recording (docs/spec/music/reference.md): what an audio export writes of it
   * (the score only each time the song opens), and its playback, started and stopped with the
   * score's own sources once its strip has loaded.
   */
  referenceMix = $state<ReferenceMix>('score')
  follower: {
    start(context: AudioContext, at: number, seconds: number, loop: LoopRange | null): void
    stop(when?: number): void
  } | null = null
  private scoreBus: GainNode | null = null
  private scoreLevel = 1

  constructor() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' })
        this.worker.addEventListener('message', (event: MessageEvent<RenderReply>) =>
          this.receive(event.data),
        )
        this.worker.addEventListener('error', (event: ErrorEvent) => {
          event.preventDefault()
          this.workerFailed(event.message || 'The audio worker could not be loaded.')
        })
        this.worker.addEventListener('messageerror', () =>
          this.workerFailed('The audio worker reply could not be read.'),
        )
      } catch {
        this.worker = null
      }
    }
  }

  private post(request: WorkerRequest): void {
    this.worker?.postMessage(request)
  }

  /**
   * Fetch the data files the score's instruments need now (on open, after an instrument
   * changes), without waiting for the render's debounce.
   */
  preload(doc: MusicDoc): void {
    const tracks = doc.tracks.map((t) => ({ instrument: { preset: t.instrument.preset } }))
    const key = JSON.stringify(tracks)
    if (key === this.preloaded || this.disposed) return
    this.preloaded = key
    this.post({ type: 'preload', tracks })
  }

  /** Render the score soon; a quick series of edits renders once. */
  render(doc: MusicDoc, delay = 60): void {
    if (this.disposed) return
    this.score = doc
    this.preload(doc)
    const id = ++this.requested
    this.failure = null
    this.error = null
    this.rendering = true
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      // Svelte state proxies cannot be cloned; the score is plain data
      const plain = $state.snapshot(doc) as MusicDoc
      this.plain = plain
      const slow = this.speed < 1 ? this.practice : null
      this.asked = slow?.possibleSpeed(plain, this.speed) ?? 1
      const played = slow?.atSpeed(plain, this.asked) ?? plain
      // a setting out of range plays clamped; only one that is not a number cannot play
      const invalid = checkScore(plain).find(
        (issue) => issue.code === 'param-range' && issue.severity === 'error',
      )
      if (invalid) {
        this.fail(new Error(invalid.message), { key: 'renderInvalidSettings' })
        return
      }
      if (this.worker)
        try {
          this.post({
            id,
            doc: played,
            from: (this.loop ? this.loop.start : this.position()) / this.asked,
            ...(this.track?.complete ? { have: this.track.id } : {}),
          })
        } catch (error) {
          this.fail(error instanceof Error ? error : new Error(String(error)))
        }
      else void this.renderHere(id, played)
    }, delay)
  }

  /** Play at a share of the tempo, the pitch kept; playing on, from the same beat. */
  async setSpeed(speed: number): Promise<void> {
    this.practice ??= await import('@gladoffice/music-core/practice')
    // an export waits for the render at the written tempo
    if (this.waiters.length) await this.complete().catch(() => {})
    this.speed = speed
    if (this.score) this.render(this.score, 0)
  }

  /**
   * Without a Worker the page renders itself; the synthesizer loads on this first use, off
   * the editor's first open (docs/spec/quality.md, First-open time).
   */
  private async renderHere(id: number, doc: MusicDoc): Promise<void> {
    try {
      if (!this.fallback) {
        const { MusicRenderer } = await import('@gladoffice/music-core/engine')
        this.fallback ??= new MusicRenderer()
      }
      await (await import('@gladoffice/music-core/data')).loadSinger(doc)
      if (this.disposed || id !== this.requested) return
      const { stats, ...sound } = this.fallback.update(doc)
      this.receive({ id, ...sound, ms: stats.ms, rendered: stats.rendered })
    } catch (error) {
      if (id === this.requested)
        this.fail(error instanceof Error ? error : new Error(String(error)))
    }
  }

  /**
   * The stereo samples of the latest render of the current score, once complete: a copy, as
   * a later edit writes into the player's own. `progress` and `signal` as in `complete`.
   */
  async current(
    progress?: (share: number) => void,
    signal?: AbortSignal,
  ): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number }> {
    const { left, right, sampleRate } = await this.complete(progress, signal)
    return { left: left.slice(), right: right.slice(), sampleRate }
  }

  /**
   * The latest render of the current score, once complete; `progress` hears the share
   * rendered for good while it waits (an export's status). Aborting `signal` stops the wait
   * with the signal's reason; the render itself goes on, for playback (docs/spec/music.md,
   * Interchange).
   */
  private async complete(progress?: (share: number) => void, signal?: AbortSignal): Promise<Track> {
    if (this.disposed) throw new Error('The music player is closed.')
    if (this.failure) throw this.failure
    signal?.throwIfAborted()
    if (!this.track?.complete || this.track.id !== this.requested)
      await new Promise<void>((resolve, reject) => {
        const waiter = { resolve, reject, ...(progress ? { progress } : {}) }
        this.waiters.push(waiter)
        signal?.addEventListener(
          'abort',
          () => {
            this.waiters = this.waiters.filter((other) => other !== waiter)
            reject(signal.reason)
          },
          { once: true },
        )
      })
    return this.track!
  }

  /**
   * The current score's sound in figures, for the agent (docs/spec/music/synthesizer.md,
   * Sound measurements): waits for its render, then the render's Worker measures what it
   * holds, once for an unchanged score. Aborting `signal` stops the wait, as in `current`.
   * Slow practice is not the song: that is rendered at its own tempo, as an export is.
   */
  async measure(signal?: AbortSignal): Promise<ScoreSound> {
    if (this.speed !== 1 && this.score) {
      const full = new Player()
      try {
        full.render(this.score, 0)
        return await full.measure(signal)
      } finally {
        full.dispose()
      }
    }
    await this.complete(undefined, signal)
    const id = this.requested
    if (this.sound?.id !== id) {
      const figures = new Promise<ScoreSound>((resolve, reject) => {
        if (!this.worker) throw new Error('The sound cannot be measured without a Worker.')
        this.measured.set(id, (sound) =>
          typeof sound === 'string' ? reject(new Error(sound)) : resolve(sound),
        )
        // a player that fails or closes ends it too
        this.waiters.push({ resolve: () => {}, reject })
        this.post({ type: 'measure', id, doc: this.plain! })
      })
      figures.catch(() => (this.sound = null))
      this.sound = { id, figures }
    }
    return untilAborted(this.sound.figures, signal)
  }

  private workerFailed(reason: string): void {
    this.worker?.terminate()
    this.worker = null
    this.fail(new Error(reason))
  }

  private fail(error: Error, message = renderFailed(error)): void {
    if (this.disposed) return
    clearTimeout(this.timer)
    this.failure = error
    this.error = message
    this.rendering = false
    this.track = null
    this.buffer = null
    this.duration = 0
    this.lastRender = null
    // a Play waiting for audio fails with the render, before stopping would let it go
    const starters = this.starters
    this.starters = []
    starters.forEach(({ reject }) => reject(error))
    this.stop()
    const waiters = this.waiters
    this.waiters = []
    waiters.forEach(({ reject }) => reject(error))
  }

  private receive(reply: RenderReply): void {
    if ('kind' in reply && reply.kind === 'sound') {
      this.measured.get(reply.id)?.(reply.sound)
      this.measured.delete(reply.id)
      return
    }
    if (this.disposed || this.failure || reply.id !== this.requested) return
    if ('error' in reply) {
      this.fail(new Error(reply.error))
      return
    }
    if (reply.kind === 'begin') {
      const { length, long } = reply
      const channel = () => (long ? new PackedSound(length) : new Float32Array(length))
      // a render as long as the last one is written over it, not beside it: what still plays
      // is scheduled already, or goes on in the new sound; but a long loop plays on from the
      // old one until all of the new is there
      const last = this.track?.left.length === length && !this.playback?.long ? this.track : null
      this.track = {
        id: reply.id,
        left: last?.left ?? channel(),
        right: last?.right ?? channel(),
        sampleRate: reply.sampleRate,
        speed: this.asked,
        filled: [],
        complete: false,
        exact: [],
      }
      this.duration = reply.length / rateOf(this.track)
    } else if (reply.kind === 'chunk') {
      const track = this.track
      if (!track || track.id !== reply.id) return
      track.left.set(reply.left, reply.from)
      track.right.set(reply.right, reply.from)
      track.filled = fill(track.filled, reply.from, reply.from + reply.left.length)
      if (reply.exact) {
        track.exact = fill(track.exact, reply.from, reply.from + reply.left.length)
        const done = track.exact.reduce((sum, [a, b]) => sum + b - a, 0)
        const share = Math.min(1, done / Math.max(1, track.left.length))
        this.waiters.forEach((waiter) => waiter.progress?.(share))
      }
    } else if (reply.kind === 'done') {
      const track = this.track
      if (!track || track.id !== reply.id) return
      track.complete = true
      track.filled = [[0, track.left.length]]
      this.finished({ ms: reply.ms, rendered: reply.rendered, full: true })
    } else if (reply.kind === 'patch') {
      // asked for with `have`: the complete render it changes is still this one
      const track = { ...this.track!, id: reply.id, speed: this.asked }
      for (const { from, left, right } of reply.parts) {
        track.left.set(left, from)
        track.right.set(right, from)
      }
      this.track = track
      this.duration = track.left.length / rateOf(track)
      this.finished({ ms: reply.ms, rendered: reply.rendered, full: false })
    } else {
      this.track = {
        id: reply.id,
        left: reply.left,
        right: reply.right,
        sampleRate: reply.sampleRate,
        speed: this.asked,
        filled: [[0, reply.left.length]],
        complete: true,
        exact: [[0, reply.left.length]],
      }
      this.duration = reply.left.length / rateOf(this.track)
      this.finished({ ms: reply.ms, rendered: reply.rendered, full: true })
    }
    this.advance()
  }

  private finished(stats: { ms: number; rendered: number; full: boolean }): void {
    this.lastRender = { ...stats, ms: Math.round(stats.ms) }
    this.rendering = false
    const waiters = this.waiters
    this.waiters = []
    waiters.forEach(({ resolve }) => resolve())
  }

  /** Samples ready in `track` from its sample `at` onward: the end of that run, or -1. */
  private readyEnd(track: Track, at: number): number {
    const run = track.filled.find(([a, b]) => a <= at && at < b)
    if (run) return run[1]
    return at >= track.left.length && track.complete ? track.left.length : -1
  }

  /** Whether the latest render can play from `seconds`: enough ahead, or the whole loop. */
  private canPlay(seconds: number): boolean {
    const track = this.track
    if (!track) return false
    if (track.complete) return true
    const total = track.left.length
    const sample = (time: number) => Math.round(time * rateOf(track))
    const end = this.readyEnd(track, sample(seconds))
    if (end < 0) return false
    const need = Math.min(total, sample(this.loop ? this.loop.end : seconds + LEAD))
    if (this.loop && this.readyEnd(track, sample(this.loop.start)) !== end) return false
    return end >= need
  }

  /** Take what the latest render has: start, schedule the next chunk, or wait on. */
  private advance(): void {
    if (!this.playing || !this.context) return
    const playback = this.playback
    const track = this.track
    if (!track) return
    if (playback?.track === track) {
      this.extend(playback)
      return
    }
    // nothing of the latest render plays yet: start where playback is, once it can
    const where = this.position()
    if (this.canPlay(where)) this.start(where, !!playback)
    else if (!playback) {
      this.waiting = true
      this.prioritize(where)
    }
  }

  /** Ask the Worker to render from `seconds` first. */
  private prioritize(seconds: number): void {
    const track = this.track
    if (this.worker && (!track || !track.complete))
      this.post({
        type: 'seek',
        id: this.requested,
        from: (this.loop ? this.loop.start : seconds) / this.asked,
      })
  }

  /** The samples [from, to) of `track`, silent past its end. */
  private audioBuffer(track: Track, from: number, to: number): AudioBuffer {
    const { length } = track.left
    // a finished short piece's whole buffer is kept; a filling one changes with every chunk
    const whole = from === 0 && to === length && track.complete && oneBuffer(track)
    if (whole && this.buffer?.track === track) return this.buffer.buffer
    const buffer = this.context!.createBuffer(2, Math.max(1, to - from), track.sampleRate)
    for (const [side, all] of [track.left, track.right].entries()) {
      const range = [Math.min(from, length), Math.min(to, length)] as const
      const part = all instanceof PackedSound ? all.slice(...range) : all.subarray(...range)
      buffer.copyToChannel(part as Float32Array<ArrayBuffer>, side)
    }
    if (whole) this.buffer = { track, buffer }
    return buffer
  }

  /** Seconds into the score, now or at the context time `when`. */
  position(when = this.context?.currentTime ?? 0): number {
    const playback = this.playback
    if (!this.playing || !this.context || !playback) return this.at
    const { track } = playback
    const rate = rateOf(track)
    const at = playback.from / rate + Math.max(0, when - playback.at) * track.speed
    const own = playback.loop ? wrapPosition(at, playback.loop) : Math.min(at, playback.end / rate)
    return playback.moved ? playback.moved.place(own) : own
  }

  /**
   * The score went from `from` to `to`, the other side of an assistant's run: the same bar and
   * beat, not the same second (docs/spec/ai.md, Hear an AI edit before it is kept). What
   * sounds goes on until `to` is rendered; there and back meanwhile is exactly where it was.
   */
  moveTo(from: MusicDoc, to: MusicDoc): void {
    const playback = this.playback
    if (!playback) this.at = samePlace(from, to)(this.at)
    else {
      const first = playback.moved?.from ?? from
      playback.moved = { from: first, place: samePlace(first, to) }
    }
  }

  /**
   * Seconds into the score heard at `time`, on the clock of DOM events: before the start
   * while the count-in plays, null before anything is scheduled. The output's own delay is
   * counted.
   */
  positionAt(time: number): number | null {
    const { playback, context } = this
    if (!playback || !context) return null
    const { contextTime, performanceTime } = context.getOutputTimestamp()
    // both are 0 until the output runs
    const heard = performanceTime
      ? contextTime! + (time - performanceTime) / 1000
      : context.currentTime + (time - performance.now()) / 1000
    return playback.from / rateOf(playback.track) + (heard - playback.at) * playback.track.speed
  }

  async play(from?: number): Promise<void> {
    if (this.disposed || typeof AudioContext === 'undefined') return
    const request = ++this.playRequest
    this.cursorVisible = true
    this.playing = true
    // nothing sounds until a start: the context may still resume (shell.md, Playing)
    this.waiting = true
    this.paused = false
    try {
      this.context ??= createContext()
      if (this.context.state === 'suspended')
        await openSound(this.context).catch((error: unknown) => {
          if (request === this.playRequest) throw error
        })
      if (request !== this.playRequest) return
      let where = from ?? this.at
      if (this.loop && (where < this.loop.start || where >= this.loop.end)) where = this.loop.start
      this.at = where
      if (this.failure) throw this.failure
      this.leadIn = this.metronome.countIn > 0
      if (this.canPlay(where)) {
        this.start(where)
        return
      }
      this.waiting = true
      this.prioritize(where)
      await new Promise<void>((resolve, reject) => this.starters.push({ request, resolve, reject }))
    } catch (error) {
      if (request === this.playRequest) this.stop()
      if (!this.disposed) throw error
    }
  }

  /** Stop what plays, now or at the context time `when`. */
  private silence(when?: number): void {
    const playback = this.playback
    this.playback = null
    this.follower?.stop(when)
    this.stopClicks(when)
    // A handover stops only the current playback at the join. An immediate stop
    // also cancels sources from earlier handovers that have not reached their join.
    for (const node of when === undefined ? this.sources : (playback?.nodes ?? [])) {
      node.onended = () => this.release(node)
      node.stop(when)
      if (when === undefined) this.release(node)
    }
  }

  private release(node: AudioBufferSourceNode): void {
    node.onended = null
    node.disconnect()
    this.sources.delete(node)
  }

  private node(buffer: AudioBuffer): AudioBufferSourceNode {
    const node = this.context!.createBufferSource()
    node.buffer = buffer
    node.connect(this.bus())
    return node
  }

  /** The score's level: 0 while only the reference is heard. */
  setScoreLevel(level: number): void {
    this.scoreLevel = level
    if (this.scoreBus) this.scoreBus.gain.value = level
  }

  /** the destination itself until a reference first changes the score's level */
  private bus(): AudioNode {
    if (!this.scoreBus && this.scoreLevel === 1) return this.context!.destination
    if (!this.scoreBus) {
      this.scoreBus = this.context!.createGain()
      this.scoreBus.gain.value = this.scoreLevel
      this.scoreBus.connect(this.context!.destination)
    }
    return this.scoreBus
  }

  /**
   * Play the latest render from `seconds` (inside the loop when one is on). With
   * `handover`, what plays now goes on until the new audio joins at the same place.
   */
  private start(seconds: number, handover = false): void {
    const track = this.track
    const context = this.context
    if (!track || !context) return
    // on a sample boundary of the context's clock, a little ahead, so later chunks join on it
    let at =
      Math.ceil((context.currentTime + SCHEDULE_AHEAD) * context.sampleRate) / context.sampleRate
    const playing = this.playback
    // at another speed the count-in starts again, its beats those of the new one
    const recount = !!playing && playing.at > at && playing.track.speed !== track.speed
    if (handover && playing && !recount) {
      // still counting in: the new audio takes the first beat where it was scheduled
      at = Math.max(at, playing.at)
      seconds = wrapPosition(this.position(at), this.loop)
      this.silence(at)
    } else {
      this.silence()
      // Schedule the new count-in after cancelling the previous playback's clicks.
      if (this.leadIn || (handover && recount)) at += this.countIn(at, track.speed)
    }
    this.leadIn = false
    const rate = rateOf(track)
    const total = track.left.length
    const loop = this.loop
    // a start outside the loop starts the loop
    const inside = !loop || (seconds >= loop.start && seconds < loop.end)
    // empty bars at the end have no samples: a loop over them goes on past the render's
    const loopEnd = loop ? Math.ceil(loop.end * rate) + 1 : 0
    const long = longLoop(loop, rate, ONE_BUFFER * track.sampleRate)
    const last = long ? long.first + long.length - 1 : Math.max(total, loopEnd)
    const from = Math.max(0, Math.min(Math.round((inside ? seconds : loop!.start) * rate), last))
    // the piece's samples in the first node: all of a short piece, a short loop, or the next part
    let first = 0
    let end = total
    if (long || (!loop && !(track.complete && oneBuffer(track)))) {
      first = from
      end = Math.max(from, this.nextEnd(track, from, long))
    } else if (loop && (!oneBuffer(track) || loop.end * rate > total)) {
      first = Math.floor(loop.start * rate)
      end = loopEnd
    }
    const buffer = this.audioBuffer(track, first, end)
    const node = this.node(buffer)
    const skipped = first / track.sampleRate
    if (loop && !long) {
      node.loop = true
      node.loopStart = loop.start / track.speed - skipped
      node.loopEnd = Math.min(loop.end / track.speed - skipped, buffer.duration)
    }
    node.start(at, (from - first) / track.sampleRate)
    const playback: Playback = { track, nodes: [node], from, at, end, loop, long }
    this.playback = playback
    this.pace = track.speed
    this.watch(playback, node)
    this.at = from / rate
    this.waiting = false
    // a recording cannot be slowed at its pitch: slow practice plays without it
    if (track.speed === 1) this.follower?.start(context, at, from / rate, loop)
    this.startClicks()
    const starters = this.starters
    this.starters = []
    starters.forEach(({ resolve }) => resolve())
    this.extend(playback)
  }

  /**
   * Where a node from the sample `from` ends: what is ready, a part of a longer piece at most.
   * All of a loop is ready before it starts (`canPlay`).
   */
  private nextEnd(track: Track, from: number, long: SampleLoop | null): number {
    if (long) {
      const left = long.first + long.length - wrapSample(from, long)
      return from + Math.min(left, PART * track.sampleRate)
    }
    const ready = this.readyEnd(track, from)
    return oneBuffer(track) ? ready : Math.min(ready, from + PART * track.sampleRate)
  }

  /** Schedule what is ready after the playback's end right after it, up to `AHEAD` seconds. */
  private extend(playback: Playback): void {
    const now = this.context!.currentTime
    const { track, from, at, loop, long } = playback
    // one looped node goes on by itself
    if (loop && !long) return
    for (;;) {
      const end = this.nextEnd(track, playback.end, long)
      const when = at + (playback.end - from) / track.sampleRate
      // (a count-in comes before `at`)
      if (end <= playback.end || when > Math.max(now, at) + AHEAD) return
      if (when < now + 0.005) {
        // too late to join on: start again from where the audio ran out
        if (track === this.track) this.start(wrapPosition(playback.end / rateOf(track), loop))
        return
      }
      const first = long ? wrapSample(playback.end, long) : playback.end
      const node = this.node(this.audioBuffer(track, first, first + end - playback.end))
      node.start(when)
      playback.nodes.push(node)
      playback.end = end
      this.watch(playback, node)
    }
  }

  private watch(playback: Playback, node: AudioBufferSourceNode): void {
    this.sources.add(node)
    node.onended = () => {
      const last = playback.nodes.at(-1) === node
      playback.nodes.splice(playback.nodes.indexOf(node), 1)
      this.release(node)
      if (this.playback !== playback) return
      if (!last) return this.extend(playback)
      this.follower?.stop()
      this.stopClicks()
      const total = playback.track.left.length
      if (!playback.loop && playback.end >= total) {
        // the piece ended
        this.playing = false
        this.waiting = false
        this.playback = null
        this.at = 0
        return
      }
      // the audio ran out before the render: wait there, and go on when it arrives
      const end = wrapPosition(playback.end / rateOf(playback.track), playback.loop)
      this.at = playback.moved ? playback.moved.place(end) : end
      this.playback = null
      this.waiting = true
      this.prioritize(this.at)
      this.advance()
    }
  }

  /**
   * Move playback to `seconds`: playing on from there, or, stopped, where Play starts.
   * Inside an active loop it stays in the loop.
   */
  seek(seconds: number): void {
    if (this.recording) return
    this.cursorVisible = true
    const where = this.clampPosition(seconds)
    this.at = where
    this.leadIn = false
    if (!this.playing || !this.context) return
    if (this.canPlay(where)) this.start(where)
    else {
      this.silence()
      this.waiting = true
      this.prioritize(where)
    }
  }

  /** The destination of a seek, also shown while dragging the score cursor. */
  clampPosition(seconds: number): number {
    let where = Math.max(0, Math.min(seconds, this.duration))
    if (this.loop) where = Math.max(this.loop.start, Math.min(where, this.loop.end - 1e-3))
    return where
  }

  /** Silence playback and any pending start, keeping the exact cursor position. */
  pause(): void {
    this.cursorVisible = true
    // a pause while paused stays paused (shell.md, Playback control on the tab)
    this.paused = this.playing || this.paused
    this.at = this.position()
    this.playRequest++
    this.playing = false
    this.waiting = false
    this.leadIn = false
    this.silence()
    const starters = this.starters
    this.starters = []
    starters.forEach(({ resolve }) => resolve())
  }

  stop(): void {
    this.pause()
    this.paused = false
    this.at = this.loop ? this.loop.start : 0
  }

  /**
   * Loop a range, or stop looping. Playing on: a new loop starts at its start, unless
   * `keepPosition` (the same loop after an edit), which carries on where it is.
   */
  setLoop(range: LoopRange | null, keepPosition = false): void {
    const at = this.position()
    this.loop = range
    if (!this.playing) {
      if (range && (this.at < range.start || this.at >= range.end)) {
        this.at = range.start
        this.cursorVisible = true
      }
      return
    }
    // the audio of a run's other side goes on in its own loop until this one's is there
    if (keepPosition && this.playback?.moved) return
    const where = keepPosition || !range ? at : range.start
    if (this.playback && this.canPlay(where)) this.start(where)
    else if (this.playback || this.waiting) {
      this.silence()
      this.at = where
      this.waiting = true
      this.prioritize(where)
    }
  }

  /** Turn the metronome or the count-in on or off; playing on, the clicks follow at once. */
  setMetronome(settings: MetronomeSettings): void {
    this.metronome = { ...settings }
    this.stopClicks(this.context?.currentTime)
    this.startClicks()
  }

  /** The clicks of the current score, worked out again when the score changed. */
  private clickList(): { list: Click[]; countInSeconds: number } {
    const doc = this.plain
    if (doc && this.clicks.doc !== doc) {
      try {
        const result = metronomeClicks(arrange(doc), { countIn: 2 })
        this.clicks = { list: result.clicks, countInSeconds: result.countInSeconds, doc }
      } catch {
        this.clicks = { list: [], countInSeconds: 0, doc }
      }
    }
    return this.clicks
  }

  private click(accent: boolean, when: number): void {
    this.clickBuffers ??= {
      true: this.clickBuffer(true),
      false: this.clickBuffer(false),
    }
    const node = this.node(this.clickBuffers[`${accent}`])
    node.start(when)
    this.clickNodes.push({ node, when })
    node.onended = () => {
      node.disconnect()
      this.clickNodes = this.clickNodes.filter((click) => click.node !== node)
    }
  }

  private clickBuffer(accent: boolean): AudioBuffer {
    const sr = this.context!.sampleRate
    const samples = clickSamples(accent, 1, sr)
    const buffer = this.context!.createBuffer(2, samples.length, sr)
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 1)
    return buffer
  }

  /** Schedule the count-in's clicks to end at `at`: its length in seconds. */
  private countIn(at: number, speed: number): number {
    const { list } = this.clickList()
    const bars = this.metronome.countIn
    const clicks = list.filter((c) => c.countIn)
    if (!clicks.length) return 0
    // the list counts in two bars; one bar is its second half
    const barSeconds = -clicks[0]!.seconds / 2
    const seconds = barSeconds * bars
    const start = at + seconds / speed
    for (const c of clicks)
      if (c.seconds >= -seconds - 1e-9) this.click(c.accent, start + c.seconds / speed)
    return seconds / speed
  }

  /** Schedule the metronome's clicks a little ahead of playback, as it goes on. */
  private startClicks(): void {
    clearInterval(this.clickTimer)
    this.clickTimer = undefined
    const playback = this.playback
    if (!this.metronome.on || !playback || !this.context) return
    this.clicksUntil = Math.max(0, this.context.currentTime - playback.at)
    const tick = () => {
      const context = this.context
      if (this.playback !== playback || !context) {
        clearInterval(this.clickTimer)
        return
      }
      const until = Math.max(0, context.currentTime - playback.at) + CLICK_AHEAD
      const { track, loop } = playback
      const from = playback.from / rateOf(track)
      const [e0, e1] = [this.clicksUntil * track.speed, until * track.speed]
      for (const c of clicksIn(this.clickList().list, from, e0, e1, loop))
        this.click(c.accent, playback.at + c.at / track.speed)
      this.clicksUntil = until
    }
    tick()
    this.clickTimer = setInterval(tick, CLICK_TICK)
  }

  /** Stop the clicks scheduled from `when` on (all of them without it). */
  private stopClicks(when?: number): void {
    clearInterval(this.clickTimer)
    this.clickTimer = undefined
    this.clickNodes = this.clickNodes.filter(({ node, when: at }) => {
      if (when !== undefined && at < when) return true
      node.onended = null
      node.stop()
      node.disconnect()
      return false
    })
  }

  dispose(): void {
    this.disposed = true
    clearTimeout(this.timer)
    this.rendering = false
    this.stop()
    const waiters = this.waiters
    this.waiters = []
    waiters.forEach(({ reject }) => reject(new Error('The music player is closed.')))
    this.worker?.terminate()
    void this.context?.close()
  }
}

/** At the render's rate, so chunks join sample for sample; the default rate otherwise. */
function createContext(): AudioContext {
  try {
    return new AudioContext({ sampleRate: SAMPLE_RATE })
  } catch {
    return new AudioContext()
  }
}

/** Add [from, to) to sorted, merged ranges. */
function fill(ranges: [number, number][], from: number, to: number): [number, number][] {
  const out: [number, number][] = []
  let a = from
  let b = to
  let placed = false
  for (const [x, y] of ranges) {
    if (y < a) out.push([x, y])
    else if (x > b) {
      if (!placed) out.push([a, b])
      placed = true
      out.push([x, y])
    } else {
      a = Math.min(a, x)
      b = Math.max(b, y)
    }
  }
  if (!placed) out.push([a, b])
  return out
}
