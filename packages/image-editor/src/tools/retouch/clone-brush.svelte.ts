// SPDX-License-Identifier: Apache-2.0
// Clone stamp and healing brush (docs/spec/image-editor.md, Retouch tools): Alt-click sets
// the source (a cross marks it); a stroke copies the pixels at the same offset from it,
// reading the picture as it was when the stroke began. The healing brush then blends the
// painted area into its surroundings with the membrane of `src/clone.ts`. The pixel code is
// in clone-paint.ts.
import '../../late/words'
import type { TileEdit } from '../../history'
import type { Pixels } from '../../pixels'
import type { ToolContext, ToolHandler } from '../context'
import { clonePaint, healStroke, restoreCovered } from './clone-paint'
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
  let run: {
    dabs: Dabs
    edit: TileEdit
    layer: Pixels
    src: Pixels | null
    dx: number
    dy: number
  } | null = null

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
      const layer = doc.layer.pixels
      const edit = doc.begin(kind)
      if (!edit) return
      const src = state.sampleAll ? ctx.snapshot() : null
      const dx = Math.round(offset[0])
      const dy = Math.round(offset[1])
      const opacity = kind === 'stamp' ? ctx.brush.opacity / 100 : 1
      const dabs = new Dabs(ctx, clonePaint(layer, edit, src, dx, dy, opacity), (x0, y0, x1, y1) =>
        edit.touch(x0, y0, x1, y1),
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
      r.dabs.end()
      // the painted area keeps the source's texture, blended at its edge as Patch does
      if (kind === 'heal') healStroke(r.dabs, r.edit, r.layer, r.src, r.dx, r.dy)
      ctx.doc.commit(r.edit)
    },
    cancel() {
      if (!run) return false
      restoreCovered(run.dabs, run.edit, run.layer)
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
