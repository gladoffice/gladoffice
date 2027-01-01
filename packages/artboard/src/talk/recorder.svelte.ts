// SPDX-License-Identifier: Apache-2.0
// A talk being recorded (docs/spec/editors/design-slide-tools.md, Record a talk): the voice and
// what the show does, on one clock. The show tells it; the dialog that began it keeps it.
import { VOICE_TYPES, voiceMeter } from '../components/video/audio/record'
import type { ShowStroke } from '../components/show/tools.svelte'
import type { TalkCameraLook, TalkRecording, TalkSlide, TalkStroke } from '../types-show'
import { keyFramesEvery } from '../media/screenRecording'
import { CAMERA_BITS, CAMERA_KEYS, CAMERA_MAX_BYTES } from './camera'
import { Takes } from './takes'

export interface TalkOptions {
  camera?: { stream: MediaStream; look: TalkCameraLook }
  /** one slide is recorded again: the talk is over when it is left */
  retake?: boolean
}

/** ms between two points of the laser: a dot moved evenly between them looks as it moved */
const LASER_EVERY = 50

export class TalkRecorder {
  /** for the mark: the time so far, the voice's level, and the microphone going away */
  elapsed = $state(0)
  level = $state(0)
  lost = $state(false)
  /** the camera went away or recorded all a talk keeps */
  cameraLost = $state(false)
  /** a slide recorded again was left: the show ends */
  over = $state(false)
  readonly retake: boolean
  readonly camera: TalkOptions['camera']
  readonly #voice: Takes
  readonly #picture: Takes | undefined
  readonly #meter: ReturnType<typeof voiceMeter>
  readonly #slides: TalkSlide[] = []
  readonly #screens: NonNullable<TalkRecording['screens']> = []
  readonly #ink: TalkStroke[] = []
  readonly #laser: NonNullable<TalkRecording['laser']> = []
  /** whether the laser's last trail goes on, and when the pen came down */
  #pointing = false
  #pen: number | undefined
  #since: number | undefined
  /** ms on the clock when it ended; null while it runs */
  #end: number | null = null
  #dark: { at: number; color: 'black' | 'white' } | null = null
  #timer: ReturnType<typeof setInterval> | undefined

  constructor(voice: MediaStream, { camera, retake = false }: TalkOptions = {}) {
    this.camera = camera
    this.retake = retake
    this.#meter = voiceMeter(voice)
    const clock = () => Math.round(performance.now() - this.#since!)
    this.#voice = new Takes(voice, { types: VOICE_TYPES }, clock, () => {
      this.lost = true
      this.#stop()
    })
    this.#picture =
      camera &&
      new Takes(
        camera.stream,
        {
          types: ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'],
          videoBitsPerSecond: CAMERA_BITS,
          ...keyFramesEvery(CAMERA_KEYS),
        },
        clock,
        () => (this.cameraLost = true),
      )
  }

  /** the time on the recording's clock; undefined before the first slide and after the end */
  get #now(): number | undefined {
    return this.#since !== undefined && this.#end === null
      ? Math.round(performance.now() - this.#since)
      : undefined
  }

  /** a slide comes on show; the first one starts the recording */
  slide(page: string, how: { back?: boolean; zoom?: boolean } = {}) {
    // presenter view taking the show over shows the same slide again
    const first = this.#slides[0]
    if (this.retake && first && first.page !== page) {
      this.over = true
      if (this.#end === null) this.#stop()
    }
    if (this.#end !== null) return
    if (this.#since === undefined) {
      this.#since = performance.now()
      this.#timer = setInterval(() => this.#tick(), 100)
    }
    this.#voice.next()
    this.#picture?.next()
    const at = this.#now
    if (at !== undefined) {
      const { back, zoom } = how
      this.#slides.push({ page, at, ...(back ? { back } : {}), ...(zoom ? { zoom } : {}) })
    }
  }
  #tick() {
    this.elapsed = this.#now ?? this.elapsed
    this.level = this.#meter.level()
    this.#voice.tick()
    this.#picture?.tick()
    if (this.#picture && this.#picture.bytes >= CAMERA_MAX_BYTES) {
      this.cameraLost = true
      this.#picture.stop()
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
    clearInterval(this.#timer)
    this.#meter.close()
    this.#voice.stop()
    this.#picture?.stop()
  }

  /** The show is over: what was recorded, or null when no slide came on show. */
  async finish(): Promise<TalkRecording | null> {
    if (this.#end === null) this.#stop()
    const end = this.#end ?? 0
    const voice = await this.#voice.clips(end)
    const clips = (await this.#picture?.clips(end)) ?? []
    if (!end || !this.#slides.length) return null
    return {
      duration: end,
      ...(voice.length ? { voice } : {}),
      ...(clips.length ? { camera: { ...this.camera!.look, clips } } : {}),
      slides: this.#slides,
      ...(this.#screens.length ? { screens: this.#screens } : {}),
      ...(this.#ink.length ? { ink: this.#ink } : {}),
      ...(this.#laser.length ? { laser: this.#laser } : {}),
    }
  }
}
