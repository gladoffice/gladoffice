// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import { sanitizeLayout } from '../layout/sanitize'
import {
  CHART_MARKERS,
  CHART_STYLE_RANGES,
  DECO_KINDS,
  ICON_LIBRARIES,
  ICON_WEIGHTS,
  NAV_STYLES,
  NEUTRAL_FILTERS,
  ORNAMENT_KINDS,
  STROKE_KINDS,
  STROKE_PARAMS,
  DESIGN_ITEMS,
  FORM_CONTROLS,
  SCHEME_ROLES,
  STYLE_ITEMS,
  TEXTURE_KINDS,
  type ArtboardDocument,
  type CanvasElement,
  type CellBorder,
  type ChartElement,
  type ImageElement,
  type ImageFilters,
  type MediaElement,
  type MusicTrim,
  type EmbedElement,
  type FormControlElement,
  type TableCell,
  type TableElement,
} from '../types'
import {
  cleanParagraphs,
  isFontFamilyName,
  isFontWeight,
  isPlainColor,
  sanitizeParagraphs,
} from '../text/runs'
import { validStretch } from '../utils/crop'
import { MAX_GROUP_DEPTH } from '../utils/group-depth'
import { isShapeId } from '../data/shapes'
import { NUMBER_STYLES } from '../text/list'
import { cleanVariation, isFontStretch } from '../text/axes'
import { safeLinkUrl } from '../utils/links'
import { SHADOW_ALIGNS } from '../utils/shadow'
import { THEME_SLOTS } from '../utils/theme'
import { TABLE_STYLES } from '../utils/table'
import { CHART_PALETTES, CHART_TYPES } from '../chart/data'
import { isViewBox } from '../utils/generated'
import { ELEMENT_ROLES, PAGE_ROLES, SECTION_KINDS } from '../roles'
import { isEasingId } from '../animation/easing'
import { KF_MAX_LENGTH } from '../animation/effects/keyframes'
import { refreshEmbed } from '../embed/embed'
import { model3dProblem, sanitizeModel3d } from '../model3d/glad'
import { sanitizeAudio, sanitizeCaptions, sanitizeMediaClip, validTime } from '../video/model'
import { isEffectSound } from '../sound/sounds'
import {
  GLAD_DOC_KINDS,
  GLAD_ELEMENT_TYPES,
  GLAD_EMBED_KINDS,
  GLAD_MEDIA_KINDS,
  GLAD_MEDIA_SRC,
  GLAD_MUSIC_SCORE,
  GLAD_SCHEMA_VERSION,
} from './glad-schema'

const ELEMENT_ROLE_SET = new Set<unknown>(ELEMENT_ROLES)
const DECO_SET = new Set<unknown>(DECO_KINDS)
const ORNAMENT_SET = new Set<unknown>(ORNAMENT_KINDS)
const STROKE_KIND_SET = new Set<unknown>(STROKE_KINDS)
const COMPOUNDS = new Set<unknown>(['dbl', 'thickThin', 'thinThick', 'tri'])
const PAGE_ROLE_SET = new Set<unknown>(PAGE_ROLES)
const SECTION_KIND_SET = new Set<unknown>(SECTION_KINDS)

/** .glad project files — plain JSON snapshots of the document model, schema 3. */

/** Serialize a document for saving: an unchanged document gives the same text (edits stamp
 * `updatedAt`, saving does not). */
export function serializeDoc(doc: ArtboardDocument): string {
  return JSON.stringify({ ...doc, schema: GLAD_SCHEMA_VERSION }, null, 0)
}

// the reader's gate, which the published JSON Schema is made from (glad-schema.ts)
const ELEMENT_TYPES = new Set<string>(GLAD_ELEMENT_TYPES)
const MEDIA_KINDS = new Set<unknown>(GLAD_MEDIA_KINDS)
const EMBED_KINDS = new Set<unknown>(GLAD_EMBED_KINDS)
const FORM_KINDS = new Set<unknown>(FORM_CONTROLS)

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isValidElement(el: unknown): boolean {
  return elementProblem(el) === null
}

/** What makes an element unreadable, in words for the person opening the file; null when it reads. */
function elementProblem(el: unknown, depth = 0): string | null {
  if (typeof el !== 'object' || el === null) return 'is not an object'
  const e = el as Record<string, unknown>
  if (typeof e.type !== 'string' || !ELEMENT_TYPES.has(e.type)) return 'has no known type'
  if (
    !isFiniteNumber(e.x) ||
    !isFiniteNumber(e.y) ||
    !isFiniteNumber(e.width) ||
    !isFiniteNumber(e.height)
  ) {
    return 'has no position or size'
  }
  if (e.type === 'group') {
    // deeper nesting is refused before anything recurses into it (a stack overflow)
    if (depth >= MAX_GROUP_DEPTH) return `nests groups more than ${MAX_GROUP_DEPTH} deep`
    if (!Array.isArray(e.children)) return 'has no children'
    for (const child of e.children) {
      const problem = elementProblem(child, depth + 1)
      if (problem) return `holds an element that ${problem}`
    }
    return null
  }
  if (e.type === 'table')
    return Array.isArray(e.columns) &&
      e.columns.length > 0 &&
      e.columns.every((w) => isFiniteNumber(w) && w > 0) &&
      Array.isArray(e.rows) &&
      e.rows.length > 0 &&
      e.rows.every((r) => isFiniteNumber((r as { height?: unknown })?.height))
      ? null
      : 'has no readable columns and rows'
  if (e.type === 'media') {
    if (!MEDIA_KINDS.has(e.kind)) return 'has no known kind'
    if (typeof e.src !== 'string' || !GLAD_MEDIA_SRC.test(e.src))
      return 'plays from outside the file; a design file carries its own video and audio and never loads a remote address'
    return typeof e.mimeType === 'string' ? null : 'has no media type'
  }
  if (e.type === 'embed') {
    if (!EMBED_KINDS.has(e.kind)) return 'has no known kind'
    return typeof e.code === 'string' ? null : 'has no embed code'
  }
  if (e.type === 'model3d') return model3dProblem(e)
  if (e.type === 'form')
    return FORM_KINDS.has(e.control) && typeof e.label === 'string'
      ? null
      : 'is not a known form control with a label'
  if (e.type === 'chart') {
    const c = e.chart as Record<string, unknown> | undefined
    return !!c &&
      typeof c === 'object' &&
      CHART_TYPE_SET.has(c.type as string) &&
      Array.isArray(c.categories) &&
      Array.isArray(c.series) &&
      c.series.length > 0
      ? null
      : 'has no readable chart data'
  }
  return null
}

/** Form settings and style values read from a .glad file, as for text and shapes. */
function sanitizeForm(el: FormControlElement) {
  for (const key of ['fieldName', 'value', 'placeholder'] as const)
    if (typeof el[key] !== 'string') el[key] = ''
  el.checked = el.checked === true
  if (!(isFiniteNumber(el.step) && el.step > 0)) el.step = 1
  el.options = Array.isArray(el.options) ? el.options.filter((s) => typeof s === 'string') : []
  if (!isFontWeight(el.fontWeight)) el.fontWeight = 400
  if (!isFontFamilyName(el.fontFamily)) el.fontFamily = 'Inter'
  if (!(isFiniteNumber(el.fontSize) && el.fontSize > 0)) el.fontSize = 16
  if (!isPlainColor(el.color)) el.color = '#1f232d'
  if (!isPlainColor(el.fill)) el.fill = '#ffffff'
  if (!isPlainColor(el.stroke)) el.stroke = '#8b909a'
  if (!(isFiniteNumber(el.strokeWidth) && el.strokeWidth >= 0)) el.strokeWidth = 1
  if (!(isFiniteNumber(el.radius) && el.radius >= 0)) el.radius = 4
}

/** background music's trim: five finite numbers, start before end within length, fades not negative */
function isMusicTrim(v: unknown): v is MusicTrim {
  const t = v as Record<string, unknown> | null
  if (!t || typeof t !== 'object') return false
  const { start, end, fadeIn, fadeOut, length } = t
  return (
    [start, end, fadeIn, fadeOut, length].every(isFiniteNumber) &&
    (start as number) >= 0 &&
    (start as number) < (end as number) &&
    (end as number) <= (length as number) &&
    (fadeIn as number) >= 0 &&
    (fadeOut as number) >= 0
  )
}

/** Keep a media element's options in shape; a poster must be a picture data URL. */
function sanitizeMedia(el: MediaElement) {
  if (
    el.poster !== undefined &&
    !(typeof el.poster === 'string' && /^data:image\/(png|jpeg|webp|gif);/i.test(el.poster))
  )
    delete el.poster
  if (el.loop !== undefined && el.loop !== true) delete el.loop
  if (el.volume !== undefined && !(isFiniteNumber(el.volume) && el.volume >= 0 && el.volume <= 1))
    delete el.volume
  if (el.duration !== undefined && !(isFiniteNumber(el.duration) && el.duration > 0))
    delete el.duration
  if (el.clip !== undefined) {
    const clip = sanitizeMediaClip(el.clip)
    if (clip) el.clip = clip
    else delete el.clip
  }
  const music = el.music as unknown
  if (music !== undefined) {
    const m = music as { piece?: unknown; name?: unknown; score?: unknown; trim?: unknown }
    if (!music || typeof music !== 'object' || typeof m.name !== 'string') delete el.music
    else
      el.music = {
        ...(typeof m.piece === 'string' ? { piece: m.piece } : {}),
        name: m.name,
        ...(typeof m.score === 'string' && GLAD_MUSIC_SCORE.test(m.score)
          ? { score: m.score }
          : {}),
        ...(isMusicTrim(m.trim)
          ? {
              trim: {
                start: m.trim.start,
                end: m.trim.end,
                fadeIn: m.trim.fadeIn,
                fadeOut: m.trim.fadeOut,
                length: m.trim.length,
              },
            }
          : {}),
      }
  }
}

/**
 * An embed's fields made again from its code, checked as the Embed dialog checks a pasted
 * one (docs/spec/editors.md, Embeds); a refused code leaves an empty placeholder.
 */
function sanitizeEmbed(el: EmbedElement) {
  if (refreshEmbed(el)) return
  el.code = ''
  el.host = ''
  delete el.src
  delete el.title
  delete el.aspect
}

const CHART_TYPE_SET = new Set<string>(CHART_TYPES)
const CHART_MARKER_SET = new Set<string>(CHART_MARKERS)
const ICON_LIBRARY_SET = new Set<string>(ICON_LIBRARIES)
const ICON_WEIGHT_SET = new Set<string>(ICON_WEIGHTS)
const inRange = (v: unknown, min: number, max: number): v is number =>
  isFiniteNumber(v) && v >= min && v <= max
const LEGENDS = new Set(['none', 'bottom', 'top', 'right', 'left'])
const GROUPINGS = new Set(['clustered', 'stacked', 'percent'])
const PALETTE_NAMES = new Set(Object.keys(CHART_PALETTES))

/** Keep a chart's data in shape: strings, finite numbers or null, colours, known options. */
function sanitizeChart(el: ChartElement) {
  const c = el.chart as unknown as Record<string, unknown>
  const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '')
  const color = (v: unknown) => (isPlainColor(v) ? v : undefined)
  const categories = (c.categories as unknown[]).slice(0, 1000).map((v) => str(v))
  const series = (c.series as unknown[]).slice(0, 255).flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return []
    const s = raw as Record<string, unknown>
    const values = categories.map((_, i) => {
      const v = Array.isArray(s.values) ? s.values[i] : null
      return isFiniteNumber(v) ? v : null
    })
    const out: ChartElement['chart']['series'][number] = { name: str(s.name), values }
    const own = color(s.color)
    if (own) out.color = own
    if (Array.isArray(s.pointColors))
      out.pointColors = categories.map((_, i) => color((s.pointColors as unknown[])[i]) ?? null)
    // a combo chart's series layout (docs/spec/editors.md, Charts)
    if (s.plot === 'column' || s.plot === 'line') out.plot = s.plot
    if (typeof s.secondary === 'boolean') out.secondary = s.secondary
    return [out]
  })
  const axis = c.axisTitles as Record<string, unknown> | undefined
  el.chart = {
    type: c.type as ChartElement['chart']['type'],
    ...(GROUPINGS.has(c.grouping as string)
      ? { grouping: c.grouping as ChartElement['chart']['grouping'] }
      : {}),
    categories,
    series: series.length ? series : [{ name: '', values: categories.map(() => null) }],
    ...(c.title ? { title: str(c.title) } : {}),
    legend: LEGENDS.has(c.legend as string)
      ? (c.legend as ChartElement['chart']['legend'])
      : 'bottom',
    ...(c.threeD === true ? { threeD: true } : {}),
    ...(c.dataLabels === true ? { dataLabels: true } : {}),
    ...(c.gridlines === true ? { gridlines: true } : {}),
    ...(axis && typeof axis === 'object' && (axis.category || axis.value)
      ? {
          axisTitles: {
            ...(axis.category ? { category: str(axis.category) } : {}),
            ...(axis.value ? { value: str(axis.value) } : {}),
          },
        }
      : {}),
    ...(PALETTE_NAMES.has(c.palette as string)
      ? { palette: c.palette as ChartElement['chart']['palette'] }
      : {}),
    ...(isFontFamilyName(c.fontFamily) ? { fontFamily: c.fontFamily } : {}),
    ...(color(c.background) ? { background: color(c.background) } : {}),
    ...(Number.isInteger(c.style) && (c.style as number) >= 1 && (c.style as number) <= 9
      ? { style: c.style as number }
      : {}),
    ...(color(c.color) ? { color: color(c.color) } : {}),
    // the style fields (docs/spec/editors.md, Charts › Style fields)
    ...(inRange(c.lineWidth, ...CHART_STYLE_RANGES.lineWidth) ? { lineWidth: c.lineWidth } : {}),
    ...(inRange(c.barRadius, ...CHART_STYLE_RANGES.barRadius) ? { barRadius: c.barRadius } : {}),
    ...(color(c.gridColor) ? { gridColor: color(c.gridColor) } : {}),
    ...(inRange(c.fontSize, ...CHART_STYLE_RANGES.fontSize) ? { fontSize: c.fontSize } : {}),
    ...(CHART_MARKER_SET.has(c.marker as string)
      ? { marker: c.marker as ChartElement['chart']['marker'] }
      : {}),
  }
}

const ROLES = new Set<string>(['title', 'subtitle', 'body', 'body2', 'heading', 'heading2'])
const KINDS = new Set<string>(GLAD_DOC_KINDS)
const EFFECTS = new Set([
  'fade',
  'fly-left',
  'fly-right',
  'fly-up',
  'fly-down',
  'zoom',
  'wipe',
  'typewriter',
  'count-up',
  'play',
  'pause',
  'stop',
  'pulse',
  'spin',
  'grow',
  'teeter',
  'disappear',
  'fade-out',
  'fly-out-down',
  'fly-out-up',
  'fly-out-left',
  'fly-out-right',
  'wipe-out',
  'zoom-out',
  'shrink-turn',
  'path',
  'scroll-parallax',
  // batch 1, part 1 (docs/spec/motion.md, 9.7)
  'rise',
  'scale-in',
  'drop',
  'squash-pop',
  'stop-motion',
  'stamp',
  'tape',
  'cutout-drop',
  'draw-on',
  'line-boil',
  'underline-draw',
  'highlighter',
  'route-draw',
  'float',
  'rotate-loop',
  'heartbeat',
  'sheen',
  'hover-lift',
  'hover-zoom',
  'hover-fill',
  'hover-underline',
  // the humour families (docs/spec/motion.md, 9.8)
  'window-drag',
  'popup-slam',
  'wordart-bounce',
  'caption-slam',
  'crash-zoom',
  'annotate',
  'tier-drop',
  'chat-pop',
  'danmaku',
  'deep-fry',
  'blink',
  'rainbow-cycle',
  'glitter',
  'stuck-progress',
  'hourglass',
  'fireworks',
  'cursor-trail',
  // masks and pictures, text and numbers, material reveals (docs/spec/motion.md, 9.9)
  'iris',
  'diagonal-wipe',
  'blinds',
  'torn-reveal',
  'focus-in',
  'colour-in',
  'ken-burns',
  'polaroid',
  'film-develop',
  'spotlight',
  'light-sweep',
  'text-rise',
  'text-blur',
  'text-pop',
  'track-in',
  'odometer',
  'flip-board',
  'decode',
  'chalk-write',
  'neon-on',
  'ink-roll',
  'brush-reveal',
  'hatch-in',
  'scribble-in',
  'ink-bleed',
  'plate-register',
  'layer-stack',
  'fold-up',
  'grid-slide',
  'grid-push',
  'parts-reveal',
  'fan-reveal',
  'blueprint-build',
  'glass-focus',
  'block-slam',
  // batch 2 (docs/spec/motion.md, 9.10)
  'chart-grow',
  'progress-fill',
  'bar-race',
  'card-flip',
  'confetti',
  'fall-loop',
  'twinkle',
  'breeze',
  'shape-morph',
  // batch 3, the app and material half (docs/spec/motion.md, 9.12)
  'tap-press',
  'infinite-zoom',
  'carve',
  'drip',
  'build-up',
  'mesh-drift',
  'film-burn',
  // batch 3, the scroll half (docs/spec/motion.md, 9.11)
  'scroll-scrub',
  'pin-scrub',
  'sticky-stack',
  'h-scroll',
  'fixed-backdrop',
  'scroll-theme',
  'scroll-fade',
  'scroll-value',
  'marquee',
  'hover-tilt',
  // the gallery effects (docs/spec/motion.md, 9.13)
  'radial-stagger',
  'ripple-ring',
  'quake',
  'needle-sweep',
  'neon-strike',
  'skew-settle',
  'deal',
  'explode',
  'callout-draw',
  'inscribe',
  'pendulum',
  'fire-flicker',
  'lamp-flicker',
  'letters-converge',
  'slider-reveal',
  'row-build',
  // batch 4 (docs/spec/motion.md, 9.14)
  'shader-bg',
  'turntable-3d',
  'axis-morph',
  'axis-lens',
  // the signature effects (docs/spec/motion.md, 9.17)
  'stitch',
  'weave',
  'pull-print',
  'cut-unfold',
  'fold-unfold',
  'tile-flip',
  'lead-light',
  'pattern-grow',
  'backlight',
  'halftone-develop',
  'dab-in',
  'spray-in',
  'pixel-resolve',
  'paint-fill',
  'key-block',
  'iso-build',
  'glitch-in',
  'crt-on',
  'smear-in',
  'stomp',
  'scroll-unroll',
  // gaps the flagship designers found (docs/spec/motion.md, 9.20)
  'blur-in',
  'wiggle',
  'shake',
  'glow-up',
  'keyframes',
])
const TRIGGERS = new Set(['auto', 'click', 'loop', 'hover', 'scroll'])
const SPLITS = new Set(['line', 'word', 'grapheme'])
const CAMERA_DIRECTIONS = new Set(['right', 'left', 'up', 'down'])
const CAMERA_MOVES = new Set(['drift', 'push-in', 'pull-out', 'depth-parallax'])
const TRANSITIONS = new Set([
  'fade',
  'push',
  'zoom',
  'wipe',
  'split',
  'circle',
  'cover',
  'uncover',
  'dissolve',
  'random',
  'morph',
  // batch 1 (docs/spec/motion.md, 9.7)
  'parallax-push',
  'brush-wipe',
  'plate-slide',
  'eraser-wipe',
  'grid-push',
  // the kitsch family's
  'checkerboard',
  'blinds-tr',
  'newsflash',
  // batch 2 (docs/spec/motion.md, 2.11)
  'zoom-through',
  'page-curl',
  'curtains',
  'ripple',
  'gallery',
  'conveyor',
  'cube',
  'press',
  'pop-up-page',
  'ink-wipe',
  'torn-paper',
  'seam',
  'shutter',
  'pixel-dissolve',
  'scroll-roll',
  'whip-pan',
  // batch 3 (docs/spec/motion.md, 9.12)
  'shared-axis',
  'container-transform',
  'fade-through',
  'film-burn',
])

/** an effect's malformed sound is dropped, the effect kept (docs/spec/sound-effects.md, Model) */
function dropBadSound(v: unknown) {
  const a = v as Record<string, unknown> | null
  if (typeof a === 'object' && a !== null && a.sound !== undefined && !isEffectSound(a.sound))
    delete a.sound
}

/** ms on the scene's clock an automatic step may start at (docs/spec/video.md, 1) */
const AT_MAX = 1_800_000

/** a malformed `at`, or one on a step that is not automatic, is dropped, the step kept */
function dropBadAt(v: unknown) {
  const a = v as Record<string, unknown> | null
  if (typeof a !== 'object' || a === null || a.at === undefined) return
  if (a.trigger !== 'auto' || !isFiniteNumber(a.at) || a.at < 0 || a.at > AT_MAX) delete a.at
}

/** an animation effect with its timing (`animation`, or one of `animations`) */
function validAnimation(v: unknown): boolean {
  dropBadSound(v)
  dropBadAt(v)
  const a = v as Record<string, unknown> | null
  return (
    typeof a === 'object' &&
    a !== null &&
    EFFECTS.has(a.effect as string) &&
    isFiniteNumber(a.duration) &&
    isFiniteNumber(a.delay) &&
    isFiniteNumber(a.order) &&
    TRIGGERS.has(a.trigger as string) &&
    // a motion path: path commands and numbers only
    (a.path === undefined ||
      (typeof a.path === 'string' &&
        a.path.length <= 4000 &&
        /^[MLCZmlcz0-9.,\s-]*$/.test(a.path))) &&
    (a.params === undefined || validParams(a.params)) &&
    (a.easing === undefined || (typeof a.easing === 'string' && isEasingId(a.easing))) &&
    (a.sync === undefined || (typeof a.sync === 'string' && a.sync.length <= 200)) &&
    (a.split === undefined || SPLITS.has(a.split as string))
  )
}

/**
 * an effect's parameters: a few names with plain values (docs/spec/motion.md, 1.9); a
 * string up to 200 characters, the keyframes effect's `kf` up to KF_MAX_LENGTH
 * (docs/spec/video.md, 5, Length)
 */
function validParams(v: unknown): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const entries = Object.entries(v)
  return (
    entries.length <= 16 &&
    entries.every(
      ([k, x]) =>
        k.length <= 40 &&
        (isFiniteNumber(x) ||
          typeof x === 'boolean' ||
          (typeof x === 'string' && x.length <= (k === 'kf' ? KF_MAX_LENGTH : 200))),
    )
  )
}

/** a depth from −1 (far) to 1 (near), or null (fixed) */
const validDepth = (v: unknown) => v === null || (isFiniteNumber(v) && v >= -1 && v <= 1)

/** a page camera (docs/spec/motion.md, 5.1) */
function validCamera(v: unknown): boolean {
  const c = v as Record<string, unknown> | null
  return (
    typeof c === 'object' &&
    c !== null &&
    CAMERA_MOVES.has(c.move as string) &&
    (c.amount === undefined || (isFiniteNumber(c.amount) && c.amount >= 0 && c.amount <= 0.1)) &&
    (c.duration === undefined ||
      (isFiniteNumber(c.duration) && c.duration >= 0 && c.duration <= 120000)) &&
    (c.direction === undefined || CAMERA_DIRECTIONS.has(c.direction as string))
  )
}

/** the document's motion record: its seed and what auto-animate chose */
function sanitizeMotion(raw: Record<string, unknown>) {
  const m = raw.motion as Record<string, unknown> | undefined
  if (m === undefined) return
  if (typeof m !== 'object' || m === null || Array.isArray(m)) {
    delete raw.motion
    return
  }
  const clean: Record<string, unknown> = {}
  if (typeof m.seed === 'string' && m.seed.length <= 200) clean.seed = m.seed
  if (typeof m.family === 'string' && m.family.length <= 100) clean.family = m.family
  if (Array.isArray(m.palette) && m.palette.every((x) => typeof x === 'string'))
    clean.palette = m.palette.slice(0, 16)
  if (isFiniteNumber(m.version)) clean.version = m.version
  // a website's or app's motion policy (docs/spec/motion.md, 9.27)
  if (
    m.policy === 'never' ||
    m.policy === 'hover-only' ||
    m.policy === 'system' ||
    m.policy === 'always'
  )
    clean.policy = m.policy
  if (Object.keys(clean).length) raw.motion = clean
  else delete raw.motion
}
const VERTICAL_ALIGN = new Set(['top', 'middle', 'bottom'])
/** a shape path: SVG path commands and numbers only, and not too long */
const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]{1,20000}$/

/** a gradient of plain colours */
function validGradient(v: unknown): boolean {
  const g = v as Record<string, unknown> | null
  return (
    !!g &&
    typeof g === 'object' &&
    (g.type === 'linear' || g.type === 'radial') &&
    isFiniteNumber(g.angle) &&
    Array.isArray(g.stops) &&
    g.stops.length >= 2 &&
    (g.stops as Record<string, unknown>[]).every(
      (st) => !!st && isPlainColor(st.color) && isFiniteNumber(st.offset),
    )
  )
}

/** a fill: a plain colour or a gradient of them */
const validFill = (v: unknown) => isPlainColor(v) || validGradient(v)

const BORDER_SIDES = ['top', 'right', 'bottom', 'left'] as const

/** A table's cells, repaired rather than rejected: bad values go, a short row is filled. */
const TABLE_STYLE_IDS = new Set(Object.keys(TABLE_STYLES))

/** a connector from a file: its kind, flags and glued ends, nothing else */
function validConnector(c: unknown): boolean {
  if (!c || typeof c !== 'object') return false
  const o = c as Record<string, unknown>
  const end = (e: unknown) => {
    if (e === undefined) return true
    const v = e as { id?: unknown; site?: unknown } | null
    return (
      !!v &&
      typeof v.id === 'string' &&
      Number.isInteger(v.site) &&
      (v.site as number) >= 0 &&
      (v.site as number) < 64
    )
  }
  const flag = (v: unknown) => v === undefined || typeof v === 'boolean'
  return (
    ['straight', 'elbow', 'curved'].includes(o.kind as string) &&
    flag(o.vertical) &&
    flag(o.flipH) &&
    flag(o.flipV) &&
    end(o.start) &&
    end(o.end)
  )
}

function sanitizeTable(t: TableElement) {
  if (!isFiniteNumber(t.padding) || t.padding < 0) t.padding = 10
  if (!isPlainColor(t.borderColor)) t.borderColor = '#9aa1ad'
  if (!isFiniteNumber(t.borderWidth) || t.borderWidth < 0) t.borderWidth = 1
  const look = t.look as Partial<TableElement['look'] & object> | undefined
  if (look !== undefined) {
    if (look && typeof look === 'object' && TABLE_STYLE_IDS.has(look.style as string))
      t.look = { style: look.style!, header: look.header === true, banded: look.banded === true }
    else delete t.look
  }
  if (t.rtl !== undefined && t.rtl !== true) delete t.rtl
  const cols = t.columns.length
  for (const row of t.rows) {
    const raw = Array.isArray(row.cells) ? (row.cells as unknown[]) : []
    row.cells = Array.from({ length: cols }, (_, i) => {
      const c = raw[i] as Record<string, unknown> | undefined
      const cell: TableCell = { text: typeof c?.text === 'string' ? c.text : '' }
      if (!c || typeof c !== 'object') return cell
      // a cell keeps its runs' formatting as written: it has no element to lift it to
      if (c.paragraphs !== undefined) {
        const paragraphs = cleanParagraphs(c.paragraphs, cell.text)
        if (paragraphs) cell.paragraphs = paragraphs
      }
      if (validFill(c.fill)) cell.fill = c.fill as TableCell['fill']
      if (VERTICAL_ALIGN.has(c.verticalAlign as string))
        cell.verticalAlign = c.verticalAlign as TableCell['verticalAlign']
      for (const k of ['colSpan', 'rowSpan'] as const)
        if (Number.isInteger(c[k]) && (c[k] as number) > 1) cell[k] = c[k] as number
      if (c.merged === true) cell.merged = true
      const borders = c.borders as TableCell['borders']
      if (borders && typeof borders === 'object')
        for (const side of [...BORDER_SIDES, 'tlToBr'] as const) {
          const b = borders[side]
          if (
            b &&
            typeof b.color === 'string' &&
            isPlainColor(b.color) &&
            isFiniteNumber(b.width) &&
            b.width >= 0
          ) {
            const border: CellBorder = { color: b.color, width: b.width }
            if (
              typeof b.strokeDash?.preset === 'string' &&
              Array.isArray(b.strokeDash.values) &&
              b.strokeDash.values.every((v) => isFiniteNumber(v) && v >= 0)
            )
              border.strokeDash = { preset: b.strokeDash.preset, values: b.strokeDash.values }
            ;(cell.borders ??= {})[side] = border
          }
        }
      return cell
    })
  }
}

/** a page link's transition (docs/spec/motion.md, 9.20): a known one, its time and options */
function validLinkTransition(link: Record<string, unknown>): boolean {
  const tr = link.transition as Record<string, unknown> | null
  return (
    typeof link.page === 'string' &&
    typeof tr === 'object' &&
    tr !== null &&
    TRANSITIONS.has(tr.effect as string) &&
    (tr.duration === undefined || (isFiniteNumber(tr.duration) && tr.duration > 0)) &&
    (tr.params === undefined || validParams(tr.params))
  )
}

/** Optional fields (links, animations, long pages, text runs) are dropped when malformed or unsafe,
 * so a hand-edited or hostile file still opens but cannot smuggle in a script link. */
const validTile = (v: unknown): boolean => {
  const t = v as Record<string, unknown> | null
  return !!t && [t.width, t.height].every((n) => isFiniteNumber(n) && n >= 1 && n <= 50000)
}

/** a background picture: an embedded image, stretched or tiled */
/** a procedural texture's settings (docs/spec/editors.md, Shades and procedural textures) */
function validTexture(v: unknown): boolean {
  const t = v as Record<string, unknown> | null
  const within = (x: unknown, lo: number, hi: number) => isFiniteNumber(x) && x >= lo && x <= hi
  return (
    !!t &&
    (TEXTURE_KINDS as readonly unknown[]).includes(t.kind) &&
    Number.isInteger(t.seed) &&
    within(t.seed, 0, 9999) &&
    within(t.scale, 0.25, 4) &&
    within(t.contrast, 0, 1) &&
    within(t.opacity, 0, 1) &&
    (t.blend === 'normal' || t.blend === 'multiply' || t.blend === 'overlay') &&
    typeof t.base === 'string' &&
    (t.base === 'transparent' || isPlainColor(t.base)) &&
    (t.colors === undefined ||
      (Array.isArray(t.colors) && t.colors.length === 2 && t.colors.every(isPlainColor)))
  )
}

function validBackgroundImage(v: unknown): boolean {
  const b = v as Record<string, unknown> | null
  // a texture's settings that do not read are dropped; the picture stays
  if (b && b.texture !== undefined && !validTexture(b.texture)) delete b.texture
  return (
    !!b &&
    typeof b.src === 'string' &&
    /^data:image\/(png|jpeg|webp|gif|svg\+xml|bmp);/i.test(b.src) &&
    (b.mode === 'stretch' || b.mode === 'tile') &&
    (b.tile === undefined || validTile(b.tile)) &&
    (b.transparency === undefined ||
      (isFiniteNumber(b.transparency) && b.transparency >= 0 && b.transparency <= 1))
  )
}

/** a picture from the document itself, a same-origin path, or an empty frame; never remote */
const IMAGE_SRC = /^(data:image\/[a-z0-9.+-]+[;,]|blob:|\/(?![/\\])|$)/i
const HERE = 'https://gladoffice.invalid'

function safeImageSrc(src: unknown): boolean {
  if (typeof src !== 'string' || !IMAGE_SRC.test(src)) return false
  // the URL parser drops tabs and newlines, so `/\t/host` would name another host
  if (/\p{Cc}/u.test(src)) return false
  return !src.startsWith('/') || new URL(src, HERE).origin === HERE
}

const FILTER_KEYS = Object.keys(NEUTRAL_FILTERS) as (keyof ImageFilters)[]

/** a picture's filters: each a finite number, else neutral */
function sanitizeFilters(el: ImageElement) {
  const raw = (el.filters ?? {}) as unknown as Record<string, unknown>
  const clean = { ...NEUTRAL_FILTERS }
  if (typeof raw === 'object')
    for (const k of FILTER_KEYS) if (isFiniteNumber(raw[k])) clean[k] = raw[k]
  el.filters = clean
}

/**
 * Numbers that renderers write into markup are finite numbers (a bad one takes its
 * default), and colours are plain colours (a required one takes its default, an
 * optional one goes); a picture never loads from another site.
 */
function sanitizeBasics(el: CanvasElement) {
  const e = el as unknown as Record<string, unknown>
  // auto layout and breakpoints (docs/spec/auto-layout.md)
  sanitizeLayout(e, el.type === 'group' ? 'group' : 'element')
  if (!isFiniteNumber(e.rotation)) e.rotation = 0
  if (!(isFiniteNumber(e.opacity) && e.opacity >= 0 && e.opacity <= 1)) e.opacity = 1
  if (el.type === 'line') {
    if (!(isFiniteNumber(el.strokeWidth) && el.strokeWidth >= 0)) el.strokeWidth = 3
    if (!isPlainColor(el.stroke)) el.stroke = '#1f232d'
  } else if (el.type === 'shape') {
    if (!(isFiniteNumber(el.strokeWidth) && el.strokeWidth >= 0)) el.strokeWidth = 0
    if (el.stroke !== undefined && !isPlainColor(el.stroke)) delete el.stroke
    if (!validFill(el.fill)) el.fill = 'transparent'
  } else if (e.strokeWidth !== undefined && !(isFiniteNumber(e.strokeWidth) && e.strokeWidth >= 0))
    delete e.strokeWidth
  if (el.type === 'image') {
    if (!safeImageSrc(el.src)) el.src = ''
    sanitizeFilters(el)
    const g = el.generated as unknown as Record<string, unknown> | undefined
    if (
      g !== undefined &&
      !(g && isPlainColor(g.color) && (g.kind !== 'qr' || isPlainColor(g.background)))
    )
      delete el.generated
    else if (g?.kind === 'icon') {
      // what reaches the icon's SVG: known words, a colour, four numbers
      if (g.library !== undefined && !ICON_LIBRARY_SET.has(g.library as string)) delete g.library
      if (g.weight !== undefined && !ICON_WEIGHT_SET.has(g.weight as string)) delete g.weight
      if (g.accent !== undefined && !isPlainColor(g.accent)) delete g.accent
      if (g.viewBox !== undefined && !isViewBox(g.viewBox)) delete g.viewBox
    }
  }
  // text that reaches markup: a weight is a number, a family a plain name
  if (el.type === 'text' || el.type === 'table') {
    if (!isFontWeight(el.fontWeight)) el.fontWeight = 400
    if (!isFontFamilyName(el.fontFamily)) el.fontFamily = 'Inter'
    if (!isPlainColor(el.color)) el.color = '#000000'
  }
  for (const k of ['backgroundColor', 'strokeColor', 'borderColor'])
    if (e[k] !== undefined && !isPlainColor(e[k])) delete e[k]
  if (e.shadow !== undefined && !validShadow(e.shadow)) delete e.shadow
  // what the canvas writes into a style attribute: known words and finite numbers
  if (el.type === 'text' || el.type === 'table') {
    if (!ALIGNS.has(el.align)) el.align = 'left'
    if (!(isFiniteNumber(el.fontSize) && el.fontSize > 0)) el.fontSize = 24
    if (!isFiniteNumber(el.lineHeight)) el.lineHeight = 1.25
    if (!isFiniteNumber(el.letterSpacing)) el.letterSpacing = 0
  }
  if (el.type === 'text' && el.textTransform !== undefined && !TRANSFORMS.has(el.textTransform))
    delete el.textTransform
  // a width and axes reach a style attribute: numbers in range, four-letter tags
  if (el.type === 'text') {
    if (el.fontStretch !== undefined && !isFontStretch(el.fontStretch)) delete el.fontStretch
    const variation = el.fontVariation === undefined ? undefined : cleanVariation(el.fontVariation)
    if (variation) el.fontVariation = variation
    else delete el.fontVariation
  }
  if (el.type === 'image') {
    if (!(el.radius === 'circle' || (isFiniteNumber(el.radius) && el.radius >= 0))) el.radius = 0
    // a mask is a shape of the library, or nothing (utils/mask.ts)
    if (e.mask !== undefined && !isShapeId(e.mask)) delete e.mask
    // a library picture's file name, or nothing (editors.md, Library pictures)
    for (const key of ['picture', 'pictureOrigin'])
      if (e[key] !== undefined && !(typeof e[key] === 'string' && PICTURE_NAME.test(e[key])))
        delete e[key]
    if (!isFiniteNumber(el.cropX)) el.cropX = 0.5
    if (!isFiniteNumber(el.cropY)) el.cropY = 0.5
    if (!(isFiniteNumber(el.cropScale) && el.cropScale > 0)) el.cropScale = 1
  }
}

const ALIGNS = new Set<string>(['left', 'center', 'right', 'justify'])
/** a template library picture's file name (packages/templates/scripts/assets-core.mjs) */
const PICTURE_NAME = /^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$/
const TRANSFORMS = new Set<string>(['none', 'uppercase', 'lowercase', 'capitalize'])

/** a shadow of finite numbers in a plain colour */
/** a property name in an element's `custom` list */
const PROPERTY = /^[a-zA-Z]{1,32}$/

/** an element's or a page's custom list: distinct property names, or none */
function sanitizeCustom(target: { custom?: string[] }) {
  if (target.custom === undefined) return
  const names = Array.isArray(target.custom)
    ? [...new Set(target.custom.filter((n) => typeof n === 'string' && PROPERTY.test(n)))]
    : []
  if (names.length) target.custom = names.slice(0, 64)
  else delete target.custom
}

/** a drawn line's parameters: all five, each 0–1 */
function validStrokeParams(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false
  const p = v as Record<string, unknown>
  return STROKE_PARAMS.every((k) => isFiniteNumber(p[k]) && p[k] >= 0 && p[k] <= 1)
}

function validShadow(v: unknown): boolean {
  const s = v as Record<string, unknown> | null
  return !!s && isPlainColor(s.color) && [s.x, s.y, s.blur].every(isFiniteNumber)
}

/** Set as Default Shape: what a new shape takes, each field well-formed, or none */
function validDefaultShape(v: unknown): boolean {
  const d = v as Record<string, unknown> | null
  return (
    !!d &&
    typeof d === 'object' &&
    (d.fill === undefined || validFill(d.fill)) &&
    (d.stroke === undefined || isPlainColor(d.stroke)) &&
    (d.strokeWidth === undefined || (isFiniteNumber(d.strokeWidth) && d.strokeWidth >= 0)) &&
    (d.strokeStyle === undefined ||
      ['solid', 'dashed', 'dotted', 'dash-dot'].includes(d.strokeStyle as string)) &&
    (d.shadow === undefined || validShadow(d.shadow))
  )
}

function sanitizeExtras(doc: ArtboardDocument) {
  const raw = doc as unknown as Record<string, unknown>
  if (raw.kind !== undefined && !KINDS.has(raw.kind as string)) delete raw.kind
  // a video's audio clips (docs/spec/video.md, 1): the well-formed ones, at most 64
  if (raw.audio !== undefined) {
    const audio = sanitizeAudio(raw.audio)
    if (audio) raw.audio = audio
    else delete raw.audio
  }
  // a video's captions (docs/spec/video.md, 10): the well-formed cues, sorted, fitted
  if (raw.captions !== undefined) {
    const captions = sanitizeCaptions(raw.captions)
    if (captions) raw.captions = captions
    else delete raw.captions
  }
  if (raw.template !== undefined && (typeof raw.template !== 'string' || !raw.template))
    delete raw.template
  sanitizeMotion(raw)
  if (raw.defaultShape !== undefined) {
    if (!validDefaultShape(raw.defaultShape)) delete raw.defaultShape
    else
      raw.defaultShape = Object.fromEntries(
        Object.entries(raw.defaultShape as object).filter(([key]) =>
          ['fill', 'stroke', 'strokeWidth', 'strokeStyle', 'shadow'].includes(key),
        ),
      )
  }
  if (raw.ramps !== undefined) {
    const ramps = Array.isArray(raw.ramps)
      ? (raw.ramps as Record<string, unknown>[]).filter(
          (r) =>
            !!r &&
            isPlainColor(r.base) &&
            Array.isArray(r.colors) &&
            r.colors.length >= 5 &&
            r.colors.length <= 9 &&
            r.colors.every(isPlainColor),
        )
      : []
    if (ramps.length) raw.ramps = ramps.slice(-8).map((r) => ({ base: r.base, colors: r.colors }))
    else delete raw.ramps
  }
  // both colour schemes (docs/spec/editors.md, Light and dark colours): every role in both
  // sets as #rrggbb, or none
  if (raw.colorScheme !== undefined) {
    const cs = raw.colorScheme as Record<string, unknown> | null
    const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
    const set = (v: unknown) =>
      !!v &&
      typeof v === 'object' &&
      SCHEME_ROLES.every((r) => hex((v as Record<string, unknown>)[r]))
    const pick = (v: unknown) =>
      Object.fromEntries(
        SCHEME_ROLES.map((r) => [r, ((v as Record<string, string>)[r] ?? '').toLowerCase()]),
      )
    // the other set's colours written out: only #rrggbb pairs under page, element and kind
    const obj = (v: unknown): v is Record<string, unknown> =>
      !!v && typeof v === 'object' && !Array.isArray(v)
    const map = (v: unknown) => {
      if (!obj(v)) return null
      const out: Record<string, Record<string, Record<string, Record<string, string>>>> = {}
      for (const [page, els] of Object.entries(v)) {
        if (!obj(els)) continue
        for (const [id, kinds] of Object.entries(els)) {
          if (!obj(kinds)) continue
          for (const kind of ['text', 'fill', 'panel']) {
            const pairs = kinds[kind]
            if (!obj(pairs)) continue
            for (const [from, to] of Object.entries(pairs))
              if (hex(from) && hex(to))
                (((out[page] ??= {})[id] ??= {})[kind] ??= {})[from.toLowerCase()] = (
                  to as string
                ).toLowerCase()
          }
        }
      }
      return Object.keys(out).length ? out : null
    }
    if (!cs || !set(cs.light) || !set(cs.dark)) delete raw.colorScheme
    else {
      const written = map(cs.map)
      raw.colorScheme = {
        light: pick(cs.light),
        dark: pick(cs.dark),
        ...(cs.shown === 'dark' ? { shown: 'dark' } : {}),
        ...(written ? { map: written } : {}),
      }
    }
  }
  if (raw.guides !== undefined) {
    const guides = Array.isArray(raw.guides)
      ? (raw.guides as Record<string, unknown>[]).filter(
          (g) => !!g && (g.orient === 'v' || g.orient === 'h') && isFiniteNumber(g.pos),
        )
      : []
    if (guides.length) raw.guides = guides
    else delete raw.guides
  }
  if (raw.layouts !== undefined) {
    const layouts = Array.isArray(raw.layouts) ? (raw.layouts as unknown[]) : []
    const clean = layouts.flatMap((l) => {
      const r = l as Record<string, unknown> | null
      if (
        !r ||
        typeof r.id !== 'string' ||
        typeof r.name !== 'string' ||
        !Array.isArray(r.placeholders)
      )
        return []
      const placeholders = (r.placeholders as Record<string, unknown>[])
        .filter(
          (ph) =>
            ph &&
            ROLES.has(ph.role as string) &&
            ['x', 'y', 'width', 'height', 'fontSize'].every((k) => isFiniteNumber(ph[k])),
        )
        .map(({ fontWeight, ...ph }) => (isFontWeight(fontWeight) ? { ...ph, fontWeight } : ph))
      return [{ ...r, placeholders }]
    })
    if (clean.length) raw.layouts = clean
    else delete raw.layouts
  }
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      sanitizeBasics(el)
      const link = el.link as Record<string, unknown> | undefined
      if (link !== undefined) {
        const ok =
          typeof link === 'object' &&
          link !== null &&
          (typeof link.page === 'string' || safeLinkUrl(link.url) !== null)
        if (!ok) delete el.link
        else {
          // a link to an element of the page (docs/spec/motion.md, 9.11)
          if (link.element !== undefined && typeof link.element !== 'string') delete link.element
          // the arrival the link carries (9.18): a page link's, well formed, else dropped
          if (link.transition !== undefined && !validLinkTransition(link)) delete link.transition
        }
      }
      if (el.animation !== undefined && !validAnimation(el.animation)) delete el.animation
      if (el.depth !== undefined && !validDepth(el.depth)) delete el.depth
      // when it shows in a video (docs/spec/video.md, 1); every kind keeps it
      if (el.time !== undefined && !validTime(el.time)) delete el.time
      // what the element is for: a listed role, and a band only on a section
      if (el.role !== undefined && !ELEMENT_ROLE_SET.has(el.role)) delete el.role
      if (el.section !== undefined && !(el.role === 'section' && SECTION_KIND_SET.has(el.section)))
        delete el.section
      // a visual style's marks: a decoration kind (never with a role), the user's own properties
      if (el.deco !== undefined && (!DECO_SET.has(el.deco) || el.role !== undefined)) delete el.deco
      if (
        el.ornamentKind !== undefined &&
        !(el.deco === 'ornament' && ORNAMENT_SET.has(el.ornamentKind))
      )
        delete el.ornamentKind
      sanitizeCustom(el)
      if (el.type === 'shape' || el.type === 'line') {
        if (el.strokeCompound !== undefined && !COMPOUNDS.has(el.strokeCompound))
          delete el.strokeCompound
        if (el.strokeKind !== undefined && !STROKE_KIND_SET.has(el.strokeKind)) delete el.strokeKind
        if (el.strokeParams !== undefined && !validStrokeParams(el.strokeParams))
          delete el.strokeParams
      }
      if (el.animations !== undefined) {
        const more = Array.isArray(el.animations) ? el.animations.filter(validAnimation) : []
        if (more.length) el.animations = more
        else delete el.animations
      }
      if (el.type === 'text') {
        sanitizeParagraphs(el)
        if (
          el.bulletChar !== undefined &&
          !(typeof el.bulletChar === 'string' && [...el.bulletChar].length === 1)
        )
          delete el.bulletChar
        if (el.bulletColor !== undefined && !isPlainColor(el.bulletColor)) delete el.bulletColor
        if (
          el.bulletSize !== undefined &&
          !(isFiniteNumber(el.bulletSize) && el.bulletSize >= 25 && el.bulletSize <= 400)
        )
          delete el.bulletSize
        if (el.numberStyle !== undefined && !NUMBER_STYLES.includes(el.numberStyle))
          delete el.numberStyle
        if (
          el.numberStart !== undefined &&
          !(Number.isInteger(el.numberStart) && el.numberStart >= 1 && el.numberStart <= 32767)
        )
          delete el.numberStart
        if (el.vertical !== undefined && !['vert', 'vert270', 'stacked'].includes(el.vertical))
          delete el.vertical
        if (
          el.columns !== undefined &&
          !(Number.isInteger(el.columns) && el.columns >= 1 && el.columns <= 16)
        )
          delete el.columns
        if (
          el.columnGap !== undefined &&
          !(isFiniteNumber(el.columnGap) && el.columnGap >= 0 && el.columnGap <= 2000)
        )
          delete el.columnGap
        if (el.verticalAlign !== undefined && !VERTICAL_ALIGN.has(el.verticalAlign))
          delete el.verticalAlign
        // a nav link's state (docs/spec/motion.md, 9.30): its colour goes into CSS
        const nav = el.navState as unknown as Record<string, unknown> | undefined
        if (
          nav !== undefined &&
          !(
            nav &&
            typeof nav === 'object' &&
            (NAV_STYLES as readonly unknown[]).includes(nav.style) &&
            (nav.active === undefined || typeof nav.active === 'boolean') &&
            (nav.color === undefined || isPlainColor(nav.color))
          )
        )
          delete el.navState
        // shrink text on overflow and its cached scale
        if (el.autofit !== undefined && el.autofit !== 'shrink') delete el.autofit
        if (
          el.fontScale !== undefined &&
          !(isFiniteNumber(el.fontScale) && el.fontScale > 0 && el.fontScale <= 1)
        )
          delete el.fontScale
        if (
          el.lnSpcReduction !== undefined &&
          !(isFiniteNumber(el.lnSpcReduction) && el.lnSpcReduction >= 0 && el.lnSpcReduction < 1)
        )
          delete el.lnSpcReduction
        const warp = el.warp as unknown as Record<string, unknown> | undefined
        if (
          warp !== undefined &&
          !(
            warp &&
            typeof warp.preset === 'string' &&
            /^text[A-Za-z0-9]{1,40}$/.test(warp.preset) &&
            (warp.adj === undefined ||
              (typeof warp.adj === 'object' &&
                warp.adj !== null &&
                Object.values(warp.adj).every(isFiniteNumber)))
          )
        )
          delete el.warp
        // internal margins and Wrap text in shape
        const ins = el.insets as unknown as Record<string, unknown> | undefined
        if (
          ins !== undefined &&
          !(
            ins &&
            ['l', 't', 'r', 'b'].every(
              (k) => isFiniteNumber(ins[k]) && ins[k] >= 0 && ins[k] <= 2000,
            )
          )
        )
          delete el.insets
        if (el.wrap !== undefined && typeof el.wrap !== 'boolean') delete el.wrap
        if (el.field !== undefined && el.field !== 'slide-number' && el.field !== 'date')
          delete el.field
        if (
          el.fieldType !== undefined &&
          !(typeof el.fieldType === 'string' && /^datetime(?:[1-9]|1[0-3])$/.test(el.fieldType))
        )
          delete el.fieldType
        if (el.footer !== undefined && !['date', 'text', 'number'].includes(el.footer))
          delete el.footer
        if (el.placeholder !== undefined && !ROLES.has(el.placeholder)) delete el.placeholder
        if (el.baseline !== undefined && !['none', 'super', 'sub'].includes(el.baseline))
          delete el.baseline
      }
      if (el.type === 'table') sanitizeTable(el)
      if (el.type === 'chart') sanitizeChart(el)
      if (el.type === 'media') sanitizeMedia(el)
      if (el.type === 'embed') sanitizeEmbed(el)
      if (el.type === 'model3d') sanitizeModel3d(el)
      if (el.type === 'form') sanitizeForm(el)
      const e = el as unknown as Record<string, unknown>
      if (e.master !== undefined && typeof e.master !== 'boolean') delete e.master
      // a shadow's inner and perspective parts: well-formed or gone
      const sh = e.shadow as Record<string, unknown> | undefined
      if (sh && typeof sh === 'object') {
        if (sh.inner !== undefined && typeof sh.inner !== 'boolean') delete sh.inner
        for (const [k, max] of [
          ['sx', 10],
          ['sy', 10],
          ['kx', 89],
          ['ky', 89],
        ] as const)
          if (sh[k] !== undefined && !(isFiniteNumber(sh[k]) && Math.abs(sh[k]) <= max))
            delete sh[k]
        if (sh.align !== undefined && !(SHADOW_ALIGNS as readonly unknown[]).includes(sh.align))
          delete sh.align
      }
      // glow, soft edges and reflection: well-formed or gone
      const g = e.glow as Record<string, unknown> | undefined
      if (
        g !== undefined &&
        !(
          g &&
          typeof g.color === 'string' &&
          isPlainColor(g.color) &&
          isFiniteNumber(g.size) &&
          g.size > 0 &&
          g.size <= 500
        )
      )
        delete e.glow
      if (
        e.softEdge !== undefined &&
        !(isFiniteNumber(e.softEdge) && e.softEdge > 0 && e.softEdge <= 500)
      )
        delete e.softEdge
      const r = e.reflection as Record<string, unknown> | undefined
      if (
        r !== undefined &&
        !(
          r &&
          [r.size, r.transparency].every((n) => isFiniteNumber(n) && n >= 0 && n <= 1) &&
          isFiniteNumber(r.distance) &&
          r.distance >= 0 &&
          r.distance <= 2000
        )
      )
        delete e.reflection
      if (el.type === 'image' && el.stretch !== undefined && !validStretch(el.stretch))
        delete el.stretch
      if (el.type === 'shape') {
        if (el.path !== undefined && !(typeof el.path === 'string' && PATH.test(el.path)))
          delete el.path
        if (el.fillRule !== undefined && el.fillRule !== 'evenodd') delete el.fillRule
        if (el.ink !== undefined && el.ink !== true) delete el.ink
        if (el.fillImage !== undefined && !validBackgroundImage(el.fillImage)) delete el.fillImage
        // a pattern fill: a preset in two colours; a bevel: its size and preset
        const pf = el.fillPattern as unknown as Record<string, unknown> | undefined
        if (
          pf !== undefined &&
          !(
            pf &&
            typeof pf.preset === 'string' &&
            /^[a-zA-Z0-9]{2,16}$/.test(pf.preset) &&
            typeof pf.fg === 'string' &&
            isPlainColor(pf.fg) &&
            typeof pf.bg === 'string' &&
            isPlainColor(pf.bg)
          )
        )
          delete el.fillPattern
        const bv = el.bevel as unknown as Record<string, unknown> | undefined
        if (
          bv !== undefined &&
          !(
            bv &&
            isFiniteNumber(bv.width) &&
            bv.width >= 0 &&
            bv.width <= 2000 &&
            isFiniteNumber(bv.height) &&
            bv.height >= 0 &&
            bv.height <= 2000 &&
            typeof bv.preset === 'string' &&
            /^[a-zA-Z]{1,16}$/.test(bv.preset)
          )
        )
          delete el.bevel
        // the outline's gradient, cap, join and compound type
        if (el.strokeGradient !== undefined && !validGradient(el.strokeGradient))
          delete el.strokeGradient
        if (el.strokeCap !== undefined && !['flat', 'round', 'square'].includes(el.strokeCap))
          delete el.strokeCap
        if (el.strokeJoin !== undefined && !['round', 'bevel', 'miter'].includes(el.strokeJoin))
          delete el.strokeJoin
      }
      if (el.type === 'line' && el.connector !== undefined && !validConnector(el.connector))
        delete el.connector
      if (el.type === 'group') visit(el.children)
    }
  }
  // the design items: item → option id and the data version, or none (docs/spec/
  // template-semantics.md, Visual styles)
  if (raw.design !== undefined) {
    const de = raw.design as Record<string, unknown> | null
    const items = de?.items as Record<string, unknown> | undefined
    const ok =
      !!de &&
      !!items &&
      typeof items === 'object' &&
      !Array.isArray(items) &&
      Object.entries(items).every(
        ([k, v]) => (DESIGN_ITEMS as readonly string[]).includes(k) && typeof v === 'string',
      ) &&
      isFiniteNumber(de.version) &&
      (de.photoColour === undefined || de.photoColour === true)
    if (!ok) delete raw.design
  }
  // options imported from a DESIGN.md travel with their values; a malformed record is dropped
  const imported = (raw.design as Record<string, unknown> | undefined)?.imported
  if (imported !== undefined) {
    const ok =
      !!imported &&
      typeof imported === 'object' &&
      !Array.isArray(imported) &&
      Object.entries(imported).every(
        ([k, v]) =>
          ['colour', 'fonts', 'shapes'].includes(k) &&
          !!v &&
          typeof (v as { id?: unknown }).id === 'string' &&
          typeof (v as { values?: unknown }).values === 'object' &&
          (v as { values?: unknown }).values !== null,
      )
    if (!ok) delete (raw.design as Record<string, unknown>).imported
  }
  // an older file's whole style becomes its design items (texture, ornaments and layout
  // are no longer items); a malformed one is only dropped
  if (raw.style !== undefined) {
    const st = raw.style as Record<string, unknown> | null
    const items = st?.items as Record<string, unknown> | undefined
    const ok =
      !!st &&
      typeof st.id === 'string' &&
      !!items &&
      typeof items === 'object' &&
      STYLE_ITEMS.every((k) => typeof items[k] === 'string') &&
      isFiniteNumber(st.version)
    if (ok && raw.design === undefined)
      raw.design = {
        items: Object.fromEntries(DESIGN_ITEMS.map((k) => [k, items[k]])),
        version: st.version,
        ...(st.photoColour === true ? { photoColour: true } : {}),
      }
    delete raw.style
  }
  // pictures no longer follow a style (docs/spec/editors.md, Library pictures)
  delete raw.stylePictures
  // the deck's theme: every colour slot and both fonts, or none
  if (raw.theme !== undefined) {
    const th = raw.theme as Record<string, unknown> | null
    const colors = th?.colors as Record<string, unknown> | undefined
    const fonts = th?.fonts as Record<string, unknown> | undefined
    const ok =
      !!th &&
      (th.name === undefined || typeof th.name === 'string') &&
      !!colors &&
      THEME_SLOTS.every(
        (k) => typeof colors[k] === 'string' && /^#[0-9a-f]{6}$/i.test(colors[k] as string),
      ) &&
      !!fonts &&
      isFontFamilyName(fonts.major) &&
      isFontFamilyName(fonts.minor)
    if (!ok) delete raw.theme
  }
  if (raw.sections !== undefined) {
    const sections = Array.isArray(raw.sections) ? (raw.sections as unknown[]) : []
    const ok = sections.filter((x) => {
      const r = x as Record<string, unknown> | null
      return (
        !!r &&
        typeof r.id === 'string' &&
        typeof r.name === 'string' &&
        r.name.length <= 500 &&
        typeof r.start === 'string' &&
        (r.collapsed === undefined || typeof r.collapsed === 'boolean')
      )
    })
    if (ok.length) raw.sections = ok
    else delete raw.sections
  }
  if (raw.masters !== undefined) {
    const masters = Array.isArray(raw.masters) ? (raw.masters as unknown[]) : []
    const ok = masters.every((m) => {
      const r = m as Record<string, unknown> | null
      const page = r?.page as Record<string, unknown> | undefined
      return (
        !!r &&
        typeof r.id === 'string' &&
        typeof r.name === 'string' &&
        (r.kind === 'master' || r.kind === 'layout') &&
        (r.layout === undefined || typeof r.layout === 'string') &&
        (r.ownBackground === undefined || typeof r.ownBackground === 'boolean') &&
        (r.hidesMaster === undefined || typeof r.hidesMaster === 'boolean') &&
        !!page &&
        typeof page.id === 'string' &&
        (typeof page.background === 'string' ||
          (typeof page.background === 'object' && page.background !== null)) &&
        Array.isArray(page.elements) &&
        (page.elements as unknown[]).every((el) => isValidElement(el))
      )
    })
    if (!ok || !masters.length) delete raw.masters
  }
  for (const page of [...doc.pages, ...(doc.masters ?? []).map((m) => m.page)]) {
    const p = page as unknown as Record<string, unknown>
    if (!validFill(p.background)) p.background = '#ffffff'
    if (
      p.height !== undefined &&
      !(isFiniteNumber(p.height) && p.height >= 50 && p.height <= 50000)
    )
      delete p.height
    if (p.name !== undefined && typeof p.name !== 'string') delete p.name
    if (p.notes !== undefined && typeof p.notes !== 'string') delete p.notes
    if (p.hidden !== undefined && typeof p.hidden !== 'boolean') delete p.hidden
    if (p.layout !== undefined && typeof p.layout !== 'string') delete p.layout
    if (p.role !== undefined && !PAGE_ROLE_SET.has(p.role)) delete p.role
    sanitizeCustom(p)
    if (
      p.advanceAfter !== undefined &&
      !(isFiniteNumber(p.advanceAfter) && p.advanceAfter >= 0 && p.advanceAfter <= 86400000)
    )
      delete p.advanceAfter
    if (p.backgroundImage !== undefined && !validBackgroundImage(p.backgroundImage))
      delete p.backgroundImage
    if (p.comments !== undefined) {
      const ok = (c: Record<string, unknown>) =>
        !!c &&
        typeof c.id === 'string' &&
        typeof c.author === 'string' &&
        typeof c.text === 'string' &&
        typeof c.at === 'string' &&
        isFiniteNumber(c.x) &&
        isFiniteNumber(c.y) &&
        Math.abs(c.x) <= 50000 &&
        Math.abs(c.y) <= 50000
      if (!Array.isArray(p.comments)) delete p.comments
      else {
        p.comments = (p.comments as Record<string, unknown>[]).filter(ok)
        if (!(p.comments as unknown[]).length) delete p.comments
      }
    }
    if (p.transitionSound !== undefined && !isEffectSound(p.transitionSound))
      delete p.transitionSound
    const tr = p.transition as Record<string, unknown> | undefined
    if (
      tr !== undefined &&
      !(tr && TRANSITIONS.has(tr.effect as string) && isFiniteNumber(tr.duration))
    )
      delete p.transition
    // a transition's params (docs/spec/motion.md, 9.12): malformed ones are dropped
    else if (tr?.params !== undefined && !validParams(tr.params)) delete tr.params
    if (p.camera !== undefined && !validCamera(p.camera)) delete p.camera
    sanitizeLayout(page as unknown as Record<string, unknown>, 'page')
    visit(page.elements)
  }
}

/** Parse + validate a .glad file. Throws on anything malformed. */
export function parseGladOfficeFile(text: string): ArtboardDocument {
  /** The refusal names what is wrong, so the person (or the AI) opening it knows why. */
  const fail = (reason: string): never => {
    throw new Error(`Not a valid .glad design file: ${reason}`)
  }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    fail('not JSON')
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) fail('not a JSON object')
  const d = raw as Record<string, unknown>

  if (d.schema !== GLAD_SCHEMA_VERSION) fail(`schema is not ${GLAD_SCHEMA_VERSION}`)
  if (typeof d.name !== 'string') fail('no name')
  if (!isFiniteNumber(d.width) || d.width <= 0) fail('no width')
  if (!isFiniteNumber(d.height) || d.height <= 0) fail('no height')
  if (!Array.isArray(d.pages) || d.pages.length === 0) fail('no pages')

  ;(d.pages as unknown[]).forEach((p, index) => {
    const page = `page ${index + 1}`
    if (typeof p !== 'object' || p === null) fail(`${page} is not an object`)
    const pg = p as Record<string, unknown>
    if (typeof pg.id !== 'string') fail(`${page} has no id`)
    const bg = pg.background
    if (typeof bg !== 'string' && (typeof bg !== 'object' || bg === null))
      fail(`${page} has no background`)
    if (!Array.isArray(pg.elements)) fail(`${page} has no elements list`)
    for (const el of pg.elements as unknown[]) {
      const problem = elementProblem(el)
      if (!problem) continue
      const e = (typeof el === 'object' && el ? el : {}) as Record<string, unknown>
      const id = typeof e.id === 'string' ? ` "${e.id.slice(0, 40)}"` : ''
      const type = typeof e.type === 'string' ? ` (${e.type.slice(0, 20)})` : ''
      fail(`${page}, element${id}${type} ${problem}`)
    }
  })

  const now = Date.now()
  const doc = raw as ArtboardDocument
  sanitizeExtras(doc)
  return {
    ...doc,
    schema: 3,
    createdAt: isFiniteNumber(d.createdAt) ? d.createdAt : now,
    updatedAt: isFiniteNumber(d.updatedAt) ? d.updatedAt : now,
  }
}

/** Strip filesystem-hostile characters; never returns an empty name. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[/\\?%*:|"<>]/g, '').trim()
  return cleaned || 'design'
}
