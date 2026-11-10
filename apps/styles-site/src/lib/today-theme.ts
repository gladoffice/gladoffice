// SPDX-License-Identifier: Apache-2.0
/**
 * The theme of a website template for Home's today's style (docs/spec/styles-site.md, Today's
 * style): its own colours, faces, line weight, corner radii and the nearest of stylepick's nine
 * shape languages, made at build time from the template's JSON, its first style's design
 * filling what the template does not say.
 */
import { createDocument, type ArtboardDocument } from '../../../../packages/artboard/src/model'
import { schemeOf } from '../../../../packages/stylepick/src/engine/dark'
import { calm } from './readable'
import type { Design } from './types'

/** stylepick's shape languages, in data order (`SHAPE_VARS`, lib/today.mjs) */
export type Shape =
  'sharp' | 'soft' | 'pill' | 'ink' | 'brutal' | 'paper' | 'sketchy' | 'pixel' | 'glass'

/** a control's radius when it is round */
export const ROUND = 999

export interface TodayTheme {
  light: Record<string, string>
  dark: Record<string, string>
  display: { family: string; weight: number }
  body: { family: string; weight: number }
  /** cards' corner radius, px */
  radius: number
  /** buttons' corner radius, px (`ROUND` for a pill) */
  control: number
  /** line weight, px */
  line: number
  shape: Shape
}

/** a hand fix (`today-overrides.json`) */
export interface ThemeOverride {
  template?: string
  shape?: Shape
  /** "Family 700" */
  display?: string
  body?: string
  radius?: number
  control?: number
  line?: number
}

// --- reading the template -----------------------------------------------------------------

interface El {
  type?: string
  role?: string
  deco?: string
  shapeId?: string
  width?: number
  height?: number
  radius?: number
  path?: string
  fill?: string
  opacity?: number
  stroke?: string
  strokeWidth?: number
  strokeKind?: string
  shadow?: { x?: number; y?: number; blur?: number }
  text?: string
  fontFamily?: string
  fontWeight?: number
  link?: unknown
  children?: El[]
}
export interface TemplateJson {
  id: string
  name: string
  width: number
  height: number
  category: string
  styles?: string[]
  pages: { elements?: El[] }[]
  colorScheme?: { light: Record<string, string>; dark: Record<string, string> }
}

const HEADING_ROLES = new Set(['title', 'heading', 'brand', 'stat', 'quote', 'display', 'subtitle'])
const BUTTON_TEXT = new Set(['cta', 'button'])
const FURNITURE = new Set(['card', 'border', 'divider'])
const DRAWN = new Set(['hand-drawn', 'chalk', 'brush'])
const STITCHED = new Set(['stitch', 'sashiko', 'woodcut', 'cotton-cord'])
const PIXEL_FACE = /pixel|press start|silkscreen|vt323|jersey 10|tiny5|micro 5/i

function* walk(list: El[] | undefined): Generator<El> {
  for (const el of list ?? []) {
    yield el
    yield* walk(el.children)
  }
}

const median = (values: number[]) => {
  if (!values.length) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)]!
}

/** a shape's corner radius in px, `ROUND` for a pill, undefined for shapes without corners */
function cornerOf(el: El): number | undefined {
  const w = el.width ?? 0
  const h = el.height ?? 0
  if (el.shapeId === 'pill') return ROUND
  if (el.shapeId === 'rect') return el.path ? 0 : (el.radius ?? 0)
  if (el.shapeId === 'rounded-rect') {
    const match = el.path ? /^M\s*([\d.]+)\s*,\s*0\s*H/.exec(el.path) : null
    const share = match ? Number(match[1]) / 100 : 0.12
    return share * Math.min(w, h)
  }
  return undefined
}

/** an rgba() or 8-digit hex fill's alpha */
const alphaOf = (fill: string | undefined) => {
  if (!fill) return 1
  const rgba = /rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(fill)
  if (rgba) return Number(rgba[1])
  const hex = /^#[0-9a-f]{6}([0-9a-f]{2})$/i.exec(fill)
  return hex ? parseInt(hex[1]!, 16) / 255 : 1
}

export interface Features {
  card?: number
  control?: number
  border: number
  line?: number
  shadow: 'none' | 'soft' | 'hard'
  drawn: boolean
  stitched: boolean
  glassy: boolean
}

/** what the theme measures in a template */
function measure(t: TemplateJson): Features & {
  display?: { family: string; weight: number }
  body?: { family: string; weight: number }
} {
  const heading = new Map<string, number>()
  const body = new Map<string, number>()
  const weights = new Map<string, Map<number, number>>()
  const cards: number[] = []
  const controls: number[] = []
  const borders: number[] = []
  const lines: number[] = []
  let shadows = 0
  let hard = 0
  let cardCount = 0
  let translucent = 0
  let drawn = 0
  let stitched = 0
  let strokes = 0
  const plates = new Set<El>()

  for (const page of t.pages)
    for (const el of walk(page.elements)) {
      // a button: a linked group with a cta or button text; its first shape is the plate
      if (el.type === 'group' && el.link) {
        const inside = [...walk(el.children)]
        if (inside.some((c) => c.type === 'text' && BUTTON_TEXT.has(c.role ?? ''))) {
          const plate = inside.find((c) => c.type === 'shape')
          const r = plate && cornerOf(plate)
          if (plate && r !== undefined) {
            plates.add(plate)
            controls.push(Math.min(r, ROUND))
          }
        }
      }
    }

  for (const page of t.pages)
    for (const el of walk(page.elements)) {
      // the strokes of the page's own furniture (cards, borders, rules), not of its drawings
      const furniture = el.type === 'line' || FURNITURE.has(el.deco ?? '')
      if (furniture && el.strokeKind) {
        strokes++
        if (DRAWN.has(el.strokeKind)) drawn++
        if (STITCHED.has(el.strokeKind)) stitched++
      } else if (furniture && (el.strokeWidth ?? 0) > 0) strokes++
      if (el.type === 'text' && el.fontFamily) {
        const chars = Math.max(1, (el.text ?? '').length)
        const tally = HEADING_ROLES.has(el.role ?? '') ? heading : body
        tally.set(el.fontFamily, (tally.get(el.fontFamily) ?? 0) + chars)
        const key = `${HEADING_ROLES.has(el.role ?? '') ? 'h' : 'b'}:${el.fontFamily}`
        let w = weights.get(key)
        if (!w) weights.set(key, (w = new Map()))
        const weight = el.fontWeight ?? 400
        w.set(weight, (w.get(weight) ?? 0) + chars)
      }
      if (el.type === 'line' && (el.strokeWidth ?? 0) > 0) lines.push(el.strokeWidth!)
      if (el.type === 'shape' && el.deco === 'divider') {
        const thick = Math.min(el.width ?? 0, el.height ?? 0)
        if (thick > 0 && thick <= 8) lines.push(thick)
      }
      if (el.type === 'shape' && el.deco === 'card' && !plates.has(el)) {
        if ((el.width ?? 0) < 40 || (el.height ?? 0) < 40) continue
        cardCount++
        const r = cornerOf(el)
        if (r !== undefined) cards.push(Math.min(r, ROUND))
        if ((el.strokeWidth ?? 0) > 0 && el.stroke) borders.push(el.strokeWidth!)
        if (el.shadow) {
          shadows++
          if (
            (el.shadow.blur ?? 0) <= 1 &&
            Math.abs(el.shadow.x ?? 0) + Math.abs(el.shadow.y ?? 0) > 0
          )
            hard++
        }
        if (alphaOf(el.fill) < 0.85 || (el.opacity ?? 1) < 0.85) translucent++
      }
    }

  const top = (tally: Map<string, number>) =>
    [...tally].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0]
  const face = (kind: 'h' | 'b', family: string | undefined) => {
    if (!family) return undefined
    const w = weights.get(`${kind}:${family}`)
    const weight = w ? Number([...w].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0]) : 400
    return { family, weight }
  }
  const bodyFamily = top(body)
  const headingFamily = top(heading) ?? bodyFamily
  const borderShare = cardCount ? borders.length / cardCount : 0
  return {
    display: face(top(heading) ? 'h' : 'b', headingFamily),
    body: face('b', bodyFamily),
    card: median(cards),
    control: median(controls),
    border: borderShare >= 0.25 ? (median(borders) ?? 0) : 0,
    line: median(lines) ?? (borderShare >= 0.25 ? median(borders) : undefined),
    shadow:
      cardCount && shadows / cardCount >= 0.25 ? (hard > shadows / 2 ? 'hard' : 'soft') : 'none',
    drawn: drawn >= 3 && drawn / strokes >= 0.5,
    stitched: stitched >= 3 && stitched / strokes >= 0.5,
    glassy: cardCount >= 2 && translucent / cardCount >= 0.5,
  }
}

// --- the shape language -------------------------------------------------------------------

/** the six measurable languages: card radius, button radius, border width, shadow */
const PROFILES: Record<string, { r: number; c: number; b: number; s: Features['shadow'] }> = {
  sharp: { r: 0, c: 0, b: 1, s: 'none' },
  soft: { r: 14, c: 12, b: 0, s: 'soft' },
  pill: { r: 20, c: ROUND, b: 0, s: 'soft' },
  ink: { r: 6, c: 6, b: 2.5, s: 'none' },
  brutal: { r: 2, c: 2, b: 3, s: 'hard' },
  paper: { r: 4, c: 4, b: 1, s: 'soft' },
}
const SHADOW_GAP = {
  none: { none: 0, soft: 1, hard: 1.5 },
  soft: { none: 1, soft: 0, hard: 1.5 },
  hard: { none: 1.5, soft: 1.5, hard: 0 },
}

/** The nearest shape language (styles-site.md, Today's style, shape language). */
export function nearestShape(f: Features, faces: string[] = []): Shape {
  if (faces.some((face) => PIXEL_FACE.test(face))) return 'pixel'
  if (f.drawn) return 'sketchy'
  if (f.glassy) return 'glass'
  if (f.stitched) return 'paper'
  let best: Shape = 'sharp'
  let gap = Infinity
  for (const [id, p] of Object.entries(PROFILES)) {
    let d = 0
    if (f.card !== undefined) d += Math.abs(Math.min(f.card, 24) - p.r) / 6
    if (f.control !== undefined) {
      const round = f.control >= ROUND / 2
      d += round !== (p.c === ROUND) ? 2 : round ? 0 : Math.abs(Math.min(f.control, 24) - p.c) / 6
    }
    d += Math.abs(Math.min(f.border, 4) - p.b)
    d += SHADOW_GAP[f.shadow][p.s]
    if (d < gap - 1e-9) {
      gap = d
      best = id as Shape
    }
  }
  return best
}

// --- the theme ----------------------------------------------------------------------------

const faceOf = (s: string) => {
  const match = /^(.*)\s(\d{3})$/.exec(s)
  return match ? { family: match[1]!, weight: Number(match[2]) } : { family: s, weight: 400 }
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** the scheme the live preview shows: the template's own, else read from its colours */
function schemeOfTemplate(t: TemplateJson) {
  if (t.colorScheme) return t.colorScheme
  const doc = {
    ...createDocument({ name: t.name, width: t.width, height: t.height }),
    pages: t.pages,
    kind: 'site',
  } as unknown as ArtboardDocument
  return schemeOf(doc)
}

/**
 * A template's theme (styles-site.md, Today's style). `design` is its first style's (the
 * fallback), `hosted` tells whether the font site has a family.
 */
export function todayTheme(
  t: TemplateJson,
  design: Design,
  hosted: (family: string) => boolean,
  fix: ThemeOverride = {},
): TodayTheme {
  const m = measure(t)
  const scheme = schemeOfTemplate(t)
  const pick = (own: { family: string; weight: number } | undefined, fallback: Design['body']) =>
    own && hosted(own.family) ? own : fallback
  const display = fix.display ? faceOf(fix.display) : pick(m.display, design.display)
  const body = fix.body ? faceOf(fix.body) : pick(m.body, design.body)
  const shape = fix.shape ?? nearestShape(m, [m.display?.family ?? '', m.body?.family ?? ''])
  const profile = PROFILES[shape]
  const radius = fix.radius ?? Math.round(clamp(m.card ?? profile?.r ?? design.radius, 0, 24))
  const control =
    fix.control ??
    (m.control !== undefined
      ? m.control >= ROUND / 2
        ? ROUND
        : Math.round(clamp(m.control, 0, 24))
      : (profile?.c ?? radius))
  const line = fix.line ?? clamp(Math.round(m.line ?? (m.border || design.line.px)), 1, 4)
  return {
    light: calm(scheme.light as Record<string, string>, 'light'),
    dark: calm(scheme.dark as Record<string, string>, 'dark'),
    display,
    body,
    radius,
    control,
    line,
    shape,
  }
}
