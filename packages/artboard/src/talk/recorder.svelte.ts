// SPDX-License-Identifier: Apache-2.0
// A talk being recorded (docs/spec/editors/design-slide-tools.md, Record a talk): the voice and
// what the show does, on one clock. The show tells it; the dialog that began it keeps it.
import { releaseMicrophone, recordVoice, type VoiceTake } from '../components/video/audio/record'
import type { TalkRecording, TalkSlide } from '../types-show'
import { CLIP_MAX_BYTES } from '../video/model'
import { audioDataUrl } from '../video/clips'

/** a finished recording; `file`: the voice, when it is too large to keep in the document */
export interface KeptTalk {
  recording: TalkRecording
  file?: Blob
}

export class TalkRecorder {
  /** for the mark: the time so far, the voice's level, and the microphone going away */
  elapsed = $state(0)
  level = $state(0)
  lost = $state(false)
  readonly #stream: MediaStream
  readonly #slides: TalkSlide[] = []
  readonly #screens: NonNullable<TalkRecording['screens']> = []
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
  slide(page: string, back = false) {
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
    if (at !== undefined) this.#slides.push({ page, at, ...(back ? { back } : {}) })
  }
  /** a click played a build of the slide */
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

  #stop() {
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
    }
    if (!voice) return { recording }
    if (voice.size > CLIP_MAX_BYTES) return { recording, file: voice }
    // without the codec's name, so that a file keeps the voice as a medium of its own
    const type = voice.type.split(';')[0]!
    recording.voice = audioDataUrl(new Uint8Array(await voice.arrayBuffer()), type)
    return { recording }
  }
}
