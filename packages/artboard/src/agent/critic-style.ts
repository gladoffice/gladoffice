// SPDX-License-Identifier: Apache-2.0
/**
 * `design_check`'s `style` check (docs/spec/agent-editors.md, Design critic; stylepick.md 4.5):
 * elements that use what the document's style never uses. The rules come from the host
 * (`DesignService.styleRules`); artboard never reads stylepick's data itself.
 */
import { adjustmentsOf } from '../data/adjust'
import { DESIGN_ITEMS, type CanvasElement } from '../types'
import { push, union, type Ctx, type Item } from './critic-base'
import type { Box } from './critic-types'
import { hueFamily, type NeverItem, type StyleRules } from './style-never'

const isIcon = (el: CanvasElement) => el.type === 'image' && el.generated?.kind === 'icon'
const LINED = new Set(['divider', 'border', 'ornament-line', 'connector'])

/**
 * Whether a style item writes this element (stylepick's ownership, engine/items.ts ownerOf; a
 * whole style also writes the page's texture and ornaments, engine/texture.ts, ornaments.ts).
 */
function writes(item: string, el: CanvasElement): boolean {
  if (!el.role && !el.deco) return false
  switch (item) {
    case 'texture':
      return el.deco === 'texture'
    case 'ornaments':
      return el.deco === 'ornament'
    case 'shapes':
      return (el.type === 'shape' && el.deco === 'card') || (el.type === 'image' && !isIcon(el))
    case 'lines':
      return (el.type === 'shape' || el.type === 'line') && LINED.has(el.deco ?? '')
    case 'icons':
      return isIcon(el)
    case 'photos':
      return el.type === 'image' && !isIcon(el)
    case 'charts':
      return el.type === 'chart'
    case 'fonts':
      return el.type === 'text' || el.type === 'table'
    case 'motion':
      return !!el.animations?.length
    default:
      return false
  }
}

const gradientStops = (fill: unknown): { color: string }[] | undefined =>
  fill && typeof fill === 'object' && 'stops' in fill
    ? (fill as { stops: { color: string }[] }).stops
    : undefined

/** the corner radius of the masks that round a rectangle's corners, a share of the shorter side */
const MASK_CORNERS: Record<string, number> = {
  'rounded-rect': 0.12,
  squircle: 0.22,
  pill: 0.5,
  arch: 0.5,
}

/**
 * A corner's radius as a fraction of the shorter side; a known mask wins over `radius`, and a
 * circle, blob or other outline mask is a shape, not a corner.
 */
function radiusOf(el: CanvasElement): number {
  if (el.type === 'image') {
    if (el.mask) return MASK_CORNERS[el.mask] ?? 0
    return typeof el.radius === 'number' ? el.radius / (Math.min(el.width, el.height) || 1) : 0
  }
  if (el.type === 'shape' && el.shapeId === 'rounded-rect')
    return (adjustmentsOf('rounded-rect', el.adjust)?.adj ?? 0) / 100000
  return 0
}

/** the colours an element draws its text, fill and stroke in */
function coloursOf(el: CanvasElement): unknown[] {
  if (el.deco === 'drawing') return []
  if (el.type === 'text')
    return [el.color, ...(el.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.color))]
  if (el.type === 'shape')
    return [
      typeof el.fill === 'string' ? el.fill : undefined,
      ...(gradientStops(el.fill) ?? []).map((s) => s.color),
      el.strokeWidth > 0 ? el.stroke : undefined,
    ]
  return el.type === 'line' ? [el.stroke] : []
}

/** One finding per page and broken rule, naming every element that breaks it. */
export function checkStyle(c: Ctx, rules: StyleRules): void {
  const { never, own, style } = rules
  const found = new Map<string, { ids: string[]; boxes: Box[] }>()
  const hit = (key: string, it: Item) => {
    const rule = found.get(key) ?? { ids: [], boxes: [] }
    if (!rule.ids.includes(it.el.id)) {
      rule.ids.push(it.el.id)
      rule.boxes.push(it.box)
    }
    found.set(key, rule)
  }
  // the record: the design items, and texture, ornaments or layout where a whole style left them
  const recorded: Record<string, string | undefined> = c.doc.design?.items ?? {}
  const banned = Object.keys(recorded).filter((item) =>
    never[item as NeverItem]?.includes(recorded[item]!),
  )
  const flags = new Set(never.flags ?? [])
  const hues = new Set(never.hues ?? [])
  for (const it of c.items) {
    const el = it.el
    if (it.chrome || el.hidden || el.type === 'group') continue
    for (const item of banned) if (item !== 'layout' && writes(item, el)) hit(`item:${item}`, it)
    if (flags.has('gradient') && el.type === 'shape' && gradientStops(el.fill)) hit('gradient', it)
    const shadow = 'shadow' in el ? el.shadow : undefined
    if (shadow && (shadow.x || shadow.y || shadow.blur)) {
      if (flags.has('shadow')) hit('shadow', it)
      else if (flags.has('soft-shadow') && shadow.blur > 0) hit('soft-shadow', it)
    }
    const glow = 'glow' in el ? el.glow : undefined
    if (flags.has('glow') && glow && glow.size > 0) hit('glow', it)
    if (never.maxRadius !== undefined && radiusOf(el) > never.maxRadius + 0.005) hit('radius', it)
    if (hues.size) {
      const bad = coloursOf(el)
        .map(hueFamily)
        .find((h) => h && hues.has(h))
      if (bad) hit(`hue:${bad}`, it)
    }
  }
  /**
   * the style's own option of an item: the call that applies it, or for texture, ornaments
   * and layout (no design items) what to do with what they wrote
   */
  const restyle = (item: string) => {
    const id = own[item as NeverItem]
    if (!id) return undefined
    if (!(DESIGN_ITEMS as readonly string[]).includes(item))
      return item === 'layout'
        ? `arrange the page in the style's own layout, ${id}`
        : `remove these elements (the style's own ${item} is ${id})`
    return `restyle_design {"items":{"${item}":"${id}"}}`
  }
  const orShapes = restyle('shapes') ? ` (or ${restyle('shapes')})` : ''
  const describe = (kind: string, value = ''): { message: string; fix: string } => {
    switch (kind) {
      case 'item':
        return {
          message: `the ${value} option ${recorded[value]} is one the ${style} style never uses`,
          fix: restyle(value) ?? `choose another ${value} option`,
        }
      case 'gradient':
        return {
          message: `a gradient fill: the ${style} style uses flat colour`,
          fix: 'fill it with one solid colour of the palette',
        }
      case 'shadow':
        return {
          message: `a shadow: the ${style} style uses none`,
          fix: `remove the shadow${orShapes}`,
        }
      case 'soft-shadow':
        return {
          message: `a soft shadow: the ${style} style uses hard offset shadows or none`,
          fix: `set the shadow's blur to 0 or remove it${orShapes}`,
        }
      case 'glow':
        return { message: `a glow: the ${style} style uses none`, fix: 'remove the glow' }
      case 'radius':
        return {
          message: `corners rounder than the ${style} style allows (at most ${Math.round(never.maxRadius! * 100)} % of the shorter side)`,
          fix: `make the corners square or at most that share of the shorter side${orShapes}`,
        }
      default:
        return {
          message: `${value} colour: the ${style} style never uses it`,
          fix: `recolour it with a colour of the style's palette${restyle('colour') ? ` (${restyle('colour')} repaints the design in it)` : ''}`,
        }
    }
  }
  for (const [key, rule] of found) {
    const [kind, value] = key.split(':') as [string, string | undefined]
    const { message, fix } = describe(kind, value)
    push(c, {
      check: 'style',
      severity: 'warn',
      ids: rule.ids.slice(0, 12),
      box: union(rule.boxes),
      message: `${message}: ${rule.ids.length} element(s)`,
      fix,
    })
  }
  if (flags.has('gradient') && gradientStops(c.page.background))
    push(c, {
      check: 'style',
      severity: 'warn',
      ids: [],
      box: [0, 0, c.W, c.H],
      message: `a gradient page background: the ${style} style uses flat colour`,
      fix: 'set the page background to one solid colour of the palette',
    })
  // a layout writes no element: the page as a whole
  if (banned.includes('layout')) {
    const { message, fix } = describe('item', 'layout')
    push(c, { check: 'style', severity: 'warn', ids: [], box: [0, 0, c.W, c.H], message, fix })
  }
}
