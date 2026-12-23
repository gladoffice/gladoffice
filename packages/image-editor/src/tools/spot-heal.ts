// SPDX-License-Identifier: Apache-2.0
// Spot healing brush (docs/spec/image-editor.md, Retouch tools): painting marks an area,
// shown as a tint; on release the content-aware fill (the patch worker) fills it from the
// pixels round it, searching only near the stroke. One undo step.
import '../late/words'
import { isPlatformCancellation } from '@gladoffice/platform'
import { capturePaintTarget } from '../editor/lock'
import { fillMode } from '../fill-mode'
import { fillSelection, spotHealMargin, type Fill } from '../patch'
import { bounds } from '../selection'
import type { ToolContext } from './context'
import type { RetouchHandler } from './retouch/clone-brush.svelte'
import { Dabs } from './retouch/dabs'
import RetouchOptions from './retouch/RetouchOptions.svelte'

/** `fill` stands in for the patch worker in tests */
export function spotHeal(ctx: ToolContext, fill?: Fill): RetouchHandler {
  let stroke: {
    marks: Dabs
    target: ReturnType<typeof capturePaintTarget>
    margin: number
    smart: boolean
  } | null = null
  return {
    kind: 'spotHeal',
    options: RetouchOptions,
    cursor: 'crosshair',
    brushOutline: true,
    down(p) {
      const marks = new Dabs(ctx, undefined, undefined, 1)
      stroke = {
        marks,
        target: capturePaintTarget(ctx),
        margin: spotHealMargin(ctx.brush.size),
        smart: fillMode.ai,
      }
      marks.follow(p)
      ctx.draw()
    },
    move(p) {
      stroke?.marks.follow(p)
    },
    up(_p, submit = (command) => command()) {
      if (!stroke) return
      const { marks, target, margin, smart } = stroke
      stroke = null
      marks.end()
      const { doc } = ctx
      return submit(async () => {
        ctx.hold('spot-heal')
        try {
          const layer = target()
          if (!layer) return
          const box = bounds(marks.coverage, doc.width, doc.height)
          if (!box) return
          ctx.notice(ctx.t('patching'))
          // the notice's Cancel and Escape stop it: no step, the layer as it was
          const signal = ctx.cancellable()
          const edit = doc.begin('spotHeal', layer)
          if (!edit) return
          edit.touch(...box)
          await fillSelection(
            layer.pixels,
            marks.coverage,
            fill,
            margin,
            (share) => ctx.notice(ctx.t('patchingShare', { percent: ctx.percent(share) })),
            signal,
            smart,
          )
          doc.commit(edit)
          ctx.notice('')
        } catch (error) {
          ctx.notice(isPlatformCancellation(error) ? '' : ctx.t('patchFailed'))
        } finally {
          ctx.release('spot-heal')
          ctx.draw()
        }
      })
    },
    cancel() {
      if (!stroke) return false
      stroke = null
      ctx.draw()
      return true
    },
    overlay(c) {
      if (!stroke) return
      const { x, y, zoom } = ctx.view
      const t = stroke.marks.trail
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
