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
  SchemeColourMap,
  SchemeName,
  SchemeRole,
  TextElement,
} from '../types'
import { colorKey, contrastRatio, formatColor, mixColors, parseColor } from './color'
import { SCHEME_ROLES as SCHEME_ROLE_LIST } from '../types'
import { refreshGenerated } from './generated'
import { hexToOklch, oklchToHex } from './ramp'
import { retintTile } from '../textures/tile'
import { tileColour } from '../textures/procedural'
import { navFill, navInk } from '../text/nav-state'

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

/**
 * Role colours of one set (`#rrggbb`) → the same roles' colours of the other; `curve` the
 * colour every other colour becomes (Every other colour), absent: it stays.
 */
type SchemeMaps = Record<PaintKind, Map<string, string>> & {
  curve?: (c: string) => string
  /** the curve all the way, for a gradient's stops that would split it (`oneSided`) */
  full?: (c: string) => string
}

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

/**
 * `value` with `map`'s colour, keeping its alpha; another colour as `curve` makes it (a
 * shadow's only where it darkens: a shadow stays a shadow); anything else unchanged
 */
function swapColour(
  value: string,
  map: Map<string, string>,
  curve?: (c: string) => string,
  shadow = false,
): string {
  if (!colourLike(value)) return value
  const c = parseColor(value)
  if (!c) return value
  const to = map.get(formatColor({ ...c, a: 1 }))
  if (!to) {
    if (!curve) return value
    const next = curve(value)
    if (shadow && lightness(next) > lightness(value)) return value
    return next
  }
  const t = parseColor(to)!
  return formatColor({ ...t, a: c.a })
}

/** OKLab lightness 0–1 */
const lightness = (c: string) => hexToOklch(c)[0]

/** the roles whose colours make the lightness curve, from the ground to the text */
const CURVE_ROLES: readonly SchemeRole[] = ['ground', 'surface', 'line', 'muted', 'text']

/**
 * The lightness curve of a swap from `from` to `to` (Every other colour): a colour keeps its
 * hue, chroma and alpha and takes the curve's OKLab L through the role points (ground to
 * text, those in one order), in proportion to how neutral it is (all of it to chroma 0.04,
 * none from 0.12).
 */
export function otherColour(
  scheme: ColorScheme,
  from: SchemeName,
  to: SchemeName,
  /** every colour all the way, roles' and vivid ones too (a gradient made one-sided) */
  full = false,
): (c: string) => string {
  const pts = CURVE_ROLES.map((r) => [lightness(scheme[from][r]), lightness(scheme[to][r])] as const)
  // the points in the ground-to-text order of both sets: each one further from the ground
  const out: (readonly [number, number])[] = [pts[0]!]
  const sx = Math.sign(pts[4]![0] - pts[0]![0]) || 1
  const sy = Math.sign(pts[4]![1] - pts[0]![1]) || 1
  for (const p of pts.slice(1)) {
    const q = out[out.length - 1]!
    if ((p[0] - q[0]) * sx > 1e-3 && (p[1] - q[1]) * sy > 1e-3) out.push(p)
  }
  out.sort((a, b) => a[0] - b[0])
  const at = (l: number): number => {
    if (out.length === 1) return out[0]![1]
    let i = 0
    while (i < out.length - 2 && l > out[i + 1]![0]) i++
    const [x0, y0] = out[i]!
    const [x1, y1] = out[i + 1]!
    return Math.min(1, Math.max(0, y0 + ((l - x0) * (y1 - y0)) / (x1 - x0)))
  }
  // a role's colour where it stands for no role (a band in the text colour) stays itself
  const roles = new Set(SCHEME_ROLE_LIST.map((r) => colorKey(scheme[from][r])))
  return (value: string) => {
    const c = parseColor(value)
    const key = c && formatColor({ ...c, a: 1 })
    if (!c || !key || (!full && roles.has(key))) return value
    const [l, ch, h] = hexToOklch(key)
    const share = full ? 1 : Math.min(1, Math.max(0, (0.12 - ch) / 0.08))
    const next = share ? oklchToHex([l + (at(l) - l) * share, ch, h]) : key
    return next === key ? value : formatColor({ ...parseColor(next)!, a: c.a })
  }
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
  'label',
  'fieldName',
  'value',
  'options',
  'alt',
  'filters',
  'recolor',
  'backgroundImage',
  'fillImage',
])

/** keys whose colours are a shadow's or a glow's */
const SHADOW_KEYS = new Set(['shadow', 'glow'])

/** the kind of the colours under key `k` of an object of `kind` (a gradient's stops are a fill's) */
const kindAt = (k: string, kind: PaintKind, stops: boolean): PaintKind =>
  !stops && TEXT_KEYS.has(k) ? 'text' : kind

/**
 * a nav state drawn as a chip the glyphs lie on (a pill or a block, motion.md 9.30): its
 * colour is a fill that carries the text, never an ink; the other styles' marks follow the
 * text as inks
 */
const isNavDevice = (k: string, v: unknown) =>
  k === 'navState' &&
  !!v &&
  typeof v === 'object' &&
  CHIPS.has(String((v as { style?: unknown }).style))

/** the nav-state styles drawn as a chip under the glyphs */
const CHIPS = new Set(['pill', 'invert'])

function walk<T>(value: T, maps: SchemeMaps, kind: PaintKind, shadow = false, stops = false): T {
  if (typeof value === 'string') return swapColour(value, maps[kind], maps.curve, shadow) as T
  if (Array.isArray(value)) {
    let changed = false
    const out = value.map((v) => {
      const w = walk(v, maps, kind, shadow, stops)
      if (w !== v) changed = true
      return w
    })
    return (changed ? out : value) as T
  }
  if (value && typeof value === 'object') {
    let out: Record<string, unknown> | null = null
    for (const [k, v] of Object.entries(value)) {
      if (SKIP.has(k)) continue
      // a gradient's stops and a nav device's colour are fills (no key under them is an ink)
      const fills = k === 'stops' || isNavDevice(k, v)
      const at = isNavDevice(k, v) ? 'fill' : kindAt(k, kind, stops)
      const w = walk(v, maps, at, shadow || SHADOW_KEYS.has(k), fills)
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
 * What the element at `index` lies on: the topmost picture or clip painted before it that
 * holds it whole (a cut-out's box is mostly not picture: a text beside the subject is not on
 * it), or shape at least half opaque that holds its centre (rotation ignored); null: the page.
 */
export function backdropOf(all: Placed[], index: number): CanvasElement | null {
  const { el, x, y } = all[index]!
  const cx = x + el.width / 2
  const cy = y + el.height / 2
  for (let k = index - 1; k >= 0; k--) {
    const b = all[k]!
    if (b.el.type === 'group' || b.el.hidden || b.el.opacity === 0) continue
    if (cx < b.x || cx > b.x + b.el.width || cy < b.y || cy > b.y + b.el.height) continue
    if (b.el.type === 'media' || (b.el.type === 'image' && !b.el.generated)) {
      const whole =
        x >= b.x - 1 &&
        y >= b.y - 1 &&
        x + el.width <= b.x + b.el.width + 1 &&
        y + el.height <= b.y + b.el.height + 1
      if (whole) return b.el
      continue
    }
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
  /** a fill that is no role's colour: it stays as it is */
  const own = (fill: Fill | undefined, kind: PaintKind) => {
    const key = colorKey(firstColour(fill))
    return !key || !roles[kind].get(key)
  }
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
    ) {
      kept.add(el.id)
      // a band in a colour of its own, or a gradient that stays, stays with what lies on it
      if (
        b?.type === 'shape' &&
        (own(b.fill, isPanel(b) ? 'panel' : 'fill') || typeof b.fill !== 'string')
      )
        kept.add(b.id)
    }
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

/**
 * A gradient whose stops were all light (or all dark) and would come out split, some
 * flipped and some left as they were (a role the same in both sets): those take the full curve, so the gradient stays on one side and what lies on it can read.
 */
/** `c` dark (or light) enough for the other side's text: 4.5 with white (or black) */
const sideOf = (c: string, dark: boolean): string => {
  const end = dark ? '#ffffff' : '#000000'
  return contrastRatio(c, end) >= 4.5
    ? c
    : (towards(c, dark ? 0 : 1, (x) => contrastRatio(x, end) >= 4.5, false) ?? (dark ? '#000000' : '#ffffff'))
}

function oneSided(
  before: Fill,
  after: Fill,
  full: ((c: string) => string) | undefined,
  /** the role colours the swap sends to another colour: those stay as mapped */
  mapped: Map<string, string>,
): Fill {
  if (!full || typeof before === 'string' || typeof after === 'string') return after
  const was = before.stops.map((s) => isDark(s.color))
  if (was.some((d) => d !== was[0])) return after
  const now = after.stops.map((s) => isDark(s.color))
  if (now.every((d) => d === now[0])) return after
  return {
    ...after,
    stops: after.stops.map((s, i) =>
      // a stop no role sent elsewhere (a role the same in both sets, a colour of its own)
      now[i] === was[i] && !mapped.has(colorKey(before.stops[i]!.color) ?? '')
        ? { ...s, color: sideOf(full(before.stops[i]!.color), !was[0]) }
        : s,
    ),
  }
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
  if (out.type === 'shape' && el.type === 'shape') {
    const fill = oneSided(el.fill, out.fill, maps.full, maps[kind])
    if (fill !== out.fill) out = { ...out, fill }
    out = retextured(out, 'fillImage', el.fill, out.fill, maps[kind])
  }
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
  // the page's own colour is a role's or stays (and so does all that lies on it)
  const background = walk(page.background, { ...maps, curve: undefined }, 'panel')
  const textured = retextured(page, 'backgroundImage', page.background, background, maps.panel)
  const same =
    background === page.background &&
    textured === page &&
    elements.every((el, i) => el === page.elements[i])
  return same ? page : { ...textured, background, elements }
}

/** `colour` over `under` at `opacity`, as one opaque `#rrggbb`; null for no colour */
function over(colour: string, under: string, opacity = 1): string | null {
  const c = parseColor(colour)
  if (!c) return null
  const a = c.a * opacity
  const solid = formatColor({ ...c, a: 1 })
  return a >= 1 ? solid : mixColors(under, solid, a)
}

/**
 * `colour` with the texture `image` over it: the tile's mean colour at its opacity; null for
 * a picture fill that shows (as the design critic, stylepick.md 5.10)
 */
function textured(colour: string, image: BackgroundImage | undefined, opacity = 1): string | null {
  if (!image) return colour
  const shows = 1 - (image.transparency ?? 0)
  const tile = image.texture ? tileColour(image.src) : null
  if (!tile) return shows >= 0.5 ? null : colour
  return over(tile, colour, shows * opacity)
}

/** the page's own colour under everything (null: a picture) */
const pageBase = (page: Page) =>
  textured(colorKey(firstColour(page.background)) ?? '#ffffff', page.backgroundImage)

/**
 * The opaque colour behind the element at `index`: its backdrop's fill and texture over what
 * lies under that, the page's (`base`) at the bottom; null when a picture shows through.
 */
function behind(all: Placed[], index: number, base: string | null): string | null {
  const b = backdropOf(all, index)
  if (!b) return base
  if (isPicture(b) || b.type !== 'shape') return null
  const fill = parseColor(firstColour(b.fill))
  const opacity = b.opacity ?? 1
  const share = fill ? fill.a * opacity : 0
  const under =
    share >= 1
      ? null
      : behind(
          all,
          all.findIndex((p) => p.el === b),
          base,
        )
  const solid = fill ? formatColor({ ...fill, a: 1 }) : null
  const painted = share >= 1 ? solid! : under && (solid ? mixColors(under, solid, share) : under)
  return painted && textured(painted, b.fillImage, opacity)
}

/**
 * The colours behind the element at `index`, one per stop of a gradient backdrop (each over
 * what lies under it), else `behind`'s one; null when a picture shows through.
 */
function behindStops(all: Placed[], index: number, base: string | null): string[] | null {
  const b = backdropOf(all, index)
  if (!b || b.type !== 'shape' || typeof b.fill === 'string' || isPicture(b)) {
    const one = behind(all, index, base)
    return one ? [one] : null
  }
  const under = behind(
    all,
    all.findIndex((p) => p.el === b),
    base,
  )
  if (!under) return null
  const out: string[] = []
  for (const stop of b.fill.stops) {
    const c = over(stop.color, under, b.opacity ?? 1)
    const t = c && textured(c, b.fillImage, b.opacity ?? 1)
    if (!t) return null
    out.push(t)
  }
  return out.length ? out : null
}

/** the colours behind a text's letters (one per gradient stop), its box colour over them */
function behindTextAll(all: Placed[], index: number, base: string | null): string[] | null {
  const bgs = behindStops(all, index, base)
  const el = all[index]!.el
  return bgs && el.type === 'text' && el.backgroundColor
    ? bgs.map((bg) => over(el.backgroundColor!, bg) ?? bg)
    : bgs
}

/** the colour behind a text's letters (a gradient's first stop) */
const behindText = (all: Placed[], index: number, base: string | null) =>
  behindTextAll(all, index, base)?.[0] ?? null

/** a large text: 24 px, or 18.66 px from weight 700 (WCAG) */
const isLarge = (el: TextElement) => {
  const size = el.fontSize * (el.fontScale ?? 1)
  return size >= 24 || (size >= 18.66 && el.fontWeight >= 700)
}

/** a text's inks, in order: its colour and each run's */
const inksOf = (el: TextElement): string[] => [
  el.color,
  ...(el.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.color ?? '')),
]

/** a text worth checking: shown, with letters */
const readable = (el: CanvasElement): el is TextElement =>
  el.type === 'text' && !el.hidden && el.opacity !== 0 && !!el.text.trim()

/** the contrast `ink` (any alpha) has on the opaque `bg` */
const inkContrast = (ink: string, bg: string) => {
  const c = over(ink, bg)
  return c ? contrastRatio(c, bg) : 21
}

/**
 * `c` moved in OKLCH lightness towards white (`end` 1) or black (0), hue kept and chroma
 * fading with it when `fade`, by the least of 40 steps `ok` accepts; alpha kept (opaque at
 * the end). Null when no step does.
 */
function towards(c: string, end: number, ok: (x: string) => boolean, fade = true): string | null {
  const p = parseColor(c)
  if (!p) return null
  const [l, ch, h] = hexToOklch(formatColor({ ...p, a: 1 }))
  for (let n = 1; n <= 40; n++) {
    const t = n / 40
    const x = formatColor({
      ...parseColor(oklchToHex([l + (end - l) * t, fade ? ch * (1 - t) : ch, h]))!,
      a: t >= 1 ? 1 : p.a,
    })
    if (ok(x)) return x
  }
  return null
}

/**
 * `ink` readable on every colour of `bgs` (a gradient's stops: one colour, else each): moved
 * towards white or black, the least step that reaches `need` on all of them (towards
 * whichever end reads more first); when neither end does, the end that reads best.
 */
function readableOnAll(ink: string, bgs: string[], need: number): string {
  const least = (x: string) => Math.min(...bgs.map((bg) => inkContrast(x, bg)))
  if (least(ink) >= need) return ink
  const ends = least('#ffffff') >= least('#000000') ? [1, 0] : [0, 1]
  for (const end of ends) {
    const x = towards(ink, end, (y) => least(y) >= need)
    if (x) return x
  }
  return ends[0] ? '#ffffff' : '#000000'
}

/** the page with `fn` applied to each element (groups' children too); itself when none changes */
function mapPage<P extends Page>(page: P, fn: (el: CanvasElement) => CanvasElement): P {
  const each = (els: CanvasElement[]): CanvasElement[] => {
    let changed = false
    const out = els.map((el) => {
      let next = el
      if (el.type === 'group') {
        const children = each(el.children)
        if (children !== el.children) next = { ...el, children }
      }
      next = fn(next)
      if (next !== el) changed = true
      return next
    })
    return changed ? out : els
  }
  const elements = each(page.elements)
  return elements === page.elements ? page : { ...page, elements }
}

/** a text with each ink of `swap` (`#rrggbb` → colour, alpha kept) recoloured */
function recolourInks(el: TextElement, swap: Map<string, string>): TextElement {
  const one = (c: string | undefined) => {
    const p = c ? parseColor(c) : null
    const to = p && swap.get(formatColor({ ...p, a: 1 }))
    return to ? formatColor({ ...parseColor(to)!, a: p.a }) : c
  }
  return {
    ...el,
    color: one(el.color)!,
    ...(el.paragraphs
      ? {
          paragraphs: el.paragraphs.map((p) => ({
            ...p,
            runs: p.runs.map((r) => (r.color ? { ...r, color: one(r.color)! } : r)),
          })),
        }
      : {}),
  }
}

/**
 * `other` (`shown` swapped to the other set) with every text that does not keep its colours
 * (`kept`) readable (Readable in both): an ink below AA, where it met AA in `shown`, or below
 * its shown contrast where it did not, moves away from the colour behind it until it passes.
 */
function readableTexts<P extends Page>(shown: P, other: P, kept: Set<string>): P {
  const a = placedElements(shown.elements)
  const b = placedElements(other.elements)
  if (a.length !== b.length) return other
  const baseA = pageBase(shown)
  const baseB = pageBase(other)
  const fixes = new Map<string, Map<string, string>>()
  b.forEach(({ el }, i) => {
    const was = a[i]!.el
    if (!readable(el) || !readable(was) || kept.has(el.id)) return
    // an active nav link's chip (motion.md, 9.30) is what its glyphs lie on
    // (a swash is drawn in a picture at 60 %, which keeps its colour: measured, not recoloured)
    const chip = (t: TextElement, bgs: string[] | null) => {
      const n = t.navState
      if (!n?.active) return bgs
      const accent = colorKey(n.color ?? t.color) ?? t.color
      if (n.style === 'pill' || n.style === 'invert') return [accent]
      const drawn = colorKey(was.navState?.color ?? was.color) ?? accent
      if (n.style === 'swash' && bgs) return bgs.map((bg) => mixColors(bg, drawn, 0.6))
      return bgs
    }
    const bgsA = chip(was, behindTextAll(a, i, baseA))
    const bgsB = chip(el, behindTextAll(b, i, baseB))
    if (!bgsA || !bgsB) return
    const need = isLarge(el) ? 3 : 4.5
    // a chip carries its text: its glyphs are drawn in the text's colour where it reads on
    // the chip, else in white or near black (`navInk`); as drawn, they keep their contrast
    const fill = navFill(el)
    const wasFill = navFill(was)
    if (fill && wasFill) {
      const target = Math.min(need, inkContrast(navInk(was) ?? was.color, wasFill))
      if (inkContrast(navInk(el) ?? el.color, fill) >= target - 0.01) return
    }
    const before = inksOf(was)
    /** the least contrast `ink` has on any of `bgs`, and that colour */
    const worst = (ink: string, bgs: string[]) =>
      bgs.reduce(
        (w, bg) => {
          const r = inkContrast(ink, bg)
          return r < w.r ? { r, bg } : w
        },
        { r: Infinity, bg: bgs[0]! },
      )
    inksOf(el).forEach((ink, k) => {
      if (!ink || !before[k]) return
      const target = Math.min(need, worst(before[k]!, bgsA).r)
      if (worst(ink, bgsB).r >= target - 0.01) return
      const key = colorKey(ink)
      if (!key) return
      const swap = fixes.get(el.id) ?? new Map<string, string>()
      const aim = target >= need ? need + MARGIN : target
      if (!swap.has(key)) swap.set(key, colorKey(readableOnAll(key, bgsB, aim))!)
      fixes.set(el.id, swap)
    })
  })
  if (!fixes.size) return other
  return mapPage(other, (el) =>
    el.type === 'text' && fixes.has(el.id) ? recolourInks(el, fixes.get(el.id)!) : el,
  )
}

/** the hover fill's colour when the effect sets none: a 16 % dark tint (motion.md, 6.2) */
const HOVER_TINT = 'rgba(0,0,0,0.16)'

/** the element's hover fill: its colour and opacity */
function hoverFillOf(el: CanvasElement): { color: string; opacity: number } | null {
  const a = [...(el.animation ? [el.animation] : []), ...(el.animations ?? [])].find(
    (x) => x.effect === 'hover-fill',
  )
  if (!a) return null
  const color = typeof a.params?.color === 'string' ? a.params.color : HOVER_TINT
  const o = Number(a.params?.opacity ?? 1)
  return { color, opacity: Number.isFinite(o) ? Math.min(1, Math.max(0, o)) : 1 }
}

/** the element with its hover fill's colour set to `color` */
function withHoverColour(el: CanvasElement, color: string): CanvasElement {
  const set = (x: NonNullable<CanvasElement['animation']>) =>
    x.effect === 'hover-fill' ? { ...x, params: { ...x.params, color } } : x
  return {
    ...el,
    ...(el.animation ? { animation: set(el.animation) } : {}),
    ...(el.animations ? { animations: el.animations.map(set) } : {}),
  } as CanvasElement
}

/** what a fixed colour clears AA by: the letters' anti-aliasing reads a little lower */
const MARGIN = 0.25

/** nav-state styles whose hover draws the glyphs in the accent (motion.md, 9.30) */
const NAV_INKS = new Set(['weight', 'color', 'bracket', 'slash'])

/**
 * The page with every hover readable (motion.md, 9.32): a hover fill that would lower the
 * contrast of a text it reaches (the text itself, a group's texts, the texts on a shape)
 * below AA, or below the text's contrast at rest, moves towards the colour behind the text,
 * the least step that passes; a nav state's accent drawn as the glyphs' colour moves away
 * from it as an ink does.
 */
export function hoverReadable<P extends Page>(page: P): P {
  const all = placedElements(page.elements)
  const base = pageBase(page)
  const fills = new Map<string, string>()
  const navs = new Map<string, string>()
  const reached = (i: number): number[] => {
    const el = all[i]!.el
    if (el.type === 'text') return [i]
    if (el.type === 'group') {
      const inside = new Set(placedElements(el.children).map((p) => p.el))
      return all.flatMap((p, k) => (inside.has(p.el) && p.el.type === 'text' ? [k] : []))
    }
    if (el.type === 'shape')
      return all.flatMap((p, k) => (k > i && p.el.type === 'text' && backdropOf(all, k) === el ? [k] : []))
    return []
  }
  all.forEach(({ el }, i) => {
    if (readable(el) && el.navState && NAV_INKS.has(el.navState.style) && el.navState.color) {
      const bg = behindText(all, i, base)
      const accent = el.navState.color
      if (bg) {
        const target = Math.min(isLarge(el) ? 3 : 4.5, inkContrast(el.color, bg))
        if (inkContrast(accent, bg) < target)
          navs.set(el.id, readableOnAll(accent, [bg], Math.min(target + MARGIN, inkContrast(el.color, bg))))
      }
    }
  })
  /** the inks a text shows when hovered: its own, and its nav state's accent */
  const hoverInks = (text: TextElement) => {
    const accent =
      text.navState && NAV_INKS.has(text.navState.style)
        ? (navs.get(text.id) ?? text.navState.color ?? text.color)
        : null
    return accent ? [...inksOf(text), accent] : inksOf(text)
  }
  all.forEach(({ el }, i) => {
    const fill = hoverFillOf(el)
    if (!fill || el.hidden) return
    const f = parseColor(fill.color)
    if (!f) return
    // the default tint written out, so each scheme can give it its own colour
    if (fill.color === HOVER_TINT) fills.set(el.id, HOVER_TINT)
    const solid = formatColor({ ...f, a: 1 })
    // an opaque fill is all the letters lie on: on a picture too, measured against the fill
    // alone and moved towards white or black, whichever reads with the text
    const opaque = f.a * fill.opacity >= 1
    const texts = reached(i).flatMap((k) => {
      const text = all[k]!.el
      if (!readable(text)) return []
      const under = behindText(all, k, base)
      const bg = under ?? (opaque ? solid : null)
      // on a picture the rest is taken as readable
      return bg ? [{ text: text as TextElement, bg, known: !!under }] : []
    })
    const first = texts[0]
    if (!first) return
    // the fill moves towards the colour behind the first text it reaches
    const toward =
      first.bg === solid
        ? contrastRatio(first.text.color, '#ffffff') >= contrastRatio(first.text.color, '#000000')
          ? '#ffffff'
          : '#000000'
        : first.bg
    const passes = (s: number, margin = 0) =>
      texts.every(({ text, bg, known }) => {
        const need = isLarge(text) ? 3 : 4.5
        const rest = known ? inkContrast(text.color, bg) : 21
        const hovered = over(mixColors(solid, toward, s), bg, f.a * fill.opacity)!
        return hoverInks(text).every(
          (ink) =>
            !ink ||
            inkContrast(ink, hovered) >=
              Math.min(need + margin, Math.max(rest, known ? inkContrast(ink, bg) : 21) - 0.01),
        )
      })
    if (passes(0)) return
    // the least step that passes with a margin (anti-aliased letters read a little lower)
    let lo = 0
    let hi = 1
    for (let n = 0; n < 16; n++) {
      const mid = (lo + hi) / 2
      if (passes(mid, MARGIN)) hi = mid
      else lo = mid
    }
    fills.set(el.id, formatColor({ ...parseColor(mixColors(solid, toward, hi))!, a: f.a }))
  })
  if (!fills.size && !navs.size) return page
  return mapPage(page, (el) => {
    let out = el
    const nav = navs.get(el.id)
    if (nav && out.type === 'text' && out.navState)
      out = { ...out, navState: { ...out.navState, color: nav } }
    const fill = fills.get(el.id)
    if (fill) out = withHoverColour(out, fill)
    return out
  })
}

/** Per element id (`''` the page), each kind's colours (`#rrggbb`) → the other set's. */
export type ColourPairs = Map<string, Record<PaintKind, Map<string, string>>>

/** the colours of `a` paired with those `b` has in their places (`b`: `a` swapped) */
function pairColours(
  a: unknown,
  b: unknown,
  kind: PaintKind,
  out: Record<PaintKind, Map<string, string>>,
  stops = false,
  motion = false,
) {
  if (typeof a === 'string' && typeof b === 'string') {
    // an effect's colour that stays is written too, so it never takes the ink's pair
    if ((a === b && !motion) || !colourLike(a)) return
    const x = colorKey(a)
    const y = colorKey(b)
    if (x && y && (x !== y || motion) && !out[kind].has(x)) out[kind].set(x, y)
    return
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    a.forEach((v, i) => pairColours(v, b[i], kind, out, stops, motion))
    return
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && (a !== b || motion))
    for (const [k, v] of Object.entries(a)) {
      if (SKIP.has(k) || k === 'children') continue
      // an effect's colours (a hover fill's) are fills of their own: the same colour as the
      // text's ink may take another colour there (hoverReadable)
      const fx = motion || k === 'animation' || k === 'animations'
      const device = isNavDevice(k, v)
      const at = fx || device ? 'fill' : kindAt(k, kind, stops)
      pairColours(v, (b as Record<string, unknown>)[k], at, out, k === 'stops' || device, fx)
    }
}

/**
 * Each element's colours in `shown` paired with the same element's in `other` (the page in
 * the other set, `pageInScheme`), by kind: what the web export writes as variables.
 */
export function schemePairs(shown: Page, other: Page): ColourPairs {
  const out: ColourPairs = new Map()
  const a = placedElements(shown.elements)
  const b = placedElements(other.elements)
  const add = (id: string, x: unknown, y: unknown, kind: PaintKind) => {
    const maps = byKind(() => new Map<string, string>())
    // an active nav link's glyphs are drawn on its chip in `navInk`, worked out in the shown
    // set: that colour's pair is the other set's `navInk`, written even when it stays (a
    // white that is also a role's colour must not take the role's pair)
    const text = (v: unknown) => (v && typeof v === 'object' && (v as CanvasElement).type === 'text' ? (v as TextElement) : null)
    const [tx, ty] = [text(x), text(y)]
    if (tx && ty && navFill(tx) && navFill(ty)) {
      const from = colorKey(navInk(tx) ?? '')
      const to = colorKey(navInk(ty) ?? '')
      if (from && to) maps.text.set(from, to)
    }
    pairColours(x, y, kind, maps)
    if (KINDS.some((k) => maps[k].size)) out.set(id, maps)
  }
  add('', shown.background, other.background, 'panel')
  if (a.length !== b.length) return out
  a.forEach(({ el }, i) => {
    const next = b[i]!.el
    if (next === el || next.id !== el.id) return
    add(el.id, el, next, isPanel(el) ? 'panel' : 'fill')
  })
  return out
}

/** the pairs of one page of a written colour map (`ColorScheme.map`) */
export function storedPairs(map: SchemeColourMap[string] | undefined): ColourPairs | null {
  if (!map) return null
  const out: ColourPairs = new Map()
  for (const [id, kinds] of Object.entries(map))
    out.set(
      id,
      byKind((k) => new Map(Object.entries(kinds[k] ?? {}))),
    )
  return out
}

/**
 * A written page's pairs over the live ones: the written colour wins where it holds one, and a
 * colour it does not hold (an element added or recoloured after it was written) is the live
 * conversion's.
 */
export function withStoredPairs(stored: ColourPairs | null, live: ColourPairs): ColourPairs {
  if (!stored) return live
  const out: ColourPairs = new Map()
  for (const id of new Set([...live.keys(), ...stored.keys()])) {
    const a = live.get(id)
    const b = stored.get(id)
    out.set(id, byKind((k) => new Map([...(a?.[k] ?? []), ...(b?.[k] ?? [])])))
  }
  return out
}

/**
 * The other set's colours of every page, written out once (Light and dark colours, Written
 * out): roles, every other colour and the readable fixes, per page, element and kind, as the
 * web export would work them out (hovers made readable first). Pure and deterministic, for
 * the template batch.
 */
export function schemeColourMap(
  doc: ArtboardDocument,
  scheme: ColorScheme | undefined = doc.colorScheme,
): SchemeColourMap {
  if (!scheme) return {}
  const to = otherSet(shownSet(scheme))
  const plain: ColorScheme = { light: scheme.light, dark: scheme.dark, ...(scheme.shown ? { shown: scheme.shown } : {}) }
  const out: SchemeColourMap = {}
  for (const page of doc.pages) {
    const shown = hoverReadable(page)
    const pairs = schemePairs(shown, pageInScheme(shown, plain, to))
    const written: SchemeColourMap[string] = {}
    for (const [id, kinds] of [...pairs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const entry: SchemeColourMap[string][string] = {}
      for (const k of KINDS) if (kinds[k].size) entry[k] = Object.fromEntries([...kinds[k]].sort())
      written[id] = entry
    }
    if (Object.keys(written).length) out[page.id] = written
  }
  return out
}

/** the page as it shows in `to` (the editor's preview); itself when `to` is shown */
export function pageInScheme<P extends Page>(page: P, scheme: ColorScheme, to: SchemeName): P {
  const from = shownSet(scheme)
  if (from === to) return page
  const kept = keptElements(page, scheme, from)
  const maps = {
    ...schemeMap(scheme, from, to),
    curve: otherColour(scheme, from, to),
    full: otherColour(scheme, from, to, true),
  }
  return hoverReadable(readableTexts(page, swapPage(page, maps, kept), kept))
}

/** `scheme` recording `set` as the shown one */
const recorded = (scheme: ColorScheme, set: SchemeName): ColorScheme => {
  // a written-out colour map is of the old shown set: dropped
  const { shown: _shown, map: _map, ...rest } = scheme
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
  const maps = { ...schemeMap(scheme, from, to), curve: otherColour(scheme, from, to) }
  const swap = <P extends Page>(p: P) => pageInScheme(p, scheme, to)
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
  // a written-out colour map no longer matches the edited sets: dropped
  const { map: _map, ...unmapped } = scheme
  const next: ColorScheme = { ...unmapped, [set]: { ...scheme[set], [role]: key } }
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
