// SPDX-License-Identifier: Apache-2.0
/** One value checker per item library; each library's task adds its own. */
import { contrast } from '../../src/core/color'
import { COLOUR_ROLES, RADIUS_ROLES, type Item } from '../../src/items/types'
import type { ValueCheck } from './items'
import {
  MASKS,
  LAYERED_STROKE_KINDS,
  isEasing,
  SKETCH_FILL_STYLES,
  STATE_RANGES,
  STROKE_KINDS,
  isShapeId,
} from '@gladoffice/artboard/model'
import { LANGS } from '@gladoffice/i18n'
import { checkFonts } from '../items/check-fonts'
import { EMPHASIS, ENTRANCE, TRANSITIONS } from '../../src/items/motion'
import { TEXTURE_KINDS } from '../../src/items/texture'
import { ORNAMENT_KINDS } from '../../src/items/ornaments'
import { inkCentre } from './svg-extent'

const HEX = /^#[0-9A-Fa-f]{6}$/

export const checkColour: ValueCheck = (values, err) => {
  const v = values as Record<string, Record<string, unknown> | undefined>
  for (const set of ['light', 'dark'])
    for (const role of COLOUR_ROLES)
      if (typeof v?.[set]?.[role] !== 'string' || !HEX.test(v[set]![role] as string))
        err(`${set}.${role} is not a hex colour`)
  for (const set of ['light', 'dark']) {
    const s = v?.[set] as Record<string, string> | undefined
    const ok = (r: string) => typeof s?.[r] === 'string' && HEX.test(s[r])
    if (!ok('ground')) continue
    if (ok('text') && contrast(s!.text!, s!.ground!) < 4.5)
      err(`${set} text on ground is below 4.5:1`)
    if (ok('muted') && contrast(s!.muted!, s!.ground!) < 3)
      err(`${set} muted on ground is below 3:1`)
  }
}

const isRole = (r: unknown) => (COLOUR_ROLES as readonly unknown[]).includes(r)
const inRange = (v: unknown, lo: number, hi: number) => typeof v === 'number' && v >= lo && v <= hi

export const checkLines: ValueCheck = (values, err) => {
  const v = values as Record<string, unknown> & {
    strokeKind?: string
    strokeParams?: Record<string, number>
    width?: Record<string, number>
  }
  if (v.strokeKind && !(STROKE_KINDS as readonly string[]).includes(v.strokeKind))
    err(`unknown strokeKind ${v.strokeKind}`)
  if (
    v.fillSketch !== undefined &&
    !(SKETCH_FILL_STYLES as readonly unknown[]).includes(v.fillSketch)
  )
    err(`unknown fillSketch ${String(v.fillSketch)}`)
  for (const [k, n] of Object.entries(v.strokeParams ?? {}))
    if (!inRange(n, 0, 1)) err(`strokeParams.${k} out of 0–1`)
  const repeats =
    v.strokeKind === 'stitch' ||
    (LAYERED_STROKE_KINDS as readonly string[]).includes(v.strokeKind ?? '')
  if ((v.strokeParams?.segment ?? 0) > 0 && !repeats)
    err('segment above 0 only for stitch and the layered kinds')
  for (const k of ['divider', 'border', 'ornamentLine', 'connector'])
    if (!inRange(v.width?.[k], 0, 20)) err(`width.${k} out of 0–20`)
  if (!isRole(v.role)) err(`role ${String(v.role)} is not a colour role`)
  if (!['solid', 'dashed', 'dotted', 'dash-dot'].includes(String(v.strokeStyle)))
    err(`unknown strokeStyle ${String(v.strokeStyle)}`)
  if (!['butt', 'round', 'square'].includes(String(v.caps))) err(`unknown caps ${String(v.caps)}`)
  if (
    v.strokeCompound !== undefined &&
    !['dbl', 'thickThin', 'thinThick', 'tri'].includes(String(v.strokeCompound))
  )
    err(`unknown strokeCompound ${String(v.strokeCompound)}`)
}

export const checkShapes: ValueCheck = (values, err) => {
  const v = values as {
    radius?: number
    mask?: string
    outline?: { role?: string }
    imageBorder?: { role?: string }
    shadow?: { role?: string; alpha?: number }
    glow?: { role?: string }
  }
  // absent values mean none in the engine, so every option says its radius (mask options 0)
  if (!inRange(v.radius, 0, 0.5)) err('radius missing or out of 0–0.5')
  if (v.mask !== 'none' && !(MASKS as readonly string[]).includes(v.mask ?? ''))
    err(`unknown mask ${v.mask}`)
  for (const k of ['outline', 'imageBorder', 'shadow', 'glow'] as const)
    if (v[k] && !isRole(v[k]!.role)) err(`${k}.role ${v[k]!.role} is not a colour role`)
  if (v.shadow && !inRange(v.shadow.alpha, 0, 1)) err('shadow.alpha out of 0–1')
  for (const [k, n] of Object.entries((values as { radii?: object }).radii ?? {})) {
    if (!(RADIUS_ROLES as readonly string[]).includes(k)) err(`radii.${k} is not a radius role`)
    else if (!inRange(n, 0, 0.5)) err(`radii.${k} out of 0–0.5`)
  }
}

const FILTER_RANGES: Record<string, [number, number]> = {
  brightness: [0, 200],
  contrast: [0, 200],
  saturate: [0, 200],
  sepia: [0, 100],
  grayscale: [0, 100],
  hueRotate: [-180, 180],
  blur: [0, 4],
}
export const checkPhotos: ValueCheck = (values, err) => {
  const v = values as {
    filters?: Record<string, number>
    recolor?: { kind: string; dark?: string; light?: string }
  }
  for (const [k, n] of Object.entries(v.filters ?? {})) {
    const range = FILTER_RANGES[k]
    if (!range) err(`unknown filter ${k}`)
    else if (!inRange(n, range[0], range[1])) err(`filters.${k} out of ${range[0]}–${range[1]}`)
  }
  if (
    v.recolor?.kind === 'duotone-from-palette' &&
    !(isRole(v.recolor.dark) && isRole(v.recolor.light))
  )
    err('duotone roles must be colour roles')
}

const PARTS = ['heading', 'text', 'picture', 'other'] as const
export const checkMotion: ValueCheck = (values, err) => {
  const v = values as {
    entrance?: Record<string, string | null>
    emphasis?: string | null
    transition?: { effect: string } | null
    reduced?: { entrance?: Record<string, string | null>; transition?: { effect: string } | null }
    duration?: Record<string, number>
    stagger?: number
  }
  for (const p of PARTS)
    if (!(typeof v.duration?.[p] === 'number' && v.duration[p]! >= 0))
      err(`duration.${p}: not a time`)
  if (!(typeof v.stagger === 'number' && v.stagger >= 0)) err('stagger: not a time')
  for (const p of PARTS) {
    const e = v.entrance?.[p]
    if (e && !(ENTRANCE as readonly string[]).includes(e)) err(`entrance.${p}: unknown effect ${e}`)
  }
  if (v.emphasis && !(EMPHASIS as readonly string[]).includes(v.emphasis))
    err(`emphasis: unknown effect ${v.emphasis}`)
  const easing = (values as { easing?: unknown }).easing
  if (easing !== undefined && !(typeof easing === 'string' && /^steps\([1-9]\d?\)$/.test(easing)))
    err('easing: only steps(n)')
  if (v.transition && !(TRANSITIONS as readonly string[]).includes(v.transition.effect))
    err(`transition: unknown effect ${v.transition.effect}`)
  for (const p of PARTS) {
    const e = v.reduced?.entrance?.[p]
    if (e && e !== 'fade') err(`reduced.entrance.${p}: only fade in the reduced set`)
  }
  if (v.reduced?.transition && v.reduced.transition.effect !== 'fade')
    err('reduced.transition: only fade in the reduced set')
  const states = (values as { states?: Record<string, Record<string, unknown>> }).states ?? {}
  for (const [state, look] of Object.entries(states)) {
    if (state !== 'hover' && state !== 'press') {
      err(`states.${state}: only hover and press`)
      continue
    }
    for (const [k, n] of Object.entries(look ?? {})) {
      const range = STATE_RANGES[k as keyof typeof STATE_RANGES]
      if (k === 'easing') {
        if (!isEasing(n)) err(`states.${state}.easing: not a timing function`)
      } else if (!range) err(`states.${state}.${k}: unknown`)
      else if (!inRange(n, range[0], range[1]))
        err(`states.${state}.${k} out of ${range[0]}–${range[1]}`)
    }
  }
}

export const checkTexture: ValueCheck = (values, err) => {
  const v = values as { kind?: string; scale?: number; strength?: number; role?: string }
  if (v.kind !== 'none' && !(TEXTURE_KINDS as readonly string[]).includes(v.kind ?? ''))
    err(`unknown texture kind ${v.kind}`)
  // tiles keep their mark spacing at scale 1 only (a seam shows at any other)
  if (v.scale !== 1) err('scale must be 1 until tiles scale their spacing')
  if (!inRange(v.strength, 0, 0.3)) err('strength out of 0–0.3')
  if (!isRole(v.role)) err(`role ${v.role} is not a colour role`)
}

export const checkLayout: ValueCheck = (values, err) => {
  const v = values as {
    density?: string
    align?: string
    whitespace?: number
    grid?: string
    pictureShare?: number
  }
  if (!['sparse', 'medium', 'dense'].includes(v.density ?? '')) err(`unknown density ${v.density}`)
  if (!['left', 'center', 'mixed'].includes(v.align ?? '')) err(`unknown align ${v.align}`)
  if (!inRange(v.whitespace, 0, 1)) err('whitespace out of 0–1')
  if (!['strict', 'loose', 'free'].includes(v.grid ?? '')) err(`unknown grid ${v.grid}`)
  if (!inRange(v.pictureShare, 0, 1)) err('pictureShare out of 0–1')
}

// Ornament SVG is inlined in pages and exports: plain vector elements only, colours by role.
const SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
  'defs',
  'clipPath',
  'mask',
  'linearGradient',
  'radialGradient',
  'stop',
  'title',
  'desc',
])
const PAINT = /\b(fill|stroke|stop-color|color)\s*(?:=\s*["']|:\s*)([^"';]*)/g
const okPaint = (v: string) =>
  /^(none|transparent|currentColor|url\(#[\w-]+\))$/.test(v.trim()) ||
  (/^var\(--role-([\w-]+)\)$/.test(v.trim()) &&
    isRole(/^var\(--role-([\w-]+)\)$/.exec(v.trim())![1]))

/** What makes an SVG unsafe or off-palette, if anything. */
export function svgProblems(svg: string): string[] {
  const out: string[] = []
  if (/<!(DOCTYPE|ENTITY)/i.test(svg)) out.push('DOCTYPE or ENTITY')
  for (const [, tag] of svg.matchAll(/<([A-Za-z][\w:.-]*)/g))
    if (!SVG_TAGS.has(tag!)) out.push(`element <${tag}>`)
  if (/\son[a-z]+\s*=/i.test(svg)) out.push('event handler')
  if (/\b(xlink:)?href\s*=\s*["'](?!#)/i.test(svg)) out.push('external href')
  if (/url\(\s*(?!#)/i.test(svg)) out.push('external url()')
  for (const [, prop, value] of svg.matchAll(PAINT))
    if (!okPaint(value!)) out.push(`raw colour ${prop}=${value}`)
  return out
}

export const checkOrnaments: ValueCheck = (values, err) => {
  const pieces =
    (values as { pieces?: Record<string, { shape?: string; role?: string; svg?: string }> })
      .pieces ?? {}
  if (Object.keys(pieces).length === 0) err('no pieces')
  for (const [kind, p] of Object.entries(pieces)) {
    if (!(ORNAMENT_KINDS as readonly string[]).includes(kind)) {
      err(`unknown kind ${kind}`)
      continue
    }
    if (p.shape !== undefined) {
      if (!isShapeId(p.shape)) err(`${kind}: unknown shape ${p.shape}`)
      if (!isRole(p.role)) err(`${kind}: role ${p.role} is not a colour role`)
    } else if (typeof p.svg === 'string') {
      const aspect = (p as { aspect?: number }).aspect
      if (!(typeof aspect === 'number' && Number.isFinite(aspect) && aspect > 0))
        err(`${kind}: aspect ${aspect} is not a positive number`)
      if (/<text|<image/i.test(p.svg)) err(`${kind}: SVG with text or an image`)
      else for (const problem of svgProblems(p.svg)) err(`${kind}: ${problem}`)
      // the engine writes each piece into an image as a data URL
      if (encodeURIComponent(p.svg).length > 32 * 1024) err(`${kind}: over 32 KB as a data URL`)
      if (kind === 'corner') {
        const { x, y, cx, cy, width, height, ink } = inkCentre(p.svg)
        // a corner is drawn for the top left: its centre lies there (slack: 5 % of the box, for
        // symmetric ones); a corner that draws nothing is no corner
        if (!ink || !(x < cx + 0.05 * width && y < cy + 0.05 * height))
          err('corner: not drawn for the top left (its centre lies elsewhere)')
      }
    } else err(`${kind}: neither a shape nor an SVG`)
  }
}

const WEIGHTS = ['thin', 'light', 'regular', 'bold', 'fill', 'duotone']
export const checkIcons: ValueCheck = (values, err) => {
  const v = values as {
    library?: string
    weight?: string
    strokeWidth?: number
    role?: string
    accentRole?: string
  }
  if (v.library !== 'lucide' && v.library !== 'phosphor') err(`unknown library ${v.library}`)
  if (!WEIGHTS.includes(v.weight ?? '')) err(`unknown weight ${v.weight}`)
  if (v.strokeWidth !== undefined && v.library !== 'lucide') err('strokeWidth is for Lucide only')
  if (v.library === 'lucide' && (v.weight === 'fill' || v.weight === 'duotone'))
    err('Lucide has no filled or duotone icons')
  if (!isRole(v.role)) err(`role ${v.role} is not a colour role`)
  if (v.accentRole !== undefined && !isRole(v.accentRole))
    err(`accentRole ${v.accentRole} is not a colour role`)
}

export const checkCharts: ValueCheck = (values, err) => {
  const v = values as {
    seriesRoles?: string[]
    lineWidth?: number
    barRadius?: number
    gridRole?: string
    fontRole?: string
    fontSize?: number
    marker?: string
  }
  if (!v.seriesRoles?.length) err('seriesRoles: none')
  for (const r of v.seriesRoles ?? []) if (!isRole(r)) err(`seriesRoles: ${r} is not a colour role`)
  if (!inRange(v.lineWidth, 0.5, 24)) err('lineWidth out of 0.5–24')
  if (!inRange(v.barRadius, 0, 0.5)) err('barRadius out of 0–0.5')
  for (const k of ['gridRole', 'fontRole'] as const)
    if (!isRole(v[k])) err(`${k} ${v[k]} is not a colour role`)
  if (!inRange(v.fontSize, 8, 120)) err('fontSize out of 8–120')
  if (!['none', 'circle', 'square', 'diamond'].includes(v.marker ?? ''))
    err(`unknown marker ${v.marker}`)
  for (const k of ['gridlines', 'dataLabels'] as const)
    if (typeof (values as Record<string, unknown>)[k] !== 'boolean') err(`${k}: not a switch`)
}

export const VALUE_CHECKS: Partial<Record<Item, ValueCheck>> = {
  colour: checkColour,
  fonts: checkFonts,
  lines: checkLines,
  shapes: checkShapes,
  photos: checkPhotos,
  motion: checkMotion,
  texture: checkTexture,
  layout: checkLayout,
  ornaments: checkOrnaments,
  icons: checkIcons,
  charts: checkCharts,
}

/** Languages option names must have: the interface languages; zh-TW is generated. */
export const ITEM_NAME_LANGS: readonly string[] = LANGS.filter((l) => l !== 'zh-TW')
