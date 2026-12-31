// SPDX-License-Identifier: Apache-2.0
/**
 * Light and dark schemes (docs/spec/stylepick.md 5.10): a document's colour roles read from
 * its own colours, the other set derived from them, a colour option's two sets, and the text
 * contrast check of both schemes.
 */
import {
  backdropOf,
  firstColour,
  isPicture,
  placedElements,
  shownSet,
  tileColour,
  useScheme,
  wcagScale,
  type ArtboardDocument,
  type BackgroundImage,
  type CanvasElement,
  type ColorScheme,
  type Fill,
  type Page,
  type Placed,
  type SchemeSet,
  type TextElement,
} from '@gladoffice/artboard/model'
import { contrast, ensureContrast, hexToOklch, luminance, oklchToHex } from '../core/color'
import { mix, type ColourValues } from '../items/colour'
import { COLOUR_ROLES, type ColourRole } from '../items/types'
import { roleRuleOf } from './roles'
import { coversPage, pageGround, parseColour, pickSet, rolesOf, type SetName } from './scheme'

type Roles = Record<ColourRole, string>

const lower = (roles: Roles): SchemeSet =>
  Object.fromEntries(COLOUR_ROLES.map((r) => [r, roles[r].toLowerCase()])) as SchemeSet
const setOf = (hex: string): SetName => (luminance(hex) < 0.179 ? 'dark' : 'light')
const chromaOf = (hex: string) => hexToOklch(hex)[1]
const hexOf = (c: string | undefined) => (c ? (parseColour(c)?.hex ?? null) : null)

/** a weighted tally of colours; `top` the heaviest (ties: the smaller hex) */
class Tally {
  #n = new Map<string, number>()
  add(colour: string | null | undefined, weight: number) {
    if (colour && weight > 0) this.#n.set(colour, (this.#n.get(colour) ?? 0) + weight)
  }
  sorted(): string[] {
    return [...this.#n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([c]) => c)
  }
  top(): string | undefined {
    return this.sorted()[0]
  }
}

const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])

/** a panel's colour: its fill, a group card's first shape's */
function fillOf(el: CanvasElement): Fill | undefined {
  const shape = el.type === 'group' ? flat(el.children).find((c) => c.type === 'shape') : el
  return shape?.type === 'shape' ? shape.fill : undefined
}

/**
 * The shown set of the document and its roles, read from its own colours (5.10): each role
 * the colours of the elements that write it, weighted by how much of the document uses them.
 */
export function rolesOfDocument(doc: ArtboardDocument): { set: SetName; roles: Roles } {
  const grounds = new Tally()
  for (const page of doc.pages)
    grounds.add(hexOf(pageGround(page, doc)), doc.width * (page.height ?? doc.height))
  const ground = grounds.top() ?? '#ffffff'
  const set = setOf(ground)
  const surface = new Tally()
  const text = new Tally()
  const muted = new Tally()
  const primary = new Tally()
  const accents = new Tally()
  const line = new Tally()
  const inks = new Tally()
  for (const page of doc.pages) {
    const all = placedElements(page.elements)
    /** the set of what an element lies on */
    const under = (i: number): SetName | null => {
      const b = backdropOf(all, i)
      if (!b) return setOf(hexOf(pageGround(page, doc)) ?? ground)
      if (isPicture(b) || b.deco === 'accent') return null
      const hex = hexOf(firstColour(fillOf(b)))
      return hex ? setOf(hex) : null
    }
    all.forEach(({ el }, i) => {
      if (el.hidden) return
      const area = el.width * el.height
      if (el.deco === 'card' || (el.deco === 'ground' && !coversPage(el, page, doc))) {
        const hex = hexOf(firstColour(fillOf(el)))
        if (hex && setOf(hex) === set) surface.add(hex, area)
      }
      if (el.deco === 'accent') {
        const hex = hexOf(firstColour(fillOf(el)))
        if (hex && hex !== ground) primary.add(hex, Math.sqrt(area) * 4)
        if (hex && hex !== ground) accents.add(hex, Math.sqrt(area) * 4)
      }
      if (el.deco === 'divider') {
        const c = el.type === 'line' ? el.stroke : el.type === 'shape' ? firstColour(el.fill) : ''
        line.add(hexOf(c), Math.max(el.width, el.height))
      }
      if (el.type !== 'text') return
      const slot = roleRuleOf(el)?.colour
      if (under(i) !== set) return
      const hex = hexOf(el.color)
      const weight = el.text.trim().length
      // any ink on the ground or a panel: a text without a role, too
      if (!slot || slot === 'text' || slot === 'muted') inks.add(hex, weight)
      if (slot === 'text') text.add(hex, weight)
      else if (slot === 'muted') muted.add(hex, weight)
      else if (slot === 'primary') {
        primary.add(hex, weight)
        accents.add(hex, weight)
      }
    })
  }
  const readable = (c: string) => setOf(c) !== set
  const ink =
    text.sorted().find(readable) ??
    inks.sorted().find(readable) ??
    (set === 'light' ? '#111111' : '#f5f5f5')
  const chromatic = (t: Tally) => t.sorted().filter((c) => chromaOf(c) >= 0.04)
  const main = chromatic(primary)[0] ?? primary.top() ?? ink
  const others = chromatic(accents).filter((c) => c !== main)
  const accent = others[0] ?? main
  return {
    set,
    roles: {
      ground,
      surface: surface.sorted().find((c) => c !== ground) ?? mix(ground, ink, 0.06),
      text: ink,
      // the muted texts' colour, else the second ink the document uses
      muted:
        muted.sorted().find((c) => readable(c) && c !== ink) ??
        inks.sorted().find((c) => readable(c) && c !== ink) ??
        mix(ink, ground, 0.45),
      primary: main,
      accent,
      accent2: others[1] ?? accent,
      line: line.top() ?? mix(ground, ink, 0.18),
    },
  }
}

/**
 * The other set of `roles` (5.10), keeping each role's hue: a deep (dark) or pale (light)
 * ground of the ground's hue, or of the primary's when the ground is grey; inks and accents
 * moved until they read on it.
 */
export function otherSet(roles: Roles, to: SetName): Roles {
  const [, gc, gh] = hexToOklch(roles.ground)
  const [, pc, ph] = hexToOklch(roles.primary)
  const grey = gc <= 0.03
  const hue = grey ? ph : gh
  const c = grey ? Math.min(0.02, pc * 0.2) : Math.min(0.035, gc * 0.8)
  const dark = to === 'dark'
  const ground = oklchToHex(dark ? [0.2, c, hue] : [0.985, Math.min(0.012, c), hue])
  const surface = oklchToHex(dark ? [0.26, c, hue] : [0.95, Math.min(0.018, c), hue])
  const readable = (fg: string, min: number) =>
    ensureContrast(ensureContrast(fg, surface, min), ground, min)
  const [, tc, th] = hexToOklch(roles.text)
  const text = readable(
    oklchToHex(dark ? [0.94, Math.min(0.015, tc), th] : [0.22, Math.min(0.03, tc), th]),
    4.5,
  )
  const [, mc, mh] = hexToOklch(roles.muted)
  const muted = readable(
    oklchToHex(dark ? [0.78, Math.min(0.03, mc), mh] : [0.45, Math.min(0.03, mc), mh]),
    4.5,
  )
  return {
    ground,
    surface,
    text,
    muted,
    // accents are inks too (eyebrows, links, prices): body-text contrast
    primary: readable(roles.primary, 4.5),
    accent: readable(roles.accent, 4.5),
    accent2: readable(roles.accent2, 4.5),
    line: mix(ground, text, 0.18),
  }
}

/**
 * The document's scheme (5.10): a colour option's two sets with the set most pages use
 * shown, else the roles read from its own colours and the other set derived.
 */
export function schemeOf(doc: ArtboardDocument, colour?: ColourValues): ColorScheme {
  if (colour)
    return optionScheme(
      colour,
      doc.pages.map((p) => pickSet(pageGround(p, doc), colour)),
    )
  const { set, roles } = rolesOfDocument(doc)
  const other = otherSet(roles, set === 'light' ? 'dark' : 'light')
  return set === 'light'
    ? { light: lower(roles), dark: lower(other) }
    : { light: lower(other), dark: lower(roles), shown: 'dark' }
}

/** A colour option's scheme, shown: the set most of `sets` (the pages') are, ties light. */
export function optionScheme(colour: ColourValues, sets: SetName[]): ColorScheme {
  const dark = sets.filter((s) => s === 'dark').length
  return {
    light: lower(rolesOf(colour, 'light')),
    dark: lower(rolesOf(colour, 'dark')),
    ...(dark > sets.length - dark ? { shown: 'dark' as const } : {}),
  }
}

export interface ContrastFailure {
  /** 0-based */
  page: number
  id: string
  set: SetName
  ratio: number
  need: number
  colour: string
  backdrop: string
  text: string
}

/** `colour` over `under` (both parsed) at `opacity`, as one opaque hex */
function over(colour: string, under: string, opacity = 1): string | null {
  const c = parseColour(colour)
  if (!c) return null
  const a = c.alpha * opacity
  return a >= 1 ? c.hex : mix(under, c.hex, a)
}

/** the text's colours: its own and every run's */
function textColours(el: TextElement): string[] {
  const out = new Set([el.color])
  for (const p of el.paragraphs ?? [])
    for (const r of p.runs) if (r.color && r.text.trim()) out.add(r.color)
  return [...out]
}

/**
 * A large text: 24 px, or 18.66 px from weight 700 (WCAG), its size times `scale` (the
 * document's `wcagScale`: as WCAG reads it, 5.10).
 */
export const isLarge = (el: TextElement, scale = 1) => {
  const size = el.fontSize * (el.fontScale ?? 1) * scale
  return size >= 24 || (size >= 18.66 && el.fontWeight >= 700)
}

/**
 * `colour` with the texture `image` over it (5.10): the tile's mean colour at its opacity
 * (times `opacity`); null for a picture fill that is not a texture and shows (`isPicture`).
 */
function textured(colour: string, image: BackgroundImage | undefined, opacity = 1): string | null {
  if (!image) return colour
  const shows = 1 - (image.transparency ?? 0)
  const tile = image.texture ? tileColour(image.src) : null
  if (!tile) return shows >= 0.5 ? null : colour
  return over(tile, colour, shows * opacity)
}

/**
 * The opaque colour behind the element at `index`: its backdrop's fill and texture blended
 * over what lies under that, the page's (`base`, null: a picture) at the bottom; null when a
 * picture shows through (5.10).
 */
function behind(all: Placed[], index: number, base: string | null): string | null {
  const b = backdropOf(all, index)
  if (!b) return base
  if (isPicture(b) || b.type !== 'shape') return null
  const fill = parseColour(firstColour(b.fill))
  const opacity = b.opacity ?? 1
  const share = fill ? fill.alpha * opacity : 0
  const under =
    share >= 1
      ? null
      : behind(
          all,
          all.findIndex((p) => p.el === b),
          base,
        )
  const painted = share >= 1 ? fill!.hex : under && (fill ? mix(under, fill.hex, share) : under)
  return painted && textured(painted, b.fillImage, opacity)
}

function pageFailures(page: Page, index: number, set: SetName, scale: number) {
  const out: ContrastFailure[] = []
  const all = placedElements(page.elements)
  const base = textured(hexOf(firstColour(page.background)) ?? '#ffffff', page.backgroundImage)
  all.forEach(({ el }, i) => {
    if (el.type !== 'text' || el.hidden || el.opacity === 0 || !el.text.trim()) return
    let backdrop = behind(all, i, base)
    if (!backdrop) return
    if (el.backgroundColor) backdrop = over(el.backgroundColor, backdrop) ?? backdrop
    const need = isLarge(el, scale) ? 3 : 4.5
    for (const c of textColours(el)) {
      const colour = over(c, backdrop)
      if (!colour) continue
      const ratio = contrast(colour, backdrop)
      if (ratio < need)
        out.push({
          page: index,
          id: el.id,
          set,
          ratio: Math.round(ratio * 100) / 100,
          need,
          colour,
          backdrop,
          text: el.text.slice(0, 60),
        })
    }
  })
  return out
}

/** Every text below AA in either scheme, text on pictures skipped (5.10). */
export function schemeContrast(doc: ArtboardDocument, scheme: ColorScheme): ContrastFailure[] {
  const out: ContrastFailure[] = []
  for (const set of ['light', 'dark'] as const) {
    const shown = set === shownSet(scheme) ? doc : useScheme(doc, set, scheme)
    shown.pages.forEach((p, i) => out.push(...pageFailures(p, i, set, wcagScale(doc, p))))
  }
  return out
}
