// SPDX-License-Identifier: Apache-2.0
// Crop (docs/spec/image-editor.md, Selection tools): a frame with eight handles on the
// whole picture (or the selection's box); a handle resizes it, inside moves it, outside it
// the picture is dimmed. Aspect presets with a swap, Straighten (−45°…45°) turning the
// picture under the frame. Enter or Apply turns and cuts every layer as one undo step
// (`resize`, doc-steps.ts); Escape or Cancel puts the frame back on the whole picture. Once the user
// changed the frame the crop is pending: Ctrl/⌘+Z steps back each change, and a tool switch,
// another action or a save applies it without a question (Pending operations).
import { Adjustments, type Pending } from '../pending'
import { bounds } from '../selection'
import { handleReach } from '../frame-reach'
import type { ToolContext, ToolFactory, ToolHandler, ToolPointer } from './context'
import CropOptions from './select/CropOptions.svelte'
import { fitInside, reach, withRatio, type Frame } from './select/crop-frame'
import { cropTurned, reframe } from '../size/reframe'

export const ASPECTS = ['free', 'original', '1:1', '4:3', '3:2', '16:9', '5:4', 'custom'] as const
export type Aspect = (typeof ASPECTS)[number]

class CropState {
  aspect = $state<Aspect>('free')
  customWidth = $state(1)
  customHeight = $state(1)
  /** the presets turned on their side (the swap button; Custom swaps its numbers) */
  swapped = $state(false)
  /** Straighten, in degrees: the picture turns clockwise under the frame */
  angle = $state(0)
  /** Delete cropped pixels: off, the layers keep what the frame leaves out (Pixels outside the canvas) */
  deleteCropped = $state(false)
  frame = $state.raw<Frame>([0, 0, 0, 0])
  /** the picture's size the frame belongs to */
  size = $state.raw<[number, number]>([0, 0])
  /** the user moved or resized the frame, or changed the aspect or the angle, since it started */
  touched = $state(false)
  /** something to apply or cancel */
  get changed() {
    const [x0, y0, x1, y1] = this.frame
    return Boolean(this.angle || x0 || y0 || x1 !== this.size[0] || y1 !== this.size[1])
  }
}

/** what one adjustment of the crop leaves: the frame and the options */
interface CropValues {
  frame: Frame
  angle: number
  aspect: Aspect
  customWidth: number
  customHeight: number
  swapped: boolean
}

export interface CropHandler extends ToolHandler {
  state: CropState
  setAspect(aspect: Aspect): void
  setCustom(width: number, height: number): void
  swap(): void
  setAngle(degrees: number): void
  /** the frame back on the whole picture if the picture's size changed (undo, redo) */
  sync(): void
}

/** the eight handles, as which sides they move: −1 the start side, 1 the end side, 0 neither */
const HANDLES = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
] as const
const CURSORS = ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize']

export const crop: ToolFactory = (ctx: ToolContext) => {
  const state = new CropState()
  const { doc } = ctx
  let drag: { handle: number; from: [number, number]; frame: Frame; before: CropValues } | null =
    null
  let hover = 'default'
  let turned: { canvas: HTMLCanvasElement; version: number } | null = null
  /** the user's changes since the frame started (null before the first) */
  let steps: Adjustments<CropValues> | null = null
  /** when Straighten last changed: a run of changes less than a second apart is one adjustment */
  let angleAt = -Infinity

  const values = (): CropValues => ({
    frame: state.frame,
    angle: state.angle,
    aspect: state.aspect,
    customWidth: state.customWidth,
    customHeight: state.customHeight,
    swapped: state.swapped,
  })
  function restore(v: CropValues) {
    Object.assign(state, v)
    ctx.draw()
  }
  /** a change by the user from `before`: one adjustment of the pending crop */
  function record(before: CropValues, join = false) {
    steps ??= new Adjustments(before)
    steps.push(values(), join)
    state.touched = true
    if (!join) angleAt = -Infinity
  }
  /** `change` as one adjustment */
  function adjust(change: () => void) {
    const before = values()
    change()
    record(before)
  }

  const fit = (f: Frame) => fitInside(f, doc.width, doc.height, state.angle)
  /** width ÷ height of the aspect, or null for Free */
  function ratio(): number | null {
    const [a, b] =
      state.aspect === 'free'
        ? [0, 0]
        : state.aspect === 'original'
          ? [doc.width, doc.height]
          : state.aspect === 'custom'
            ? [state.customWidth, state.customHeight]
            : state.aspect.split(':').map(Number)
    if (!(a! > 0 && b! > 0)) return null
    return state.swapped && state.aspect !== 'custom' ? b! / a! : a! / b!
  }
  const keepRatio = () => {
    const r = ratio()
    if (r) state.frame = withRatio(state.frame, r, doc.width, doc.height, state.angle)
  }
  const applyRatio = () => {
    keepRatio()
    ctx.draw()
  }
  function reset(frame: Frame = [0, 0, doc.width, doc.height]) {
    state.size = [doc.width, doc.height]
    state.angle = 0
    state.frame = frame
    state.touched = false
    steps = null
    drag = null
  }
  /** the frame for the drag so far, which counts as the user's change once it differs */
  function dragTo(p: ToolPointer) {
    const f = dragged(p)
    if (f.some((v, i) => v !== drag!.frame[i])) state.touched = true
    state.frame = f
  }
  const sync = () => {
    if (state.size[0] === doc.width && state.size[1] === doc.height) return
    reset()
    keepRatio()
  }

  /** the handle under a picture point (within `handleReach`), -2 inside the frame, -1 outside */
  function hit(x: number, y: number): number {
    const [x0, y0, x1, y1] = state.frame
    let best = -1
    let distance = handleReach(Math.min(x1 - x0, y1 - y0) * ctx.view.zoom)
    HANDLES.forEach(([hx, hy], i) => {
      const d =
        Math.hypot(x - [x0, (x0 + x1) / 2, x1][hx + 1]!, y - [y0, (y0 + y1) / 2, y1][hy + 1]!) *
        ctx.view.zoom
      if (d <= distance) [best, distance] = [i, d]
    })
    return best >= 0 ? best : x > x0 && x < x1 && y > y0 && y < y1 ? -2 : -1
  }

  /** the frame for the drag so far: moved, or resized by its handle keeping the ratio */
  function dragged(p: ToolPointer): Frame {
    const { handle, from, frame } = drag!
    const dx = p.x - from[0]
    const dy = p.y - from[1]
    const W = doc.width
    const H = doc.height
    if (handle === -2) {
      const across = reach(
        frame,
        [frame[0] + dx, frame[1], frame[2] + dx, frame[3]],
        W,
        H,
        state.angle,
      )
      return reach(
        across,
        [across[0], across[1] + dy, across[2], across[3] + dy],
        W,
        H,
        state.angle,
      )
    }
    const [hx, hy] = HANDLES[handle]!
    let [x0, y0, x1, y1] = frame
    if (hx < 0) x0 += dx
    if (hx > 0) x1 += dx
    if (hy < 0) y0 += dy
    if (hy > 0) y1 += dy
    const r = ratio()
    if (r) {
      let w = Math.max(0, x1 - x0)
      let h = Math.max(0, y1 - y0)
      if (hx && hy) {
        if (w / r > h) h = w / r
        else w = h * r
      } else if (hx) h = w / r
      else w = h * r
      const cx = (frame[0] + frame[2]) / 2
      const cy = (frame[1] + frame[3]) / 2
      ;[x0, x1] = hx < 0 ? [x1 - w, x1] : hx > 0 ? [x0, x0 + w] : [cx - w / 2, cx + w / 2]
      ;[y0, y1] = hy < 0 ? [y1 - h, y1] : hy > 0 ? [y0, y0 + h] : [cy - h / 2, cy + h / 2]
    }
    return reach(frame, [x0, y0, x1, y1], W, H, state.angle)
  }

  /** the flattened picture on a canvas, for drawing it turned */
  function turnedPicture(): HTMLCanvasElement {
    if (turned?.version !== ctx.version) {
      const p = ctx.snapshot()
      const canvas = turned?.canvas ?? document.createElement('canvas')
      canvas.width = p.width
      canvas.height = p.height
      canvas
        .getContext('2d')!
        .putImageData(
          new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height),
          0,
          0,
        )
      turned = { canvas, version: ctx.version }
    }
    return turned.canvas
  }

  const handler: CropHandler = {
    state,
    options: CropOptions,
    cursor: () => hover,
    sync,
    activate() {
      const box = doc.selection && bounds(doc.selection, doc.width, doc.height)
      reset(box ?? undefined)
      applyRatio()
    },
    pending(): Pending | null {
      sync()
      if (!state.touched) return null
      return {
        undo() {
          if (steps?.undo()) restore(steps.current)
          else handler.cancel!()
          ctx.draw()
        },
        redo() {
          if (steps?.redo()) restore(steps.current)
        },
        get canRedo() {
          return steps?.canRedo ?? false
        },
      }
    },
    deactivate() {
      drag = null
      // an untouched frame starts afresh next time
      if (!state.touched) reset()
    },
    down(p) {
      sync()
      const handle = hit(p.x, p.y)
      drag =
        handle === -1 ? null : { handle, from: [p.x, p.y], frame: state.frame, before: values() }
    },
    move(p) {
      if (drag && p.buttons) dragTo(p)
      else {
        const h = hit(p.x, p.y)
        hover = h === -2 ? 'move' : h < 0 ? 'default' : CURSORS[h % 4]!
      }
    },
    up(p) {
      const d = drag
      if (d) dragTo(p)
      drag = null
      if (d && state.frame.some((v, i) => v !== d.frame[i])) record(d.before)
      ctx.draw()
    },
    setAspect(aspect) {
      adjust(() => {
        state.aspect = aspect
        applyRatio()
      })
    },
    setCustom(width, height) {
      adjust(() => {
        state.customWidth = Math.max(1, width || 1)
        state.customHeight = Math.max(1, height || 1)
        applyRatio()
      })
    },
    swap() {
      adjust(() => {
        if (state.aspect === 'custom')
          [state.customWidth, state.customHeight] = [state.customHeight, state.customWidth]
        else state.swapped = !state.swapped
        if (state.aspect === 'free') {
          const [x0, y0, x1, y1] = state.frame
          const cx = (x0 + x1) / 2
          const cy = (y0 + y1) / 2
          state.frame = fit([
            cx - (y1 - y0) / 2,
            cy - (x1 - x0) / 2,
            cx + (y1 - y0) / 2,
            cy + (x1 - x0) / 2,
          ])
        }
        applyRatio()
      })
    },
    setAngle(degrees) {
      sync()
      const before = values()
      state.angle = Math.max(-45, Math.min(45, Number(degrees) || 0))
      state.frame = fit(state.frame)
      const now = performance.now()
      const join = now - angleAt < 1000
      record(before, join)
      angleAt = now
      ctx.draw()
    },
    commit() {
      sync()
      if (!state.changed) {
        if (state.touched) reset()
        return false
      }
      const [fx0, fy0, fx1, fy1] = state.frame
      const x0 = Math.max(0, Math.round(fx0))
      const y0 = Math.max(0, Math.round(fy0))
      const w = Math.max(1, Math.min(doc.width - x0, Math.round(fx1 - fx0)))
      const h = Math.max(1, Math.min(doc.height - y0, Math.round(fy1 - fy0)))
      const angle = state.angle
      // no longer pending before the step: the document applies what is pending before a step
      reset()
      // every layer and every mask
      if (angle) cropTurned(doc, [x0, y0, x0 + w, y0 + h], angle, state.deleteCropped)
      else
        reframe(doc, [x0, y0, x0 + w, y0 + h], 'crop', {
          deleteCropped: state.deleteCropped,
          dropSelection: true,
        })
      reset()
      ctx.draw()
      return true
    },
    cancel() {
      sync()
      if (!state.changed && !drag && !state.touched) return false
      reset()
      applyRatio()
      return true
    },
    overlay(c) {
      sync()
      const { zoom, x, y } = ctx.view
      const W = doc.width
      const H = doc.height
      if (state.angle) {
        // the picture turned under the frame
        c.clearRect(x, y, W * zoom, H * zoom)
        c.save()
        c.translate(x + (W / 2) * zoom, y + (H / 2) * zoom)
        c.rotate((state.angle * Math.PI) / 180)
        c.drawImage(turnedPicture(), (-W / 2) * zoom, (-H / 2) * zoom, W * zoom, H * zoom)
        c.restore()
      }
      const [x0, y0, x1, y1] = state.frame.map((v, i) => (i % 2 ? y : x) + v * zoom) as Frame
      // dimmed outside the frame
      c.beginPath()
      c.rect(0, 0, c.canvas.width, c.canvas.height)
      c.rect(x0, y0, x1 - x0, y1 - y0)
      c.fillStyle = 'rgba(0, 0, 0, 0.5)'
      c.fill('evenodd')
      c.lineWidth = 1
      c.strokeStyle = '#fff'
      c.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1)
      c.fillStyle = '#fff'
      c.strokeStyle = '#000'
      for (const [hx, hy] of HANDLES) {
        const sx = Math.round([x0, (x0 + x1) / 2, x1][hx + 1]!) + 0.5
        const sy = Math.round([y0, (y0 + y1) / 2, y1][hy + 1]!) + 0.5
        c.fillRect(sx - 4, sy - 4, 8, 8)
        c.strokeRect(sx - 4, sy - 4, 8, 8)
      }
    },
  }
  return handler
}
