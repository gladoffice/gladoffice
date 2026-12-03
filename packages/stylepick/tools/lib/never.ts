// SPDX-License-Identifier: Apache-2.0
/**
 * Never lists (docs/spec/stylepick.md 4.5): what a style must never use, read from
 * `data/never.json`; whether an option breaks a list; the validator's checks.
 */
import {
  NEVER_FLAGS,
  NEVER_HUES,
  NEVER_ITEMS,
  MASK_CORNERS,
  hueFamily,
} from '@gladoffice/artboard/agent/style-never'
import type { ColourValues } from '../../src/items/colour'
import type { Item, ItemOption } from '../../src/items/types'
import { readJson } from './data'
import { loadItem } from './items'
import { readNever, type StyleNever } from './never-list'
import type { Issue } from './validate-design'

export { readNever, type StyleNever }

interface Shadowed {
  radius?: number
  radii?: Record<string, number | undefined>
  mask?: string
  shadow?: { blur: number }
  glow?: unknown
}

/**
 * The roundest corner an option draws on cards (`radii.card ?? radius`) and pictures
 * (`radii.image ?? radius` without a mask or under a rounded-rect one, a corner mask's own
 * corner, `MASK_CORNERS`, under pill, arch or squircle) (4.5). A circle is not a rounded
 * corner: a circle-mask picture's 0.5 is the circle itself. Controls (buttons,
 * badges, inputs) keep their own `radii` and are not counted (owner, 2026-12-02: Bauhaus has
 * pill controls); the `style` check leaves their plates out the same way.
 */
function cornerRadius(v: Shadowed): number {
  const r = v.radii ?? {}
  const all = [r.card ?? v.radius]
  if (!v.mask || v.mask === 'none' || v.mask === 'rounded-rect') all.push(r.image ?? v.radius)
  // a corner mask draws its own corner on a picture, as the `style` check reads it
  else all.push(MASK_CORNERS[v.mask])
  return Math.max(0, ...all.filter((x): x is number => x !== undefined))
}

/** Why an option breaks a style's never list, or undefined when it does not. */
export function breaks(
  item: Item,
  option: Pick<ItemOption<unknown>, 'id' | 'values'>,
  never: StyleNever | undefined,
): string | undefined {
  if (!never) return undefined
  if (never[item]?.includes(option.id)) return 'listed'
  const flags = new Set(never.flags ?? [])
  const v = (option.values ?? {}) as Shadowed
  if (item === 'shapes') {
    if (v.shadow && flags.has('shadow')) return 'shadow'
    if (v.shadow && v.shadow.blur > 0 && flags.has('soft-shadow')) return 'soft-shadow'
    if (never.maxRadius !== undefined && cornerRadius(v) > never.maxRadius) return 'radius'
  }
  if ((item === 'shapes' || item === 'lines') && v.glow && flags.has('glow')) return 'glow'
  if (item === 'colour' && never.hues?.length) {
    const c = option.values as ColourValues
    for (const set of [c.light, c.dark])
      for (const role of ['primary', 'accent', 'accent2'] as const) {
        const hue = hueFamily(set?.[role])
        if (hue && never.hues.includes(hue)) return `${role} ${set[role]} is ${hue}`
      }
  }
  return undefined
}

/** Every listed style and option id exists; flags and hues are known. An empty list is fine. */
export function checkNever(root: string, styleIds: string[]): Issue[] {
  const issues: Issue[] = []
  const err = (message: string) =>
    issues.push({ level: 'error', where: 'data/never.json', message })
  const styles = new Set(styleIds)
  const own = new Set(
    readJson<{ id: string }[]>('data/items/style-colours.json', root).map((o) => o.id),
  )
  const ids = new Map<string, Set<string>>()
  for (const item of NEVER_ITEMS)
    ids.set(item, new Set((loadItem(item, root) ?? []).map((o) => o.id)))
  for (const [style, never] of Object.entries(readNever(root))) {
    if (!styles.has(style)) err(`unknown style ${style}`)
    for (const [key, value] of Object.entries(never)) {
      if (key === 'maxRadius') {
        if (typeof value !== 'number' || value < 0 || value > 0.5)
          err(`${style}: maxRadius must be 0 to 0.5`)
      } else if (key === 'flags') {
        for (const f of value as string[])
          if (!(NEVER_FLAGS as readonly string[]).includes(f)) err(`${style}: unknown flag ${f}`)
      } else if (key === 'hues') {
        for (const h of value as string[])
          if (!(NEVER_HUES as readonly string[]).includes(h)) err(`${style}: unknown hue ${h}`)
      } else if (!ids.has(key)) err(`${style}: unknown item ${key}`)
      else
        for (const id of value as string[])
          if (!ids.get(key)!.has(id) && !(key === 'colour' && own.has(id)))
            err(`${style} ${key}: unknown option ${id}`)
    }
  }
  return issues
}
