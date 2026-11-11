// SPDX-License-Identifier: Apache-2.0
// Clone stamp and healing brush (docs/spec/picture-editor.md, Retouch tools): Alt-click sets
// the source (a cross marks it); a stroke copies the pixels at the same offset from it,
// reading the picture as it was when the stroke began. The healing brush then blends the
// painted area into its surroundings with the membrane of `src/clone.ts`.
import { cloneFrom } from '../../clone'
import type { TileEdit } from '../../history'
import type { Pixels } from '../../pixels'
import type { ToolContext, ToolHandler } from '../context'
import { Dabs } from './dabs'
import RetouchOptions from './RetouchOptions.svelte'

/** the options the options bar changes */
export class CloneState {
  /** on: the offset stays for the next strokes; off: every stroke starts at the source */
  aligned = $state(true)
  /** Sample: All layers (the visible picture) instead of the current layer */
  sampleAll = $state(false)
}

/** a retouch tool's handler, as its options read it */
export interface RetouchHandler extends ToolHandler {
  kind: 'stamp' | 'heal' | 'spotHeal'
  /** Aligned and Sample (clone stamp and healing brush) */
  state?: CloneState
}
export type CloneHandler = RetouchHandler & { state: CloneState }

export function cloneBrush(ctx: ToolContext, kind: 'stamp' | 'heal'): CloneHandler {
  const state = new CloneState()
  let source: [number, number] | null = null
  let offset: [number, number] | null = null
  let pointer: [number, number] = [0, 0]
  let hinted = false
  let run: { dabs: Dabs; edit: TileEdit; layer: Pixels; src: Pixels | null; dx: number; dy: number } | null = null
  const from = [0, 0, 0, 0]
  const under = [0, 0, 0, 0]

  /** the painted pixels back as they were */
  const restore = (r: NonNullable<typeof run>) => {
    const [x0, y0, x1, y1] = r.dabs.box
    const { width, data } = r.layer
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++)
        if (r.dabs.coverage[y * width + x]) {
          r.edit.original(x, y, under)
          data.set(under, (y * width + x) * 4)
        }
  }

  return {
    kind,
    state,
    options: RetouchOptions,
    cursor: 'crosshair',
    brushOutline: true,
    amount(percent) {
      if (kind !== 'stamp') return false
      ctx.brush.opacity = percent
      return true
    },
    down(p) {
      pointer = [p.x, p.y]
      if (p.alt) {
        source = [p.x, p.y]
        offset = null
        if (hinted) ctx.notice('')
        hinted = false
        return ctx.draw()
      }
      if (!source) {
        hinted = true
        return ctx.notice(ctx.t('sourceHint'))
      }
      if (!offset || !state.aligned) offset = [source[0] - p.x, source[1] - p.y]
      const { doc } = ctx
      const { width: W, height: H } = doc
      const layer = doc.layer.pixels
      const edit = doc.begin(kind)
      const src = state.sampleAll ? ctx.snapshot() : null
      const dx = Math.round(offset[0])
      const dy = Math.round(offset[1])
      const opacity = kind === 'stamp' ? ctx.brush.opacity / 100 : 1
      const dabs = new Dabs(
        ctx,
        (x, y, c) => {
          const sx = x + dx
          const sy = y + dy
          if (sx < 0 || sy < 0 || sx >= W || sy >= H) return
          if (src) for (let k = 0; k < 4; k++) from[k] = src.data[(sy * W + sx) * 4 + k]!
          else edit.original(sx, sy, from)
          edit.original(x, y, under)
          const a = (from[3]! / 255) * (c / 255) * opacity
          const da = under[3]! / 255
          const oa = a + da * (1 - a)
          const i = (y * W + x) * 4
          for (let k = 0; k < 3; k++) layer.data[i + k] = oa ? (from[k]! * a + under[k]! * da * (1 - a)) / oa : 0
          layer.data[i + 3] = oa * 255
        },
        (x0, y0, x1, y1) => edit.touch(x0, y0, x1, y1),
      )
      run = { dabs, edit, layer, src, dx, dy }
      dabs.follow(p)
      ctx.recomposite(dabs.box)
    },
    move(p) {
      pointer = [p.x, p.y]
      if (!run) return
      run.dabs.follow(p)
      ctx.recomposite(run.dabs.box)
    },
    up() {
      const r = run
      run = null
      if (!r) return
      if (kind === 'heal' && r.dabs.trail.length) {
        // the painted area keeps the source's texture, blended at its edge as Patch does
        restore(r)
        cloneFrom(r.layer, r.dabs.coverage, r.src ?? r.layer, r.dx, r.dy)
      }
      ctx.doc.commit(r.edit)
    },
    cancel() {
      if (!run) return false
      restore(run)
      ctx.recomposite(run.dabs.box)
      run = null
      return true
    },
    deactivate() {
      if (hinted) ctx.notice('')
      hinted = false
    },
    overlay(c) {
      const at = run && offset ? [pointer[0] + offset[0], pointer[1] + offset[1]] : source
      if (!at) return
      const { view } = ctx
      const x = view.x + at[0]! * view.zoom
      const y = view.y + at[1]! * view.zoom
      c.beginPath()
      c.moveTo(x - 7, y)
      c.lineTo(x + 7, y)
      c.moveTo(x, y - 7)
      c.lineTo(x, y + 7)
      c.lineWidth = 3
      c.strokeStyle = '#000'
      c.stroke()
      c.lineWidth = 1
      c.strokeStyle = '#fff'
      c.stroke()
    },
  }
}
