// SPDX-License-Identifier: Apache-2.0
// Spot healing brush (docs/spec/image-editor.md, Retouch tools): painting marks an area,
// shown as a tint; on release the content-aware fill (the patch worker) fills it from the
// pixels round it, searching only near the stroke. One undo step.
import { isPlatformCancellation } from '@gladoffice/platform'
import { fillSelection, spotHealMargin, type Fill } from '../patch'
import { bounds } from '../selection'
import type { ToolContext } from './context'
import type { RetouchHandler } from './retouch/clone-brush.svelte'
import { Dabs } from './retouch/dabs'
import RetouchOptions from './retouch/RetouchOptions.svelte'

/** `fill` stands in for the patch worker in tests */
export function spotHeal(ctx: ToolContext, fill?: Fill): RetouchHandler {
  let marks: Dabs | null = null
  return {
    kind: 'spotHeal',
    options: RetouchOptions,
    cursor: 'crosshair',
    brushOutline: true,
    down(p) {
      marks = new Dabs(ctx, undefined, undefined, 1)
      marks.follow(p)
      ctx.draw()
    },
    move(p) {
      marks?.follow(p)
    },
    async up() {
      const area = marks
      marks = null
      area?.end()
      const { doc } = ctx
      const box = area && bounds(area.coverage, doc.width, doc.height)
      if (!area || !box) return ctx.draw()
      await ctx.quiesce('spot-heal', 'release')
      try {
        if (doc.lockedLayer()) return
        ctx.notice(ctx.t('patching'))
        // the notice's Cancel and Escape stop it: no step, the layer as it was
        const signal = ctx.cancellable()
        const edit = doc.begin('spotHeal')
        edit.touch(...box)
        await fillSelection(
          doc.layer.pixels,
          area.coverage,
          fill,
          spotHealMargin(ctx.brush.size),
          (share) => ctx.notice(ctx.t('patchingShare', { percent: ctx.percent(share) })),
          signal,
        )
        doc.commit(edit)
        ctx.notice('')
      } catch (error) {
        ctx.notice(isPlatformCancellation(error) ? '' : ctx.t('patchFailed'))
      } finally {
        ctx.release('spot-heal')
        ctx.draw()
      }
    },
    cancel() {
      if (!marks) return false
      marks = null
      ctx.draw()
      return true
    },
    overlay(c) {
      if (!marks) return
      const { x, y, zoom } = ctx.view
      const t = marks.trail
      c.beginPath()
      for (let i = 0; i < t.length; i += 3) {
        const cx = x + t[i]! * zoom
        const cy = y + t[i + 1]! * zoom
        const r = t[i + 2]! * zoom
        c.moveTo(cx + r, cy)
        c.arc(cx, cy, r, 0, Math.PI * 2)
      }
      c.fillStyle = 'rgba(255, 48, 48, 0.4)'
      c.fill()
    },
  }
}
