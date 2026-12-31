// SPDX-License-Identifier: Apache-2.0
// Frame thumbnails for a video clip's time bar (docs/spec/video.md, 11, Timeline): decoded
// on demand with one hidden <video> per source, one frame at a time, kept as small JPEGs
// by source and moment (to 100 ms) until the timeline goes.
import { drawableMediaSrc } from '../../media/media'

/** px tall a thumbnail is drawn at (twice the bar's height, for sharp screens) */
const HEIGHT = 48

/** decoded frames: source → moment (ms, to 100 ms) → JPEG data URL, or null when none */
const cache = new Map<string, Map<number, string | null>>()
/** the work waiting per source, run one frame at a time */
const queues = new Map<string, Promise<unknown>>()

/** a new one each time the timeline goes: work still waiting from before is dropped */
let round = {}

/** the timeline went: its frames, and what still waits to be decoded, go with it */
export function forgetThumbs(): void {
  round = {}
  cache.clear()
  queues.clear()
  video?.removeAttribute('src')
  video?.load()
  video = null
  loaded = ''
}

const key = (ms: number) => Math.round(ms / 100) * 100

/** a thumbnail already decoded (undefined: not yet) */
export function cachedThumb(src: string, ms: number): string | null | undefined {
  return cache.get(src)?.get(key(ms))
}

/** the frame of `src` at `ms` as a small JPEG, decoded once; null when it cannot be */
export function thumbAt(src: string, ms: number): Promise<string | null> {
  const at = key(ms)
  const known = cache.get(src)?.get(at)
  if (known !== undefined) return Promise.resolve(known)
  const mine = round
  const run = (queues.get(src) ?? Promise.resolve()).then(() =>
    mine === round ? decode(src, at) : null,
  )
  queues.set(
    src,
    run.catch(() => null),
  )
  return run
}

let video: HTMLVideoElement | null = null
let loaded = ''

/** seek the shared player to `at` ms of `src` and draw that frame */
async function decode(src: string, at: number): Promise<string | null> {
  const known = cache.get(src)?.get(at)
  if (known !== undefined) return known
  const mine = round
  const v = (video ??= Object.assign(document.createElement('video'), {
    muted: true,
    preload: 'auto',
  }))
  const once = (event: string, ms = 4000) =>
    new Promise<boolean>((resolve) => {
      const done = (ok: boolean) => {
        v.removeEventListener(event, yes)
        v.removeEventListener('error', no)
        clearTimeout(timer)
        resolve(ok)
      }
      const yes = () => done(true)
      const no = () => done(false)
      const timer = setTimeout(() => done(false), ms)
      v.addEventListener(event, yes)
      v.addEventListener('error', no)
    })
  let out: string | null = null
  try {
    if (loaded !== src) {
      const ready = once('loadeddata')
      v.src = drawableMediaSrc(src)
      loaded = src
      if (!(await ready)) throw new Error('not decodable')
    }
    const length = Number.isFinite(v.duration) ? v.duration : 0
    const seeked = once('seeked')
    v.currentTime = Math.min(at / 1000, Math.max(0, length - 0.05))
    if ((await seeked) && v.videoWidth && v.videoHeight) {
      const canvas = document.createElement('canvas')
      canvas.height = HEIGHT
      canvas.width = Math.round((HEIGHT * v.videoWidth) / v.videoHeight)
      canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height)
      out = canvas.toDataURL('image/jpeg', 0.7)
    }
  } catch {
    if (mine === round) loaded = ''
    out = null
  }
  if (mine !== round) return null
  let frames = cache.get(src)
  if (!frames) cache.set(src, (frames = new Map()))
  frames.set(at, out)
  return out
}
