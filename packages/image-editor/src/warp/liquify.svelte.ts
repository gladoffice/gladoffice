// SPDX-License-Identifier: Apache-2.0
// Liquify (docs/spec/image-editor.md, Full image editor › Warps): a full-canvas mode on the
// active layer (or the selection) with Push, Twirl, Pucker, Bloat and Reconstruct, each with
// Size and Strength. A displacement field at a quarter of the resolution says where each
// pixel takes its colour from (bilinear in the field and in the picture); the preview is
// redrawn where the field changed, once a frame. OK applies as one undo step, Cancel leaves
// the layer as it was.
import '../late/words'
import type { TileEdit } from '../history'
import { Adjustments, type Pending } from '../pending'
import { sample, type Pixels } from '../pixels'
import type { ToolContext, ToolHandler, ToolPointer } from '../tools/context'
import type { Box } from '../transform'
import LiquifyOptions from './LiquifyOptions.svelte'

export const LIQUIFY_TOOLS = ['push', 'twirl', 'pucker', 'bloat', 'reconstruct'] as const
type LiquifyTool = (typeof LIQUIFY_TOOLS)[number]

export interface LiquifyState {
  tool: LiquifyTool
  /** brush diameter in picture pixels */
  size: number
  /** 1–100 */
  strength: number
}

export interface LiquifyHandler extends ToolHandler {
  readonly state: LiquifyState
}

/** one field node every `CELL` picture pixels */
const CELL = 4

export function liquify(ctx: ToolContext): LiquifyHandler {
  const { doc } = ctx
  const state = $state<LiquifyState>({ tool: 'push', size: 100, strength: 50 })
  let session: {
    pixels: Pixels
    base: Pixels
    edit: TileEdit
    mask: Uint8Array | null
    fw: number
    fh: number
    dx: Float32Array
    dy: Float32Array
  } | null = null
  /** the box to redraw at the next frame */
  let dirty: Box | null = null
  let pending = 0
  let last: [number, number] | null = null
  let pointer: [number, number] | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let touched = false
  /** the field after each stroke, the last 20 (Ctrl/⌘+Z steps back through them) */
  let steps: Adjustments<{ dx: Float32Array; dy: Float32Array }> | null = null
  /** the stroke under way dabbed */
  let dabbed = false
  const field = () => ({ dx: new Float32Array(session!.dx), dy: new Float32Array(session!.dy) })

  /** the displacement at picture point (x, y), bilinear between the nodes */
  function displacement(x: number, y: number, out: [number, number]) {
    const { fw, fh, dx, dy } = session!
    const fx = Math.min(fw - 1, Math.max(0, x / CELL))
    const fy = Math.min(fh - 1, Math.max(0, y / CELL))
    const i = Math.min(fw - 2, Math.floor(fx))
    const j = Math.min(fh - 2, Math.floor(fy))
    const u = fx - i
    const v = fy - j
    const a = j * fw + i
    for (const [field, k] of [
      [dx, 0],
      [dy, 1],
    ] as const) {
      const top = field[a]! + (field[a + 1]! - field[a]!) * u
      const bottom = field[a + fw]! + (field[a + fw + 1]! - field[a + fw]!) * u
      out[k] = top + (bottom - top) * v
    }
  }

  /** draws the layer inside `box` from the picture as it was, through the field */
  function render([x0, y0, x1, y1]: Box) {
    const { base, mask } = session!
    const { width, height } = base
    const data = session!.pixels.data
    const d: [number, number] = [0, 0]
    for (let y = Math.max(0, y0); y < Math.min(height, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) {
        const q = y * width + x
        const m = mask ? mask[q]! / 255 : 1
        if (m <= 0) continue
        displacement(x, y, d)
        const c = sample(
          base,
          Math.min(width - 1, Math.max(0, x + d[0])),
          Math.min(height - 1, Math.max(0, y + d[1])),
        )
        for (let k = 0; k < 4; k++)
          data[q * 4 + k] = base.data[q * 4 + k]! + (c[k]! - base.data[q * 4 + k]!) * m
      }
  }
  function flush() {
    pending = 0
    if (!session || !dirty) return
    const box = dirty
    dirty = null
    render(box)
    ctx.recomposite(box)
    ctx.draw()
  }
  /** the preview, at the next frame (at once without one) */
  function schedule(box: Box) {
    dirty = dirty
      ? [
          Math.min(dirty[0], box[0]),
          Math.min(dirty[1], box[1]),
          Math.max(dirty[2], box[2]),
          Math.max(dirty[3], box[3]),
        ]
      : box
    if (pending) return
    if (typeof requestAnimationFrame !== 'function') return flush()
    pending = requestAnimationFrame(() => {
      void ctx.enqueue(flush, { finish: false, press: false })
    })
  }

  /** one dab of the current tool at (cx, cy); `vx`, `vy`: the push's move */
  function dab(cx: number, cy: number, vx = 0, vy = 0) {
    const { fw, fh, dx, dy } = session!
    const r = Math.max(1, state.size / 2)
    const s = state.strength / 100
    const tool = state.tool
    const i0 = Math.max(0, Math.floor((cx - r) / CELL))
    const j0 = Math.max(0, Math.floor((cy - r) / CELL))
    const i1 = Math.min(fw - 1, Math.ceil((cx + r) / CELL))
    const j1 = Math.min(fh - 1, Math.ceil((cy + r) / CELL))
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const ox = i * CELL - cx
        const oy = j * CELL - cy
        const d2 = (ox * ox + oy * oy) / (r * r)
        if (d2 >= 1) continue
        // a smooth falloff to the brush's edge
        const f = (1 - d2) * (1 - d2) * s
        const n = j * fw + i
        if (tool === 'push') {
          // the colours under the brush go with the move: each node reads from behind it
          dx[n] = dx[n]! - vx * f
          dy[n] = dy[n]! - vy * f
        } else if (tool === 'twirl') {
          // clockwise on screen: each node reads from a little anticlockwise of it
          const a = -0.15 * f
          dx[n] = dx[n]! + ox * Math.cos(a) - oy * Math.sin(a) - ox
          dy[n] = dy[n]! + ox * Math.sin(a) + oy * Math.cos(a) - oy
        } else if (tool === 'pucker' || tool === 'bloat') {
          // pucker reads from farther out (the picture shrinks to the centre); bloat from nearer in
          const k = (tool === 'pucker' ? 0.08 : -0.08) * f
          dx[n] = dx[n]! + ox * k
          dy[n] = dy[n]! + oy * k
        } else {
          dx[n] = dx[n]! * (1 - 0.3 * f)
          dy[n] = dy[n]! * (1 - 0.3 * f)
        }
      }
    touched = true
    dabbed = true
    const e = r + 2 * CELL
    schedule([Math.floor(cx - e), Math.floor(cy - e), Math.ceil(cx + e), Math.ceil(cy + e)])
  }

  /** dabs along the drag from the last point, a quarter of the size apart */
  function stroke(p: ToolPointer) {
    if (!last) return
    for (const pt of p.points) {
      const [lx, ly] = last
      const dist = Math.hypot(pt.x - lx, pt.y - ly)
      const spacing = Math.max(1, state.size / 8)
      if (state.tool === 'push') {
        if (dist < spacing) continue
        dab(lx, ly, pt.x - lx, pt.y - ly)
        last = [pt.x, pt.y]
      } else {
        const steps = Math.max(1, Math.floor(dist / spacing))
        for (let k = 1; k <= steps; k++)
          dab(lx + ((pt.x - lx) * k) / steps, ly + ((pt.y - ly) * k) / steps)
        last = [pt.x, pt.y]
      }
    }
  }

  function stop() {
    clearInterval(timer)
    timer = undefined
    last = null
  }
  function end() {
    stop()
    if (pending && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pending)
    pending = 0
    dirty = null
    session = null
    ctx.draw()
  }

  const handler: LiquifyHandler = {
    state,
    options: LiquifyOptions,
    cursor: 'none',
    activate() {
      const p = doc.layer.pixels
      if (doc.layer.kind || !p.width) {
        ctx.notice(ctx.t('noPixels'))
        return ctx.exitMode?.()
      }
      if (doc.lockedLayer()) return ctx.exitMode?.()
      const edit = doc.begin('liquify')
      if (!edit) return
      edit.touchAll()
      const fw = Math.ceil(p.width / CELL) + 1
      const fh = Math.ceil(p.height / CELL) + 1
      session = {
        pixels: p,
        base: { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) },
        edit,
        mask: doc.selection,
        fw,
        fh,
        dx: new Float32Array(fw * fh),
        dy: new Float32Array(fw * fh),
      }
      touched = false
      steps = new Adjustments(field(), 20)
    },
    pending(): Pending | null {
      const s = session
      const list = steps
      if (!s || !list) return null
      const show = () => {
        stop()
        s.dx.set(list.current.dx)
        s.dy.set(list.current.dy)
        touched = true
        schedule([0, 0, s.base.width, s.base.height])
      }
      return {
        undo() {
          if (list.undo()) return show()
          handler.cancel!()
          ctx.exitMode?.()
        },
        redo() {
          if (list.redo()) show()
        },
        canRedo: list.canRedo,
      }
    },
    down(p) {
      if (!session) return
      dabbed = false
      last = [p.x, p.y]
      pointer = [p.x, p.y]
      if (state.tool === 'push') return
      dab(p.x, p.y)
      // holding still keeps twirling, puckering, bloating or reconstructing
      timer = setInterval(() => last && dab(...last), 50)
    },
    move(p) {
      pointer = [p.x, p.y]
      if (session && last && p.buttons) stroke(p)
      ctx.draw()
    },
    up() {
      stop()
      if (session && dabbed) steps?.push(field())
      dabbed = false
    },
    commit() {
      if (!session) return false
      if (touched && (session.dx.some(Boolean) || session.dy.some(Boolean))) {
        render([0, 0, session.base.width, session.base.height])
        doc.commit(session.edit)
      }
      end()
      ctx.recomposite()
      return true
    },
    cancel() {
      if (!session) return false
      session.pixels.data.set(session.base.data)
      end()
      ctx.recomposite()
      return true
    },
    deactivate() {
      handler.cancel!()
    },
    overlay(c) {
      if (!pointer || !session) return
      const { x, y, zoom } = ctx.view
      c.globalCompositeOperation = 'difference'
      c.beginPath()
      c.arc(
        x + pointer[0] * zoom,
        y + pointer[1] * zoom,
        Math.max(1, (state.size / 2) * zoom),
        0,
        Math.PI * 2,
      )
      c.strokeStyle = '#fff'
      c.stroke()
    },
  }
  return handler
}
