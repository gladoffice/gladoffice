// SPDX-License-Identifier: Apache-2.0
// A talk being recorded (docs/spec/editors/design-slide-tools.md, Record a talk): the voice and
// what the show does, on one clock. The show tells it; the dialog that began it keeps it.
import { releaseMicrophone, recordVoice, type VoiceTake } from '../components/video/audio/record'
import type { ShowStroke } from '../components/show/tools.svelte'
import type { TalkRecording, TalkSlide, TalkStroke } from '../types-show'
import { CLIP_MAX_BYTES } from '../video/model'
import { audioDataUrl } from '../video/clips'

/** a finished recording; `file`: the voice, when it is too large to keep in the document */
export interface KeptTalk {
  recording: TalkRecording
  file?: Blob
}

/** ms between two points of the laser: a dot moved evenly between them looks as it moved */
const LASER_EVERY = 50

export class TalkRecorder {
  /** for the mark: the time so far, the voice's level, and the microphone going away */
  elapsed = $state(0)
  level = $state(0)
  lost = $state(false)
  readonly #stream: MediaStream
  readonly #slides: TalkSlide[] = []
  readonly #screens: NonNullable<TalkRecording['screens']> = []
  readonly #ink: TalkStroke[] = []
  readonly #laser: NonNullable<TalkRecording['laser']> = []
  /** whether the laser's last trail goes on, and when the pen came down */
  #pointing = false
  #pen: number | undefined
  #take: VoiceTake | null = null
  #since = 0
  /** ms on the clock when it ended; null while it runs */
  #end: number | null = null
  #dark: { at: number; color: 'black' | 'white' } | null = null
  #meter: ReturnType<typeof setInterval> | undefined

  constructor(stream: MediaStream) {
    this.#stream = stream
  }

  /** the time on the recording's clock; undefined before the first slide and after the end */
  get #now(): number | undefined {
    return this.#take && this.#end === null
      ? Math.round(performance.now() - this.#since)
      : undefined
  }

  /** a slide comes on show; the first one starts the recording */
  slide(page: string, how: { back?: boolean; zoom?: boolean } = {}) {
    if (!this.#take && this.#end === null) {
      let take: VoiceTake
      try {
        take = recordVoice(this.#stream)
      } catch {
        // the browser refused the microphone it had given: the show goes on
        this.lost = true
        return this.#stop()
      }
      this.#take = take
      this.#since = performance.now()
      this.#meter = setInterval(() => {
        this.elapsed = this.#now ?? this.elapsed
        this.level = take.level()
      }, 100)
      void take.done.then(() => {
        if (this.#end !== null) return
        this.lost = true
        this.#stop()
      })
    }
    const at = this.#now
    if (at !== undefined) {
      const { back, zoom } = how
      this.#slides.push({ page, at, ...(back ? { back } : {}), ...(zoom ? { zoom } : {}) })
    }
  }
  /** a click played a build of the slide; on a slide with a timeline, the next stop or start of its clock */
  click() {
    const at = this.#now
    const slide = this.#slides.at(-1)
    if (at !== undefined && slide) (slide.clicks ??= []).push(at)
  }
  /** a click on element `id` started its effects */
  fired(id: string) {
    const at = this.#now
    const slide = this.#slides.at(-1)
    if (at !== undefined && slide) (slide.on ??= []).push({ at, id })
  }
  /** the screen goes black or white, or shows the slide again */
  screen(color: 'none' | 'black' | 'white') {
    const at = this.#now
    if (at === undefined || (this.#dark?.color ?? 'none') === color) return
    if (this.#dark && at > this.#dark.at) this.#screens.push({ ...this.#dark, end: at })
    this.#dark = color === 'none' ? null : { at, color }
  }

  penDown() {
    this.#pen = this.#now
  }
  /** the pen's strokes on a page now: one more than before, or none when they were erased */
  strokes(page: string, strokes: readonly ShowStroke[]) {
    const at = this.#now
    if (at === undefined) return
    const there = this.#ink.filter((s) => s.page === page && s.gone === undefined)
    if (strokes.length < there.length) for (const s of there) s.gone = at
    else
      for (const stroke of strokes.slice(there.length))
        this.#ink.push({ page, at: this.#pen ?? at, end: at, ...stroke })
  }
  /** where the laser points on the slide; null: it is off */
  laser(to: { x: number; y: number } | null) {
    const at = this.#now
    if (at === undefined || (!to && !this.#pointing)) return
    if (!this.#pointing) this.#laser.push([])
    const trail = this.#laser.at(-1)!
    this.#pointing = !!to
    const last = trail.at(-1)
    // it rested until now
    if (last && at - last[0] > 2 * LASER_EVERY) trail.push([at - LASER_EVERY, last[1], last[2]])
    const before = trail.at(-2)
    if (before && at - before[0] < LASER_EVERY) trail.pop()
    trail.push([at, to?.x ?? last![1], to?.y ?? last![2]])
  }

  #stop() {
    this.laser(null)
    this.screen('none')
    this.#end = this.#now ?? 0
    clearInterval(this.#meter)
    if (this.#take) this.#take.stop()
    else releaseMicrophone(this.#stream)
  }

  /** The show is over: what was recorded, or null when no slide came on show. */
  async finish(): Promise<KeptTalk | null> {
    if (this.#end === null) this.#stop()
    const voice = await this.#take?.done
    if (!this.#end || !this.#slides.length) return null
    const recording: TalkRecording = {
      duration: this.#end,
      slides: this.#slides,
      ...(this.#screens.length ? { screens: this.#screens } : {}),
      ...(this.#ink.length ? { ink: this.#ink } : {}),
      ...(this.#laser.length ? { laser: this.#laser } : {}),
    }
    if (!voice) return { recording }
    if (voice.size > CLIP_MAX_BYTES) return { recording, file: voice }
    // without the codec's name, so that a file keeps the voice as a medium of its own
    const type = voice.type.split(';')[0]!
    recording.voice = audioDataUrl(new Uint8Array(await voice.arrayBuffer()), type)
    return { recording }
  }
}
