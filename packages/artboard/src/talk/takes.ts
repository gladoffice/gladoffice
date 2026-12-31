// SPDX-License-Identifier: Apache-2.0
// A device recorded as clips while a talk goes on (docs/spec/editors/design-slide-tools.md, Record
// a talk, Sound and picture in clips): each slide its own, so that one can be recorded again.
import { toBase64 } from '@gladoffice/platform/base64'
import { releaseMicrophone as release } from '@gladoffice/platform/microphone'
import type { TalkClip } from '../types-show'
import { SCENE_MAX } from '../video/model'

/** ms: a slide that comes sooner shares the clip that has just begun */
export const CLIP_LEAST = 200

/** bytes after which the next clip begins: a clip in the Video editor holds at most 50 MB */
const CLIP_BYTES = 40 * 1024 * 1024

interface Take {
  recorder: MediaRecorder
  /** when it began, on the talk's clock */
  at?: number
  bytes: number
}

export class Takes {
  /** bytes of all clips so far */
  bytes = 0
  readonly #stream: MediaStream
  readonly #options: MediaRecorderOptions
  readonly #clock: () => number
  readonly #ended: () => void
  readonly #takes: Take[] = []
  readonly #done: Promise<{ at: number; end: number; blob: Blob } | null>[] = []
  #over = false

  /** `types`: the first one the browser records is taken; `ended`: the device went away */
  constructor(
    stream: MediaStream,
    { types, ...options }: MediaRecorderOptions & { types: string[] },
    clock: () => number,
    ended: () => void,
  ) {
    const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type))
    this.#stream = stream
    this.#options = { ...options, ...(mimeType ? { mimeType } : {}) }
    this.#clock = clock
    this.#ended = ended
  }

  /** A new clip from now on; one that has only begun goes on instead. Throws when nothing records. */
  next() {
    const before = this.#takes.at(-1)
    if (this.#over || (before && this.#clock() - (before.at ?? Infinity) < CLIP_LEAST)) return
    const recorder = new MediaRecorder(this.#stream, this.#options)
    const take: Take = { recorder, bytes: 0 }
    const chunks: Blob[] = []
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return
      chunks.push(data)
      take.bytes += data.size
      this.bytes += data.size
    }
    // the one before runs until this one does: no gap between them
    recorder.onstart = () => {
      take.at = this.#clock()
      if (before && before.recorder.state !== 'inactive') before.recorder.stop()
    }
    const done = new Promise<{ at: number; end: number; blob: Blob } | null>((resolve) => {
      recorder.onstop = () => {
        const type = (recorder.mimeType || this.#options.mimeType || '').split(';')[0]!
        const { at } = take
        resolve(
          at !== undefined && chunks.length
            ? { at, end: this.#clock(), blob: new Blob(chunks, { type }) }
            : null,
        )
        if (this.#over || this.#takes.at(-1) !== take) return
        this.stop()
        this.#ended()
      }
    })
    this.#takes.push(take)
    this.#done.push(done)
    try {
      recorder.start(250)
    } catch (error) {
      this.#takes.pop()
      this.#done.pop()
      throw error
    }
  }

  /** a clip long or large enough is followed by the next */
  tick() {
    const now = this.#takes.at(-1)
    if (now && (this.#clock() - (now.at ?? Infinity) >= SCENE_MAX || now.bytes >= CLIP_BYTES))
      this.next()
  }

  /** ends the recording and lets the device go */
  stop() {
    if (this.#over) return
    this.#over = true
    for (const { recorder } of this.#takes) if (recorder.state !== 'inactive') recorder.stop()
    void Promise.all(this.#done).then(() => release(this.#stream))
  }

  /** the clips once it has stopped, each cut where the next begins and at `end` */
  async clips(end: number): Promise<TalkClip[]> {
    const made = (await Promise.all(this.#done)).filter((take) => take !== null)
    const clips: TalkClip[] = []
    for (const [k, { at, end: stopped, blob }] of made.entries()) {
      const duration = Math.min(made[k + 1]?.at ?? end, stopped, end) - at
      if (duration <= 0) continue
      const bytes = new Uint8Array(await blob.arrayBuffer())
      clips.push({ src: `data:${blob.type};base64,${toBase64(bytes)}`, at, duration })
    }
    return clips
  }
}
