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
import { cellBoxes, cellText } from '../utils/table'
import { hueFamily, MASK_CORNERS, type NeverItem, type StyleRules } from './style-never'

const isIcon = (el: CanvasElement) => el.type === 'image' && el.generated?.kind === 'icon'
const LINED = new Set(['divider', 'border', 'ornament-line', 'connector'])
/** roles a style never writes (stylepick.md 5.1) */
const UNSTYLED = new Set(['logo', 'video', 'qr'])
/** a picture a style frames: not an icon and not a logo, video or QR code */
const isFramed = (el: CanvasElement) =>
  el.type === 'image' && !isIcon(el) && !UNSTYLED.has(el.role ?? '')
const PLATE_DECOS = new Set(['ground', 'accent', 'card'])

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
      return (el.type === 'shape' && el.deco === 'card') || isFramed(el)
    case 'lines':
      return (el.type === 'shape' || el.type === 'line') && LINED.has(el.deco ?? '')
    case 'icons':
      return isIcon(el)
    case 'photos':
      return isFramed(el)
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

/**
 * A corner's radius as a fraction of the shorter side; a known mask wins over `radius`, a pill
 * shape's ends are half its shorter side, and a circle, blob or other outline mask is a shape,
 * not a corner.
 */
function radiusOf(el: CanvasElement): number {
  if (el.type === 'image') {
    if (el.mask) return MASK_CORNERS[el.mask] ?? 0
    return typeof el.radius === 'number' ? el.radius / (Math.min(el.width, el.height) || 1) : 0
  }
  if (el.type === 'shape' && el.shapeId === 'pill') return 0.5
  if (el.type === 'shape' && el.shapeId === 'rounded-rect')
    return (adjustmentsOf('rounded-rect', el.adjust)?.adj ?? 0) / 100000
  return 0
}

/**
 * Whether a group is a button or a badge as stylepick's `plateKind` reads it (stylepick.md
 * 5.8.5): its one text a `cta` or a `tag`, every other child a shape or an icon, at most four
 * times that text's height and 96 px tall. A card holding a title and a cta is none.
 */
function isControl(group: CanvasElement): boolean {
  if (group.type !== 'group') return false
  const texts = group.children.filter((c) => c.type === 'text')
  const label = texts.length === 1 ? texts[0]! : undefined
  if (!label || (label.role !== 'cta' && label.role !== 'tag')) return false
  if (group.height > Math.min(96, 4 * label.height)) return false
  return group.children.every((c) => c === label || c.type === 'shape' || isIcon(c))
}

/**
 * The plate of a button or badge: a ground, accent or card shape in a control group. Controls
 * keep the corners their shapes option gives them (`radii`), which `maxRadius` does not limit
 * (stylepick.md 4.5).
 */
const isControlPlate = (el: CanvasElement, controlParent: boolean) =>
  controlParent && el.type === 'shape' && PLATE_DECOS.has(el.deco ?? '')

/** a fill's flat colour and gradient stops */
const fillColours = (fill: unknown): unknown[] => [
  typeof fill === 'string' ? fill : undefined,
  ...(gradientStops(fill) ?? []).map((s) => s.color),
]

const textColours = (color: unknown, paragraphs: { runs: { color?: string }[] }[] = []) => [
  color,
  ...paragraphs.flatMap((p) => p.runs.map((r) => r.color)),
]

/** the colours an element draws its text, fill and stroke in (a table's cells included) */
function coloursOf(el: CanvasElement): unknown[] {
  if (el.deco === 'drawing') return []
  if (el.type === 'text') return textColours(el.color, el.paragraphs)
  if (el.type === 'shape')
    return [...fillColours(el.fill), el.strokeWidth > 0 ? el.stroke : undefined]
  if (el.type === 'table')
    // each cell as drawn: its own fill or its table look's, its text in the look's colour
    return [
      el.borderWidth > 0 ? el.borderColor : undefined,
      ...cellBoxes(el).flatMap((box) => {
        const text = cellText(el, box)
        return [
          ...fillColours(box.fill),
          ...textColours(text.color, text.paragraphs),
          ...Object.values(box.cell.borders ?? {}).map((b) =>
            b && b.width > 0 ? b.color : undefined,
          ),
        ]
      }),
    ]
  return el.type === 'line' ? [el.stroke] : []
}

/** a gradient fill: a shape's, or a table cell's as drawn */
const hasGradient = (el: CanvasElement) =>
  el.type === 'shape'
    ? !!gradientStops(el.fill)
    : el.type === 'table' && cellBoxes(el).some((b) => !!gradientStops(b.fill))

/** One finding per page and broken rule, naming every element that breaks it. */
export function checkStyle(c: Ctx, rules: StyleRules): void {
  const { never, own, style } = rules
  const found = new Map<string, { ids: Set<string>; boxes: Box[] }>()
  const hit = (key: string, it: Item) => {
    const rule = found.get(key) ?? { ids: new Set<string>(), boxes: [] }
    if (!rule.ids.has(it.el.id)) {
      rule.ids.add(it.el.id)
      rule.boxes.push(it.box)
    }
    found.set(key, rule)
  }
  // each group read once: whether it is a button or badge (linear in the page)
  const controls = new Set(
    c.items.filter((it) => it.el.type === 'group' && isControl(it.el)).map((it) => it.el.id),
  )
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
    if (flags.has('gradient') && hasGradient(el)) hit('gradient', it)
    const shadow = 'shadow' in el ? el.shadow : undefined
    if (shadow && (shadow.x || shadow.y || shadow.blur)) {
      if (flags.has('shadow')) hit('shadow', it)
      else if (flags.has('soft-shadow') && shadow.blur > 0) hit('soft-shadow', it)
    }
    const glow = 'glow' in el ? el.glow : undefined
    if (flags.has('glow') && glow && glow.size > 0) hit('glow', it)
    if (
      never.maxRadius !== undefined &&
      radiusOf(el) > never.maxRadius + 0.005 &&
      !isControlPlate(el, controls.has(it.parent))
    )
      hit('radius', it)
    // every never hue it draws, each its own finding
    if (hues.size)
      for (const h of new Set(coloursOf(el).map(hueFamily)))
        if (h && hues.has(h)) hit(`hue:${h}`, it)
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
          fix:
            restyle(value) ??
            `choose another ${value} option${rules.ownUnread ? ` (the ${style} style's own could not be loaded; check again when online)` : ''}`,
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
      // the first 12 ids, as the other checks list them; the message counts them all
      ids: [...rule.ids].slice(0, 12),
      box: union(rule.boxes),
      message: `${message}: ${rule.ids.size} element(s)`,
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
