// SPDX-License-Identifier: Apache-2.0
/**
 * A light field played live (docs/spec/editors/design-objects.md, Light fields): its drawing
 * on a canvas over the element, at the moment's ms from when it started, on every animation
 * frame, at the element's size on screen (at most 1280 px a side, lower while frames are
 * slow). The show, the Animate panel's page preview and the exported HTML's runtime
 * (`runtime.ts`) all play it through here; the drawing and the sampler are handed in, so
 * the app loads them with `import()` and the runtime bundles them.
 */
import type { LightField } from '../types-lightfield'
import type { drawField } from './draw'
import type { FieldSamples } from './targets'

/** the longest side of a live light field's canvas, pixels */
export const LIVE_MAX_SIDE = 1280
/** a frame slower than this, ms, three times in a row, lowers the resolution */
const SLOW_MS = 40
/** how far the resolution may fall, a share of its full size */
const MIN_SCALE = 0.35

export interface FieldDrawing {
  draw: typeof drawField
  /** the field's targets sampled (fonts and pictures at hand), `{}` without any */
  sample: (field: LightField) => Promise<FieldSamples>
}

export interface PlayOptions {
  /** draw the `still` moment once instead of playing (reduced motion) */
  still?: boolean
  /** the element's picture under the canvas: hidden from the first frame until stop */
  picture?: HTMLElement | null
  /** the canvas's size on screen in CSS px (tests); default its bounding box */
  size?: () => { width: number; height: number }
  /** the clock and the frame scheduler (tests) */
  now?: () => number
  frame?: (run: () => void) => number
  cancel?: (id: number) => void
}

const onScreen = (canvas: HTMLCanvasElement) => {
  const r = canvas.getBoundingClientRect()
  return { width: r.width, height: r.height }
}

/** Plays `field` on `canvas` from now (its clock's 0) until the returned stop is called. */
export function playField(
  canvas: HTMLCanvasElement,
  field: LightField,
  drawing: FieldDrawing,
  opts: PlayOptions = {},
): () => void {
  const now = opts.now ?? (() => performance.now())
  const frame = opts.frame ?? ((run) => requestAnimationFrame(run))
  const cancel = opts.cancel ?? ((id) => cancelAnimationFrame(id))
  const size = opts.size ?? (() => onScreen(canvas))
  const start = now()
  const ratio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
  const scratch = (width: number, height: number) =>
    Object.assign(canvas.ownerDocument.createElement('canvas'), { width, height })
  let stopped = false
  let pending = 0
  let scale = 1
  let slow = 0

  const paint = (samples: FieldSamples) => {
    pending = 0
    if (stopped) return
    const box = size()
    const w = Math.max(1, box.width * ratio)
    const h = Math.max(1, box.height * ratio)
    const fit = Math.min(1, LIVE_MAX_SIDE / Math.max(w, h)) * scale
    const width = Math.max(1, Math.round(w * fit))
    const height = Math.max(1, Math.round(h * fit))
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const ms = opts.still ? (field.still ?? 0) : Math.max(0, now() - start)
    const began = now()
    drawing.draw(ctx, field, ms, width, height, scratch, samples)
    if (opts.picture) opts.picture.style.visibility = 'hidden'
    if (opts.still) return
    if (now() - began > SLOW_MS) {
      if (++slow >= 3) {
        scale = Math.max(MIN_SCALE, scale * 0.8)
        slow = 0
      }
    } else slow = 0
    pending = frame(() => paint(samples))
  }

  void drawing
    .sample(field)
    .catch(() => ({}))
    .then((samples) => {
      if (!stopped) pending = frame(() => paint(samples))
    })

  return () => {
    stopped = true
    if (pending) cancel(pending)
    if (opts.picture) opts.picture.style.visibility = ''
  }
}
