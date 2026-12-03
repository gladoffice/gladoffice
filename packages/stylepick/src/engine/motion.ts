// SPDX-License-Identifier: Apache-2.0
/** Motion: entrances in reading order, emphasis and the page transition (docs/spec/stylepick.md 5.8.8). */
import type { CanvasElement, ElementAnimation, Page } from '@gladoffice/artboard/model'
import { styleRoleOf } from './roles'
import type { WriteCtx } from './text'

type Part = 'heading' | 'text' | 'picture' | 'other'
const PART: Record<string, Part | null> = {
  heading: 'heading',
  number: 'heading',
  quote: 'heading',
  body: 'text',
  label: 'text',
  button: 'text',
  frame: 'picture',
  icon: 'other',
  chart: 'other',
  ground: null,
  texture: null,
}
/** A drawing is part of an illustration: the style never writes it, motion included. */
const UNOWNED = new Set(['drawing'])

/** The element's own part; undefined when the style does not own its motion. */
const ownPart = (el: CanvasElement): Part | null | undefined => {
  const role = styleRoleOf(el)
  if (role === null || UNOWNED.has(role)) return undefined
  // an ornament or texture the user changed is left alone, its motion included (5.8.2)
  if ((role === 'ornament' || role === 'texture') && el.custom?.length) return undefined
  // a hidden ornament blank shows nothing, so it takes no entrance slot
  if (role === 'ornament' && el.hidden) return null
  return role in PART ? PART[role] : 'other'
}
/** A group takes the part of its first descendant that has one. */
function partOf(el: CanvasElement): Part | null | undefined {
  const own = ownPart(el)
  if (own !== undefined || el.type !== 'group' || el.deco === 'drawing') return own
  for (const child of el.children) {
    const part = partOf(child)
    if (part) return part
  }
  return undefined
}

function clear(el: CanvasElement, ctx: WriteCtx): void {
  if (!ctx.skip(el, 'animation')) delete el.animation
  if (!ctx.skip(el, 'animations')) delete el.animations
}

/** Nested elements the style owns lose their motion: only top-level elements animate. */
function clearNested(el: CanvasElement, ctx: WriteCtx): void {
  if (el.type !== 'group') return
  for (const child of el.children) {
    if (child.type !== 'media' && ownPart(child) !== undefined) clear(child, ctx)
    clearNested(child, ctx)
  }
}

export function writeMotion(page: Page, ctx: WriteCtx): void {
  const M = ctx.style.values.motion
  const owned = page.elements
    .map((el, index) => ({ el, index, part: el.type === 'media' ? undefined : partOf(el) }))
    .filter((o) => o.part !== undefined)
  for (const { el } of owned) clearNested(el, ctx)
  const reading = [...owned].sort((a, b) => a.el.y - b.el.y || a.el.x - b.el.x || a.index - b.index)
  const entering = reading.filter(
    (o) => (o.part && M.entrance[o.part]) || (ctx.skip(o.el, 'animation') && o.el.animation),
  )
  const emphasised = reading.filter((o) => {
    const role = styleRoleOf(o.el)
    return M.emphasis && (role === 'button' || role === 'number')
  })
  for (const o of owned) {
    const k = entering.indexOf(o)
    if (!ctx.skip(o.el, 'animation')) {
      const effect = o.part && M.entrance[o.part]
      if (k >= 0 && effect && o.part) {
        const animation: ElementAnimation = {
          effect,
          duration: M.duration[o.part],
          delay: k ? M.stagger : 0,
          trigger: 'auto',
          order: k,
          // stop motion: held steps, not the effect's smooth easing
          ...(M.easing ? { easing: M.easing } : {}),
        }
        o.el.animation = animation
      } else delete o.el.animation
    }
    if (!ctx.skip(o.el, 'animations')) {
      const j = emphasised.indexOf(o)
      if (j >= 0 && M.emphasis)
        o.el.animations = [
          {
            effect: M.emphasis,
            duration: M.duration.text,
            delay: 0,
            trigger: 'auto',
            order: entering.length + j,
          },
        ]
      else delete o.el.animations
    }
  }
  if (!page.custom?.includes('transition')) {
    if (M.transition) page.transition = { ...M.transition }
    else delete page.transition
  }
}
