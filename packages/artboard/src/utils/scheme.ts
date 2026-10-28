// SPDX-License-Identifier: Apache-2.0
/**
 * Light and dark colours (docs/spec/editors.md, Light and dark colours): a document's role
 * colours swapped to the other scheme, and a role's colour changed. Pure; pictures, clips,
 * QR codes and colours inside a picture never change, a colour not tied to a role stays, and
 * so does everything that lies on what stays (a picture, a band in a colour of its own, an
 * accent as light or as dark in both schemes).
 */
import type {
  ArtboardDocument,
  BackgroundImage,
  CanvasElement,
  ColorScheme,
  Fill,
  Page,
  SchemeName,
  SchemeRole,
} from '../types'
import { colorKey, contrastRatio, formatColor, parseColor } from './color'
import { refreshGenerated } from './generated'
import { retintTile } from '../textures/tile'

export const shownSet = (scheme: ColorScheme): SchemeName => scheme.shown ?? 'light'
const otherSet = (set: SchemeName): SchemeName => (set === 'light' ? 'dark' : 'light')

/** Which roles a colour can stand for, by where it is: a text's ink, a panel's or another fill. */
export type PaintKind = 'text' | 'fill' | 'panel'
/**
 * The roles a text colour, a fill and a panel's fill (a card or a ground) can stand for, in
 * the order that decides a colour two roles share. A fill in the text colour (a dark band in
 * a light design), or a panel in an accent colour, is not a role: it stays.
 */
const ROLE_ORDER: Record<PaintKind, readonly SchemeRole[]> = {
  text: ['text', 'muted', 'primary', 'accent', 'accent2', 'ground'],
  fill: ['ground', 'surface', 'primary', 'accent', 'accent2', 'line'],
  panel: ['ground', 'surface'],
}
const KINDS: PaintKind[] = ['text', 'fill', 'panel']
/** a card or a ground: its fill can only be a panel's role */
export const isPanel = (el: CanvasElement) => el.deco === 'card' || el.deco === 'ground'
/** a text's own colour keys: their colours are inks */
const TEXT_KEYS = new Set(['color', 'bulletColor', 'paragraphs'])

/** a colour value (`#…`, `rgb()`, `rgba()`): names and keywords are never role colours */
const colourLike = (s: string) => /^\s*(#|rgba?\()/i.test(s)

/** Role colours (`#rrggbb`) → role, for inks, fills and panels. */
export type RoleMaps = Record<PaintKind, Map<string, SchemeRole>>

const byKind = <T>(of: (kind: PaintKind) => T) =>
  Object.fromEntries(KINDS.map((k) => [k, of(k)])) as Record<PaintKind, T>

/** each role colour of `set` → its role, for inks, fills and panels */
export function roleOfColour(scheme: ColorScheme, set: SchemeName = shownSet(scheme)): RoleMaps {
  return byKind((kind) => {
    const out = new Map<string, SchemeRole>()
    for (const role of ROLE_ORDER[kind]) {
      const key = colorKey(scheme[set][role])
      if (key && !out.has(key)) out.set(key, role)
    }
    return out
  })
}

/** Role colours of one set (`#rrggbb`) → the same roles' colours of the other. */
type SchemeMaps = Record<PaintKind, Map<string, string>>

/** each role colour of `from` → the same role's colour in `to`, for inks and for fills */
export function schemeMap(scheme: ColorScheme, from: SchemeName, to: SchemeName): SchemeMaps {
  const roles = roleOfColour(scheme, from)
  return byKind((kind) => {
    const out = new Map<string, string>()
    for (const [key, role] of roles[kind]) {
      const target = colorKey(scheme[to][role])
      if (target && target !== key) out.set(key, target)
    }
    return out
  })
}

const isEmpty = (maps: SchemeMaps) => KINDS.every((k) => !maps[k].size)

/** `value` with `map`'s colour, keeping its alpha; anything else unchanged */
function swapColour(value: string, map: Map<string, string>): string {
  if (!colourLike(value)) return value
  const c = parseColor(value)
  const to = c && map.get(formatColor({ ...c, a: 1 }))
  if (!c || !to) return value
  const t = parseColor(to)!
  return formatColor({ ...t, a: c.a })
}

/** keys whose strings are never colours (text, addresses, names) or are a picture's */
const SKIP = new Set([
  'id',
  'text',
  'src',
  'poster',
  'name',
  'picture',
  'pictureOrigin',
  'link',
  'notes',
  'fontFamily',
  'placeholder',
  'alt',
  'filters',
  'recolor',
  'backgroundImage',
  'fillImage',
])

function walk<T>(value: T, maps: SchemeMaps, kind: PaintKind): T {
  if (typeof value === 'string') return swapColour(value, maps[kind]) as T
  if (Array.isArray(value)) {
    let changed = false
    const out = value.map((v) => {
      const w = walk(v, maps, kind)
      if (w !== v) changed = true
      return w
    })
    return (changed ? out : value) as T
  }
  if (value && typeof value === 'object') {
    let out: Record<string, unknown> | null = null
    for (const [k, v] of Object.entries(value)) {
      if (SKIP.has(k)) continue
      const w = walk(v, maps, TEXT_KEYS.has(k) ? 'text' : kind)
      if (w !== v) (out ??= { ...(value as Record<string, unknown>) })[k] = w
    }
    return (out ?? value) as T
  }
  return value
}

/** an element where it is drawn on the page (groups' children offset by the group) */
export interface Placed {
  el: CanvasElement
  x: number
  y: number
}

/** every element in paint order, groups before their children */
export function placedElements(els: CanvasElement[], dx = 0, dy = 0, out: Placed[] = []) {
  for (const el of els) {
    out.push({ el, x: dx + el.x, y: dy + el.y })
    if (el.type === 'group') placedElements(el.children, dx + el.x, dy + el.y, out)
  }
  return out
}

/** a fill's first colour (a gradient's first stop) */
export const firstColour = (fill: Fill | undefined): string =>
  fill === undefined ? '' : typeof fill === 'string' ? fill : (fill.stops[0]?.color ?? '')

/** the fill's least alpha */
const fillAlpha = (fill: Fill): number =>
  typeof fill === 'string'
    ? (parseColor(fill)?.a ?? 0)
    : Math.min(1, ...fill.stops.map((s) => parseColor(s.color)?.a ?? 1))

/**
 * What the element at `index` lies on: the topmost picture, clip or shape at least half
 * opaque painted before it that holds its centre (rotation ignored); null: the page.
 */
export function backdropOf(all: Placed[], index: number): CanvasElement | null {
  const { el, x, y } = all[index]!
  const cx = x + el.width / 2
  const cy = y + el.height / 2
  for (let k = index - 1; k >= 0; k--) {
    const b = all[k]!
    if (b.el.type === 'group' || b.el.hidden || b.el.opacity === 0) continue
    if (cx < b.x || cx > b.x + b.el.width || cy < b.y || cy > b.y + b.el.height) continue
    if (b.el.type === 'media' || (b.el.type === 'image' && !b.el.generated)) return b.el
    if (b.el.type !== 'shape') continue
    const image = b.el.fillImage ? 1 - (b.el.fillImage.transparency ?? 0) : 0
    if (Math.max(fillAlpha(b.el.fill), image) * (b.el.opacity ?? 1) >= 0.5) return b.el
  }
  return null
}

/** a picture fill (no texture) at least half opaque: a picture, on a page or a shape */
const isPictureFill = (image: BackgroundImage | undefined) =>
  !!image && !image.texture && (image.transparency ?? 0) <= 0.5

/** a picture, a clip or a shape filled with a picture: what never changes colour */
export const isPicture = (el: CanvasElement) =>
  el.type === 'media' ||
  (el.type === 'image' && !el.generated) ||
  (el.type === 'shape' && isPictureFill(el.fillImage))

/** dark: white reads better on it than black (relative luminance below 0.179) */
const isDark = (c: string) => contrastRatio(c, '#ffffff') > contrastRatio(c, '#000000')

/**
 * The ids of the elements of `page` (written in `from`) that keep their colours: those on a
 * picture, on a fill that is not a role colour, on a role whose colour is light (or dark) in
 * both sets, on an element that keeps its colours, or on such a page background.
 */
export function keptElements(
  page: Page,
  scheme: ColorScheme,
  from: SchemeName = shownSet(scheme),
): Set<string> {
  const roles = roleOfColour(scheme, from)
  const to = otherSet(from)
  /** a backdrop whose colour stays, or stays as light or as dark */
  const stays = (fill: Fill | undefined, kind: PaintKind) => {
    const key = colorKey(firstColour(fill))
    const role = key ? roles[kind].get(key) : undefined
    return !role || isDark(scheme[from][role]) === isDark(scheme[to][role])
  }
  const all = placedElements(page.elements)
  const kept = new Set<string>()
  const bare = isPictureFill(page.backgroundImage) || stays(page.background, 'panel')
  all.forEach(({ el }, i) => {
    if (el.type === 'group') return
    const b = backdropOf(all, i)
    if (
      b
        ? isPicture(b) ||
          kept.has(b.id) ||
          (b.type === 'shape' && stays(b.fill, isPanel(b) ? 'panel' : 'fill'))
        : bare
    )
      kept.add(el.id)
  })
  return kept
}

/**
 * `c` moved as `from` became `to`, channel by channel: darker than `from`, the same share of
 * the way to black; lighter, to white. Alpha kept.
 */
function moveWith(c: string, from: string, to: string): string {
  const p = parseColor(c)
  const u = parseColor(from)
  const v = parseColor(to)
  if (!p || !u || !v) return c
  const at = (k: 'r' | 'g' | 'b') =>
    p[k] <= u[k]
      ? u[k]
        ? (v[k] * p[k]) / u[k]
        : v[k]
      : 255 - ((255 - v[k]) * (255 - p[k])) / (255 - u[k])
  return formatColor({ r: at('r'), g: at('g'), b: at('b'), a: p.a })
}

/**
 * A texture after the colour under it (`under`, a page's background or a shape's fill)
 * became `next` (Light and dark colours, Textures): its base takes the other set's colour of
 * its role (`map`), else moves with the colour under it; its marks' colours move with the
 * base (`moveWith`); the tile is retinted. Undefined (dropped) when the tile is not the
 * generator's; the image itself when nothing changes or it is a picture.
 */
function swapTexture(
  image: BackgroundImage,
  under: string,
  next: string,
  map: Map<string, string> = new Map(),
): BackgroundImage | undefined {
  const spec = image.texture
  if (!spec) return image
  // what the marks lie on: the texture's own base, else (a translucent tile) the fill
  const [from, to] =
    spec.base === 'transparent'
      ? [under, next]
      : [
          spec.base,
          swapColour(spec.base, map) !== spec.base
            ? swapColour(spec.base, map)
            : moveWith(spec.base, under, next),
        ]
  if (colorKey(from) === colorKey(to)) return image
  const texture = {
    ...spec,
    ...(spec.base === 'transparent' ? {} : { base: to }),
    ...(spec.colors
      ? { colors: spec.colors.map((c) => moveWith(c, from, to)) as [string, string] }
      : {}),
  }
  const src = retintTile(image.src, texture)
  return src ? { ...image, src, texture } : undefined
}

/** `owner`'s texture (`key`) after the colour under it became `next`; `map` its roles */
const retextured = <T extends object>(
  owner: T,
  key: 'fillImage' | 'backgroundImage',
  under: Fill | undefined,
  next: Fill | undefined,
  map: Map<string, string>,
): T => {
  const image = (owner as Record<string, BackgroundImage | undefined>)[key]
  if (!image) return owner
  const out = swapTexture(image, firstColour(under), firstColour(next), map)
  if (out === image) return owner
  const copy = { ...owner } as Record<string, unknown>
  if (out) copy[key] = out
  else delete copy[key]
  return copy as T
}

function swapElement(el: CanvasElement, maps: SchemeMaps, kept: Set<string>): CanvasElement {
  if (el.type === 'media') return el
  if (el.type !== 'group' && kept.has(el.id)) return el
  if (el.type === 'image' && el.generated?.kind === 'qr') {
    // a QR code keeps its colours (a scanner may not read it inverted)
    const { generated, ...rest } = el
    const out = walk(rest, maps, 'fill')
    return out === rest ? el : ({ ...out, generated } as CanvasElement)
  }
  if (el.type === 'group') {
    const children = el.children.map((c) => swapElement(c, maps, kept))
    const { children: _c, ...rest } = el
    const out = walk(rest, maps, 'fill')
    return out === rest && children.every((c, i) => c === el.children[i])
      ? el
      : ({ ...out, children } as CanvasElement)
  }
  const kind = isPanel(el) ? 'panel' : 'fill'
  let out = walk(el, maps, kind)
  if (out.type === 'shape' && el.type === 'shape')
    out = retextured(out, 'fillImage', el.fill, out.fill, maps[kind])
  if (out !== el && out.type === 'image' && out.generated) {
    // the icon's picture is drawn from its recipe
    const icon = { ...out }
    refreshGenerated(icon)
    return icon
  }
  return out
}

/**
 * The page with `maps`' colours: its background and every element but those that keep
 * their colours (`kept`, from `keptElements`).
 */
export function swapPage<P extends Page>(page: P, maps: SchemeMaps, kept: Set<string>): P {
  if (isEmpty(maps)) return page
  const elements = page.elements.map((el) => swapElement(el, maps, kept))
  const background = walk(page.background, maps, 'panel')
  const textured = retextured(page, 'backgroundImage', page.background, background, maps.panel)
  const same =
    background === page.background &&
    textured === page &&
    elements.every((el, i) => el === page.elements[i])
  return same ? page : { ...textured, background, elements }
}

/** the page as it shows in `to` (the editor's preview); itself when `to` is shown */
export function pageInScheme<P extends Page>(page: P, scheme: ColorScheme, to: SchemeName): P {
  const from = shownSet(scheme)
  if (from === to) return page
  return swapPage(page, schemeMap(scheme, from, to), keptElements(page, scheme, from))
}

/** `scheme` recording `set` as the shown one */
const recorded = (scheme: ColorScheme, set: SchemeName): ColorScheme => {
  const { shown: _shown, ...rest } = scheme
  return set === 'dark' ? { ...rest, shown: 'dark' } : rest
}

/**
 * The document written in `to`: each role colour of the shown set becomes the same role of
 * `to` (pages, masters, the deck theme), and the scheme (`scheme`, else the document's) is
 * recorded with `to` shown.
 */
export function useScheme(
  doc: ArtboardDocument,
  to: SchemeName,
  scheme: ColorScheme | undefined = doc.colorScheme,
): ArtboardDocument {
  if (!scheme) return doc
  const from = shownSet(scheme)
  if (from === to) return { ...doc, colorScheme: scheme }
  const maps = schemeMap(scheme, from, to)
  const swap = <P extends Page>(p: P) => swapPage(p, maps, keptElements(p, scheme, from))
  return {
    ...doc,
    pages: doc.pages.map(swap),
    ...(doc.masters ? { masters: doc.masters.map((m) => ({ ...m, page: swap(m.page) })) } : {}),
    ...(doc.theme ? { theme: walk(doc.theme, maps, 'fill') } : {}),
    colorScheme: recorded(scheme, to),
  }
}

/**
 * `set`'s `role` takes `colour`: in the shown set the document's colours of that role change
 * with it (what keeps its colours aside); in the other set only the record does.
 */
export function setSchemeColour(
  doc: ArtboardDocument,
  set: SchemeName,
  role: SchemeRole,
  colour: string,
  scheme: ColorScheme | undefined = doc.colorScheme,
): ArtboardDocument {
  const key = colorKey(colour)
  if (!scheme || !key) return doc
  const next: ColorScheme = { ...scheme, [set]: { ...scheme[set], [role]: key } }
  const old = colorKey(scheme[set][role])
  if (set !== shownSet(scheme) || !old || old === key) return { ...doc, colorScheme: next }
  // the role's own colour, as an ink and as a fill where it stands for this role
  const roles = roleOfColour(scheme, set)
  const maps: SchemeMaps = byKind((kind) =>
    roles[kind].get(old) === role ? new Map([[old, key]]) : new Map<string, string>(),
  )
  const swap = <P extends Page>(p: P) => swapPage(p, maps, keptElements(p, scheme, set))
  return {
    ...doc,
    pages: doc.pages.map(swap),
    ...(doc.masters ? { masters: doc.masters.map((m) => ({ ...m, page: swap(m.page) })) } : {}),
    colorScheme: next,
  }
}
