// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
/**
 * The template and design validation rules without Node APIs: the browser (the
 * artboard editor's agent) and validate-core.mjs (CLI, CI and tests) share them.
 * Every function takes the catalog `cat` ({ FONTS, FONT_SCRIPTS, FONT_AXES?, SHAPE_IDS,
 * CATEGORIES, ASSETS, checkAsset? }) instead of reading files; without
 * `checkAsset`, an `asset:` image is reported as unavailable.
 */
import { SCRIPTS, scriptRuns } from '@gladoffice/fonts/scripts'
import { fullWidthFindings } from './fill-full-width-core.mjs'
import { textOverlapFindings } from './no-negative-text-gap-core.mjs'
import { PARALLAX_MIN_RATE, parallaxRates } from '../animation/parallax-rate.mjs'
import { elementKind, isDecorative } from './decorative.mjs'

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d.,\s%]+\)|transparent)$/
const CAPS = new Set(['none', 'arrow', 'triangle', 'circle', 'square', 'bar'])
const STROKE_STYLES = new Set(['solid', 'dashed', 'dotted', 'dash-dot'])
const ALIGNS = new Set(['left', 'center', 'right', 'justify'])
/** the nav-state devices (packages/artboard/src/types.ts, NAV_STYLES) */
export const NAV_STYLES = new Set([
  'pill',
  'invert',
  'capsule',
  'dot',
  'bar',
  'bracket',
  'slash',
  'swash',
  'weight',
  'color',
])
// scripts written without spaces between words; browsers wrap them between dictionary words
const NO_SPACE_SCRIPTS = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const WORDS = new Intl.Segmenter('und', { granularity: 'word' })
// every animation effect the editor plays (AnimationEffect in packages/artboard/src/types.ts)
const ANIMATION_EFFECTS = new Set([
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
  // one text showing several words in turn (docs/spec/motion.md, 9.35)
  'word-swap',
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
  // custom motion (docs/spec/video.md, 5, Keyframes effect)
  'keyframes',
])
// the shader backgrounds' presets (SHADER_PRESETS in packages/artboard/src/animation/shader-presets.ts)
const SHADER_PRESETS = new Set([
  'aurora',
  'mesh-gradient',
  'flow-field',
  'film-grain',
  'liquid-chrome',
  'noise-clouds',
  'sunset-bands',
  'starfield',
  'caustics',
  'plasma-soft',
])
// when an effect plays (ElementAnimation.trigger, docs/spec/motion.md, 1.9)
const TRIGGERS = new Set(['auto', 'click', 'loop', 'hover', 'scroll'])
// the named easings (EASING_IDS in packages/artboard/src/animation/easing.ts)
const EASINGS = new Set([
  'settle',
  'reveal',
  'glide',
  'leave',
  'linear',
  'overshoot',
  'ink',
  'classic',
  'spring-gentle',
  'spring-bouncy',
  'spring-snappy',
  'on-twos',
  'on-threes',
  'flicker',
])
// `steps(n)` too: n held frames (isEasingId in packages/artboard/src/animation/easing.ts)
const STEPS_EASING = /^steps\([1-9]\d?\)$/
// and a custom curve `cubic-bezier(x1, y1, x2, y2)`, x1 and x2 in 0-1 as CSS takes them
const N = '\\s*(-?(?:\\d+\\.?\\d*|\\.\\d+))\\s*'
const BEZIER_EASING = new RegExp(`^cubic-bezier\\(${N},${N},${N},${N}\\)$`)
/** whether a step's own `easing` is one it plays (isEasingId) */
const stepEasing = (e) => {
  if (typeof e !== 'string') return false
  if (EASINGS.has(e) || STEPS_EASING.test(e)) return true
  const m = e.length <= 80 ? BEZIER_EASING.exec(e) : null
  return !!m && +m[1] >= 0 && +m[1] <= 1 && +m[3] >= 0 && +m[3] <= 1
}
// effects that follow the scroll position, and only it (docs/spec/motion.md, 6.3)
const SCROLL_EFFECTS = new Set([
  'scroll-parallax',
  // batch 3 (docs/spec/motion.md, 9.11)
  ...['scroll-scrub', 'pin-scrub', 'sticky-stack', 'h-scroll', 'fixed-backdrop'],
  ...['scroll-theme', 'scroll-fade', 'scroll-value'],
])
// effects that play only on hover (the pointer's), and loops that play only as loops
// (docs/spec/motion.md, 9.7 and 9.8)
const HOVER_EFFECTS = new Set([
  'hover-lift',
  'hover-zoom',
  'hover-fill',
  'hover-underline',
  'cursor-trail',
  // batch 3: a press (docs/spec/motion.md, 9.12) and a tilt (9.11)
  'tap-press',
  'hover-tilt',
])
const LOOP_EFFECTS = new Set([
  'float',
  'rotate-loop',
  'heartbeat',
  'line-boil',
  'mesh-drift',
  'marquee',
  // the gallery effects (docs/spec/motion.md, 9.13)
  'fire-flicker',
  'lamp-flicker',
  // batch 4 (docs/spec/motion.md, 9.14)
  'shader-bg',
  'turntable-3d',
])
const CAMERA_DIRECTIONS = new Set(['right', 'left', 'up', 'down'])
const CAMERA_MOVES = new Set(['drift', 'push-in', 'pull-out', 'depth-parallax'])

/** an effect's parameters: a few names with plain values (the keyframes' `kf` is checked by keyframesProblem) */
const validParams = (v) =>
  v === undefined ||
  (v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length <= 16 &&
    Object.entries(v).every(
      ([k, x]) =>
        Number.isFinite(x) ||
        typeof x === 'boolean' ||
        (typeof x === 'string' && (k === 'kf' || x.length <= 200)),
    ))

// the keyframes effect's list (KF_MAX_LENGTH, MAX_KEYFRAMES and the limits in
// packages/artboard/src/animation/effects/keyframes.ts; docs/spec/video.md, 5)
const KF_MAX_LENGTH = 49152
const MAX_KEYFRAMES = 64
const KEYFRAME_LIMITS = {
  offset: [0, 1],
  x: [-100000, 100000],
  y: [-100000, 100000],
  scale: [0, 100],
  rotate: [-36000, 36000],
  opacity: [0, 1],
  blur: [0, 200],
  skewX: [-89, 89],
  skewY: [-89, 89],
}
// a CSS easing a keyframe may name besides the named ones (keyframes.ts CSS_EASE)
const CSS_EASE =
  /^(cubic-bezier\(\s*-?[\d.]+(\s*,\s*-?[\d.]+){3}\s*\)|steps\(\d{1,3}(\s*,\s*(start|end|jump-start|jump-end))?\)|ease|ease-in|ease-out|ease-in-out|linear)$/

/** the text effects' parameters and their ranges (docs/spec/motion.md, 9.35) */
const TEXT_PARAM_RANGES = { stagger: [0, 500], distance: [0, 300], blur: [0, 40] }

/** what is wrong with a text effect's parameters, or with a word swap, or null (9.35) */
function textMotionProblem(a, type) {
  const p = a.params ?? {}
  const inRange = (v, lo, hi) => v === undefined || (Number.isFinite(v) && v >= lo && v <= hi)
  if (a.effect === 'text-rise' || a.effect === 'text-blur' || a.effect === 'text-pop') {
    for (const [k, [lo, hi]] of Object.entries(TEXT_PARAM_RANGES))
      if (!inRange(p[k], lo, hi)) return `${a.effect} params.${k} must be a number in ${lo}–${hi}`
    return null
  }
  if (a.effect !== 'word-swap') return null
  if (type !== 'text') return 'word-swap is for text boxes'
  if (p.words !== undefined) {
    if (typeof p.words !== 'string') return 'word-swap params.words must be text'
    if (p.words.split('|').filter((w) => w.trim()).length > 12)
      return 'word-swap params.words: at most 12 words, separated by |'
  }
  if (!inRange(p.swap, 100, 1000)) return 'word-swap params.swap must be ms in 100–1000'
  if (!inRange(p.stagger, 0, 500)) return 'word-swap params.stagger must be ms in 0–500'
  if (p.split !== undefined && p.split !== 'none' && p.split !== 'grapheme')
    return 'word-swap params.split must be none or grapheme'
  return null
}

/** what is wrong with a keyframes effect's `params.kf`, or null */
function keyframesProblem(kf) {
  if (typeof kf !== 'string')
    return 'needs params.kf: JSON text of a list of keyframes (docs/spec/video.md, 5)'
  if (kf.length > KF_MAX_LENGTH)
    return `params.kf is ${kf.length} characters; at most ${KF_MAX_LENGTH}`
  let list
  try {
    list = JSON.parse(kf)
  } catch {
    return 'params.kf is not JSON'
  }
  if (!Array.isArray(list) || !list.length || list.length > MAX_KEYFRAMES)
    return `params.kf must be a list of 1–${MAX_KEYFRAMES} keyframes`
  for (const [i, k] of list.entries()) {
    const at = `params.kf keyframe ${i}:`
    if (!k || typeof k !== 'object' || Array.isArray(k)) return `${at} not an object`
    if (k.offset === undefined) return `${at} offset (0–1) is missing`
    for (const [field, v] of Object.entries(k)) {
      const range = KEYFRAME_LIMITS[field]
      if (range) {
        if (!(Number.isFinite(v) && v >= range[0] && v <= range[1]))
          return `${at} ${field} must be a number in ${range[0]}–${range[1]}`
      } else if (field === 'inset') {
        if (
          !Array.isArray(v) ||
          v.length !== 4 ||
          !v.every((n) => Number.isFinite(n) && n >= 0 && n <= 100)
        )
          return `${at} inset must be [top, right, bottom, left], each 0–100 (%)`
      } else if (field === 'ease') {
        if (
          typeof v !== 'string' ||
          v.length >= 80 ||
          !(EASINGS.has(v) || STEPS_EASING.test(v) || CSS_EASE.test(v))
        )
          return `${at} unknown ease "${v}"`
      } else return `${at} unknown field "${field}"`
    }
    // they play sorted by offset (cleanKeyframes): a list out of order is not the motion
    // it reads as; equal offsets are a jump, in the order written
    const before = list[i - 1]?.offset
    if (i > 0 && k.offset < before)
      return `${at} offset ${k.offset} comes before keyframe ${i - 1}'s ${before}; list keyframes in offset order`
  }
  return null
}

// every page transition the editor plays (TransitionEffect in packages/artboard/src/types.ts)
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
const CHART_TYPES = new Set([
  'column',
  'bar',
  'line',
  'area',
  'pie',
  'doughnut',
  'scatter',
  'radar',
  'combo',
])
/** chart style fields (docs/spec/editors.md, Charts › Style fields): [min, max] */
const CHART_RANGES = { lineWidth: [0.5, 24], barRadius: [0, 0.5], fontSize: [8, 120] }
const CHART_MARKERS = new Set(['none', 'circle', 'square', 'diamond'])
/** library icons (docs/spec/editors.md, Icons) */
const ICON_LIBRARIES = new Set(['lucide', 'phosphor'])
const ICON_WEIGHTS = new Set(['thin', 'light', 'regular', 'bold', 'fill', 'duotone'])
const VIEWBOX_RE = /^-?\d+(?:\.\d+)?(?: -?\d+(?:\.\d+)?){3}$/

// A visual style's fields (docs/spec/template-semantics.md, Visual styles): the values of
// packages/artboard/src/types.ts, repeated here (src/roles-validate.test.ts keeps them equal).
export const DECO_KINDS = [
  'ground',
  'accent',
  'card',
  'divider',
  'border',
  'ornament-line',
  'connector',
  'ornament',
  'texture',
  'drawing',
]
export const ORNAMENT_KINDS = ['corner', 'divider', 'sticker', 'edge', 'frame']
/** realistic drawn kinds: their own pattern, so a dash style or compound type is ignored */
export const LAYERED_STROKE_KINDS = [
  'machine-stitch',
  'sashiko',
  'back-stitch',
  'darning',
  'topstitch',
  'saddle-stitch',
  'stem-stitch',
  'cross-stitch',
  'blanket-stitch',
  'jute',
  'cotton-cord',
  'braid',
  'wire',
  'beads',
  'chain',
  'zipper',
]
export const STROKE_KINDS = [
  'hand-drawn',
  'yarn',
  'stitch',
  'chalk',
  'woodcut',
  'brush',
  'crayon',
  ...LAYERED_STROKE_KINDS,
]
export const STROKE_PARAMS = ['wobble', 'pressure', 'grain', 'taper', 'segment']
/** the design items a document records (packages/artboard/src/types.ts DESIGN_ITEMS) */
export const DESIGN_ITEMS = [
  'colour',
  'fonts',
  'lines',
  'shapes',
  'icons',
  'charts',
  'photos',
  'motion',
]
const COMPOUNDS = new Set(['dbl', 'thickThin', 'thinThick', 'tri'])

// What an element or a page is for (docs/spec/template-semantics.md, Roles): the values of
// packages/artboard/src/roles.ts, repeated here so this file stays plain JavaScript
// (src/roles-validate.test.ts keeps the two lists equal).
export const TEXT_ROLES = [
  'title',
  'subtitle',
  'eyebrow',
  'heading',
  'body',
  'list',
  'quote',
  'attribution',
  'stat',
  'stat-label',
  'date',
  'time',
  'location',
  'cta',
  'caption',
  'label',
  'nav',
  'brand',
  'contact',
  'footer',
  'price',
  'name',
  'role-title',
  'page-number',
  'blank',
]
export const MEDIA_ROLES = ['picture', 'logo', 'icon', 'chart', 'table', 'video', 'qr']
export const ELEMENT_ROLES = [...TEXT_ROLES, ...MEDIA_ROLES, 'collection', 'item', 'section']
export const DECK_PAGE_ROLES = [
  'title',
  'section',
  'content',
  'two-content',
  'comparison',
  'picture',
  'quote',
  'stats',
  'agenda',
  'team',
  'timeline',
  'closing',
]
export const SITE_PAGE_ROLES = [
  'home',
  'about',
  'services',
  'work',
  'pricing',
  'contact',
  'blog',
  'other',
]
export const APP_PAGE_ROLES = [
  'onboarding',
  'home',
  'list',
  'detail',
  'form',
  'profile',
  'settings',
  'other',
]
export const SECTION_KINDS = [
  'nav',
  'hero',
  'features',
  'gallery',
  'testimonial',
  'pricing',
  'team',
  'faq',
  'cta',
  'contact',
  'footer',
]
const ELEMENT_ROLE_SET = new Set(ELEMENT_ROLES)
const ALL_PAGE_ROLES = new Set([...DECK_PAGE_ROLES, ...SITE_PAGE_ROLES, ...APP_PAGE_ROLES])
/** the page roles of each kind of document; a design may use any */
const PAGE_ROLES_BY_KIND = {
  deck: new Set(DECK_PAGE_ROLES),
  site: new Set(SITE_PAGE_ROLES),
  app: new Set(APP_PAGE_ROLES),
}
/** a template's kind of document (docKindFor in packages/artboard/src/utils/pages.ts) */
const KIND_OF_CATEGORY = { presentation: 'deck', website: 'site', 'mobile-app': 'app' }

const CONTENT_ROLES = new Set([...TEXT_ROLES, ...MEDIA_ROLES])
/** a page says what its content is: some element has a text or media role */
const hasContentRole = (els) =>
  els.some(
    (el) =>
      CONTENT_ROLES.has(el?.role) || (Array.isArray(el?.children) && hasContentRole(el.children)),
  )

/**
 * A visual style's marks on an element: a decoration kind (never on content), an ornament
 * kind on an ornament, drawn and compound lines on shapes and lines, and the user's own
 * properties (`custom`), which a template never carries (`cat.noCustom`).
 */
function checkStyleFields(errors, el, where, cat) {
  if (el.deco !== undefined) {
    if (!DECO_KINDS.includes(el.deco)) errors.push(`${where}: unknown deco "${el.deco}"`)
    if (el.role !== undefined)
      errors.push(`${where}: an element with a role is content: it takes no deco`)
  }
  if (el.ornamentKind !== undefined) {
    if (el.deco !== 'ornament') errors.push(`${where}: ornamentKind needs deco "ornament"`)
    else if (!ORNAMENT_KINDS.includes(el.ornamentKind))
      errors.push(`${where}: unknown ornamentKind "${el.ornamentKind}"`)
  }
  for (const k of ['strokeKind', 'strokeParams', 'strokeCompound'])
    if (el[k] !== undefined && el.type !== 'shape' && el.type !== 'line')
      errors.push(`${where}: ${k} is for shapes and lines`)
  if (el.strokeKind !== undefined && !STROKE_KINDS.includes(el.strokeKind))
    errors.push(`${where}: unknown strokeKind "${el.strokeKind}"`)
  // a realistic kind is its own pattern: say so, never fail
  if (
    LAYERED_STROKE_KINDS.includes(el.strokeKind) &&
    ((el.strokeStyle !== undefined && el.strokeStyle !== 'solid') ||
      el.strokeCompound !== undefined)
  )
    cat.warnings?.push({
      code: 'ignored',
      message: `${where}: strokeKind "${el.strokeKind}" ignores strokeStyle and strokeCompound`,
    })
  const p = el.strokeParams
  if (
    p !== undefined &&
    !(
      p &&
      typeof p === 'object' &&
      STROKE_PARAMS.every((k) => typeof p[k] === 'number' && p[k] >= 0 && p[k] <= 1)
    )
  )
    errors.push(`${where}: strokeParams needs wobble, pressure, grain, taper and segment, each 0–1`)
  if (el.strokeCompound !== undefined && !COMPOUNDS.has(el.strokeCompound))
    errors.push(`${where}: bad strokeCompound`)
  checkCustom(errors, el.custom, where, cat)
  // a document's image remembers its library picture; a template names it in `src`
  for (const key of ['picture', 'pictureOrigin']) {
    if (el[key] === undefined) continue
    if (cat.noCustom)
      errors.push(`${where}: ${key} is a document's record; a template names its picture in src`)
    else if (typeof el[key] !== 'string')
      errors.push(`${where}: ${key} must be a picture's file name`)
  }
}

/** an element's or a page's `custom`: a list of names in a document, never in a template */
function checkCustom(errors, custom, where, cat) {
  if (custom === undefined) return
  if (cat.noCustom)
    errors.push(`${where}: custom marks a user's own edits and never appears in a template`)
  else if (!Array.isArray(custom) || !custom.every((n) => typeof n === 'string'))
    errors.push(`${where}: custom must be a list of property names`)
}

/** a collection's items, directly or through role-less layout groups */
function itemsOf(children) {
  let n = 0
  for (const c of children) {
    if (c?.role === 'item') n++
    else if (c?.type === 'group' && !c.role && (c.autoLayout || c.scaleContent))
      n += itemsOf(c.children ?? [])
  }
  return n
}

function checkRole(errors, el, where) {
  if (el.role !== undefined && !ELEMENT_ROLE_SET.has(el.role))
    errors.push(`${where}: unknown role "${el.role}"`)
  if (['collection', 'item', 'section'].includes(el.role) && el.type !== 'group')
    errors.push(`${where}: role "${el.role}" needs a group`)
  if (el.section !== undefined) {
    if (!SECTION_KINDS.includes(el.section))
      errors.push(`${where}: unknown section "${el.section}"`)
    else if (el.role !== 'section')
      errors.push(`${where}: section "${el.section}" needs role "section"`)
  }
  if (
    el.role === 'collection' &&
    el.type === 'group' &&
    // items may sit in an auto layout's role-less row or column groups (docs/spec/auto-layout.md)
    !(itemsOf(el.children ?? []) >= 2)
  )
    errors.push(`${where}: a collection needs at least 2 children with role "item"`)
}

/** Families left to the system on purpose (the system emoji font beats a 10 MB download). */
export const SYSTEM_FONTS = ['Noto Color Emoji']

export function checkColor(errors, c, where) {
  if (typeof c !== 'string' || !COLOR_RE.test(c)) errors.push(`invalid color "${c}" in ${where}`)
}

/**
 * A family the catalog does not host is an error in a template. A saved document
 * (`cat.fallbackFonts`) may name any family, such as a device font or an imported
 * .pptx's fonts: a warning, since the device face draws it where installed and others
 * may see a substitute (docs/spec/fonts.md). Returns whether the family is hosted.
 */
function checkFont(errors, family, where, cat, what = 'font') {
  if (typeof family !== 'string' || !/^[\p{L}\p{N}\p{M} _.-]{1,100}$/u.test(family)) {
    errors.push(`${where}: invalid ${what} name`)
    return false
  }
  if (cat.FONTS.has(family)) return true
  if (cat.fallbackFonts && typeof family === 'string' && family)
    cat.warnings.push({
      code: 'font',
      message: `${where}: ${what} "${family}" is not a GladOffice font; devices without it show a substitute`,
    })
  else errors.push(`${where}: unknown ${what} "${family}"`)
  return false
}

/** axes that have their own fields: weight, width and italic */
const OWN_AXES = new Set(['wght', 'wdth', 'ital'])

/**
 * A text's width (`fontStretch`, percent) and other axes (`fontVariation`) in a family
 * (docs/spec/editors.md, Font width and variable axes): well-formed always; within the
 * axes the family hosts (`cat.FONT_AXES`) in a template, a warning in a saved document.
 */
function checkAxes(errors, family, look, where, cat) {
  const { fontStretch: stretch, fontVariation: variation } = look
  if (stretch === undefined && variation === undefined) return
  if (
    stretch !== undefined &&
    !(typeof stretch === 'number' && Number.isFinite(stretch) && stretch >= 50 && stretch <= 200)
  )
    errors.push(`${where}: fontStretch must be a percentage from 50 to 200`)
  const tags =
    variation === undefined
      ? []
      : typeof variation === 'object' && variation !== null && !Array.isArray(variation)
        ? Object.entries(variation)
        : null
  if (!tags) errors.push(`${where}: fontVariation must map axis tags to numbers`)
  for (const [tag, value] of tags ?? [])
    if (!/^[A-Za-z0-9]{4}$/.test(tag) || OWN_AXES.has(tag) || !Number.isFinite(value))
      errors.push(`${where}: fontVariation "${tag}" is not an axis tag with a number`)
  // what the family hosts; a family the catalog does not host has no axis data
  if (!cat.FONT_AXES || !cat.FONTS.has(family)) return
  const axes = cat.FONT_AXES.get(family) ?? {}
  const problems = []
  const outside = (tag, value) => {
    const range = axes[tag]
    if (!range) return `"${family}" has no ${tag} axis`
    if (value < range[0] || value > range[1])
      return `${tag} ${value} is outside "${family}"'s ${range[0]}–${range[1]}`
    return null
  }
  if (typeof stretch === 'number' && stretch !== 100) problems.push(outside('wdth', stretch))
  for (const [tag, value] of tags ?? [])
    if (Number.isFinite(value) && !OWN_AXES.has(tag)) problems.push(outside(tag, value))
  for (const problem of problems.filter(Boolean)) {
    if (cat.fallbackFonts)
      cat.warnings.push({
        code: 'font-axes',
        message: `${where}: ${problem}; it draws at the family's default`,
      })
    else errors.push(`${where}: ${problem}`)
  }
}

function checkFill(errors, fill, where) {
  if (typeof fill === 'string') return checkColor(errors, fill, where)
  if (typeof fill === 'object' && fill) {
    if (!['linear', 'radial'].includes(fill.type)) errors.push(`bad gradient type in ${where}`)
    if (typeof fill.angle !== 'number') errors.push(`gradient angle missing in ${where}`)
    if (!Array.isArray(fill.stops) || fill.stops.length < 2)
      return errors.push(`gradient needs >=2 stops in ${where}`)
    for (const s of fill.stops) {
      checkColor(errors, s.color, `${where} stop`)
      if (typeof s.offset !== 'number' || s.offset < 0 || s.offset > 1)
        errors.push(`gradient stop offset out of range in ${where}`)
    }
    return
  }
  errors.push(`invalid fill in ${where}`)
}

/** Optional style values use the same plain colours and embedded pictures as file input. */
function checkStyle(errors, style, where) {
  for (const key of ['backgroundColor', 'strokeColor', 'borderColor', 'bulletColor'])
    if (style[key] !== undefined) checkColor(errors, style[key], `${where} ${key}`)
  for (const key of [
    'strokeWidth',
    'borderWidth',
    'fontScale',
    'lnSpcReduction',
    'bulletSize',
    'columnGap',
    'softEdge',
    'fontSize',
    'fontWeight',
    'lineHeight',
    'letterSpacing',
  ])
    if (style[key] !== undefined && !Number.isFinite(style[key]))
      errors.push(`${where}: ${key} must be a finite number`)
  if (
    style.textTransform !== undefined &&
    !['none', 'uppercase', 'lowercase', 'capitalize'].includes(style.textTransform)
  )
    errors.push(`${where}: bad textTransform`)
  if (style.align !== undefined && !ALIGNS.has(style.align)) errors.push(`${where}: bad align`)
  if (style.type === 'text' && style.columns !== undefined && !Number.isFinite(style.columns))
    errors.push(`${where}: columns must be a finite number`)
  for (const [key, numbers] of [
    ['shadow', ['x', 'y', 'blur', 'sx', 'sy', 'kx', 'ky']],
    ['glow', ['size']],
    ['reflection', ['size', 'transparency', 'distance']],
    ['insets', ['l', 't', 'r', 'b']],
  ]) {
    const value = style[key]
    if (value === undefined) continue
    if (!value || typeof value !== 'object') {
      errors.push(`${where}: ${key} must be an object`)
      continue
    }
    if (key === 'shadow' || key === 'glow') checkColor(errors, value.color, `${where} ${key}`)
    for (const field of numbers)
      if (value[field] !== undefined && !Number.isFinite(value[field]))
        errors.push(`${where}: ${key}.${field} must be a finite number`)
  }
}

function checkPictureFill(errors, picture, where, cat) {
  // a template ships its pictures, `asset:<file>`, like an image's (IMAGES.md, Embedded pictures)
  const asset =
    cat?.checkAsset && typeof picture?.src === 'string' && picture.src.startsWith('asset:')
  if (
    !picture ||
    typeof picture.src !== 'string' ||
    !(asset || /^data:image\/(png|jpeg|webp|gif|svg\+xml|bmp);/i.test(picture.src)) ||
    !['stretch', 'tile'].includes(picture.mode)
  ) {
    errors.push(
      `${where}: picture fill needs an embedded or shipped image and stretch or tile mode`,
    )
    return
  }
  if (asset) {
    const name = picture.src.slice('asset:'.length)
    for (const e of cat.checkAsset(name, cat.ASSETS)) errors.push(`${where}: ${e}`)
    cat.usedAssets?.add(name)
  }
  if (
    picture.transparency !== undefined &&
    !(
      Number.isFinite(picture.transparency) &&
      picture.transparency >= 0 &&
      picture.transparency <= 1
    )
  )
    errors.push(`${where}: picture transparency must be a number in [0,1]`)
  if (
    picture.tile !== undefined &&
    ![picture.tile?.width, picture.tile?.height].every(
      (n) => Number.isFinite(n) && n >= 1 && n <= 50000,
    )
  )
    errors.push(`${where}: picture tile needs finite width and height in [1,50000]`)
}

/** auto layout, sizing and breakpoints (docs/spec/auto-layout.md, Template validator) */
const AL_ENUMS = {
  direction: ['row', 'column'],
  align: ['start', 'center', 'end', 'stretch'],
  justify: ['start', 'center', 'end', 'space-between'],
}
const SIZINGS = ['fixed', 'fill', 'hug']
const H_CON = ['left', 'right', 'left-right', 'center', 'scale']
const V_CON = ['top', 'bottom', 'top-bottom', 'center', 'scale']
const OVERRIDE_KEYS = [
  'hidden',
  'order',
  'x',
  'y',
  'width',
  'height',
  'layout',
  'autoLayout',
  'fontSize',
  'align',
  'collapse',
  'lineHeight',
  'accordion',
  'ctaBar',
]

function autoLayoutProblems(al, partial) {
  const out = []
  if (typeof al !== 'object' || al === null) return ['autoLayout must be an object']
  for (const [k, list] of Object.entries(AL_ENUMS))
    if ((al[k] !== undefined || !partial) && !list.includes(al[k]))
      out.push(`autoLayout.${k} must be one of ${list.join(', ')}`)
  for (const k of ['gap', 'lineGap'])
    if (
      (al[k] !== undefined || (!partial && k === 'gap')) &&
      !(typeof al[k] === 'number' && al[k] >= 0)
    )
      out.push(`autoLayout.${k} must be a number ≥ 0`)
  const pad = al.padding
  if (
    (pad !== undefined || !partial) &&
    !(pad && ['t', 'r', 'b', 'l'].every((k) => typeof pad[k] === 'number' && pad[k] >= 0))
  )
    out.push('autoLayout.padding must be { t, r, b, l } numbers ≥ 0')
  return out
}

function layoutProblems(l) {
  const out = []
  if (typeof l !== 'object' || l === null) return ['layout must be an object']
  if (l.width !== undefined && !SIZINGS.includes(l.width))
    out.push(`layout.width must be one of ${SIZINGS.join(', ')}`)
  if (l.height !== undefined && ![...SIZINGS, 'ratio'].includes(l.height))
    out.push('layout.height must be fixed, fill, hug or ratio')
  if (l.grow !== undefined && !(typeof l.grow === 'number' && l.grow > 0))
    out.push('layout.grow must be a number > 0')
  if (l.pin !== undefined && !['top', 'bottom', 'stay'].includes(l.pin))
    out.push('layout.pin must be top, bottom or stay')
  if (
    l.constraints !== undefined &&
    !(H_CON.includes(l.constraints?.h) && V_CON.includes(l.constraints?.v))
  )
    out.push('layout.constraints must be { h, v } from the constraint lists')
  return out
}

function checkLayoutFields(errors, el, where, cat, isPage = false) {
  if (el.autoLayout !== undefined) {
    if (!isPage && el.type !== 'group') errors.push(`${where}: autoLayout only on groups and pages`)
    for (const p of autoLayoutProblems(el.autoLayout, false)) errors.push(`${where}: ${p}`)
  }
  if (
    el.scaleContent !== undefined &&
    (el.scaleContent !== true || el.type !== 'group' || el.autoLayout)
  )
    errors.push(`${where}: scaleContent is true, on a group without autoLayout`)
  // a page's `layout` is its slide layout's name, not a child's sizing
  if (!isPage && el.layout !== undefined)
    for (const p of layoutProblems(el.layout)) errors.push(`${where}: ${p}`)
  if (el.responsive !== undefined) {
    if (cat.kind !== 'site' && cat.kind !== 'app')
      errors.push(`${where}: responsive overrides only on websites and apps`)
    for (const [bp, o] of Object.entries(el.responsive ?? {})) {
      if (bp !== 'tablet' && bp !== 'phone')
        errors.push(`${where}: responsive.${bp}: only tablet and phone`)
      for (const k of Object.keys(o ?? {}))
        if (!OVERRIDE_KEYS.includes(k))
          errors.push(`${where}: responsive.${bp}.${k} is not an override`)
      if (o?.autoLayout)
        for (const p of autoLayoutProblems(o.autoLayout, true))
          errors.push(`${where}: responsive.${bp}.${p}`)
      if (o?.layout)
        for (const p of layoutProblems(o.layout)) errors.push(`${where}: responsive.${bp}.${p}`)
    }
  }
}

// Template texts that ask the maker to add or replace photos, or call a frame empty or a
// placeholder (IMAGES.md, No empty frames), in the catalogue's languages. Page content about
// photos (a photo exhibition, a FAQ, "a picture frame" as an object) does not match.
const PHOTO_HINTS = [
  /\b(replace|swap)\b[^.\n]{0,40}\b(photos?|photographs?|portraits?|pictures?|images?|frames?)\b/i,
  /\badd\b[^.\n]{0,30}\b(permitted|approved|authori[sz]ed|your own|your team.s|actual)\b[^.\n]{0,25}\b(photos?|photographs?|portraits?|images?)\b/i,
  /\b(empty|blank)\s+(photo|portrait|picture|image)s?\b|\b(empty|blank)\b[^.\n]{0,25}\b(photo|portrait|image) ?(frames?|slots?|fields?|placeholders?)\b/i,
  /\b(photo|portrait|image) (frames?|slots?|fields?|placeholders?)\b/i,
  /\b(photos?|portraits?|images?|pictures?)\b[^.\n]{0,20}\bplaceholders?\b|\bplaceholders?\b[^.\n]{0,20}\b(photos?|portraits?|images?|pictures?)\b/i,
  /(替换|换成|放入|插入)[^。\n]{0,12}(照片|相片|人像|肖像)|(照片|相片|人像|肖像)[^。\n]{0,6}(可替换|占位)|照片(框|栏|空位|位置)|相框|空白照片/,
  /写真(枠|欄)|写真[^。\n]{0,12}(差し替え|置き換え)|写真を(追加|入れ)(して|て)ください|空の(写真)?枠/,
  /사진 ?(틀|자리|칸)|사진[^.\n]{0,6}(넣으세요|추가하세요|바꾸세요|바꿔 주세요|교체)/,
  /molduras? vazias?|Substitua por uma imagem|Insira apenas imagens/i,
]

function checkElement(errors, el, W, H, path, cat) {
  const where = `${path}#${el.id ?? '?'}`
  checkStyle(errors, el, where)
  checkLayoutFields(errors, el, where, cat)
  if (!el.id) errors.push(`element missing id at ${where}`)
  checkRole(errors, el, where)
  checkStyleFields(errors, el, where, cat)
  for (const k of ['x', 'y', 'width', 'height', 'rotation', 'opacity']) {
    if (typeof el[k] !== 'number' || Number.isNaN(el[k]))
      errors.push(`${where}: ${k} must be a number`)
  }
  if (el.opacity < 0 || el.opacity > 1) errors.push(`${where}: opacity out of [0,1]`)
  if (el.width <= 0 || el.height <= 0) errors.push(`${where}: non-positive size`)
  // layout sanity: allow bleed of 60% page size for decorative shapes
  if (el.x + el.width < -0.6 * W || el.x > 1.6 * W || el.y + el.height < -0.6 * H || el.y > 1.6 * H)
    cat.warnings.push({
      code: 'layout',
      message: `${where}: completely off-page (x=${el.x}, y=${el.y})`,
    })

  if (el.link !== undefined) {
    const l = el.link
    if (typeof l !== 'object' || l === null) errors.push(`${where}: link must be an object`)
    else if ('page' in l) {
      if (!cat.pageIds?.has(l.page))
        errors.push(`${where}: link points to missing page "${l.page}"`)
      // an in-page link names an element of that page (docs/spec/motion.md, 9.11)
      else if (
        l.element !== undefined &&
        (typeof l.element !== 'string' || !cat.elementIds?.get(l.page)?.has(l.element))
      )
        errors.push(`${where}: link points to missing element "${l.element}" of page "${l.page}"`)
      // the arrival an app screen plays when reached through this link (docs/spec/motion.md, 9.20)
      if (
        l.transition !== undefined &&
        (typeof l.transition !== 'object' ||
          l.transition === null ||
          !TRANSITIONS.has(l.transition.effect) ||
          (l.transition.duration !== undefined &&
            !(l.transition.duration >= 100 && l.transition.duration <= 3000)) ||
          !validParams(l.transition.params))
      )
        errors.push(`${where}: invalid link transition ${JSON.stringify(l.transition)}`)
    } else if ('url' in l) {
      if (typeof l.url !== 'string' || !/^(https:\/\/|mailto:|tel:)/.test(l.url))
        errors.push(`${where}: link url must start with https://, mailto: or tel:`)
      if (l.transition !== undefined) errors.push(`${where}: a web link has no transition`)
    } else errors.push(`${where}: link needs page or url`)
  }
  if (el.animations !== undefined && !Array.isArray(el.animations))
    errors.push(`${where}: animations must be an array`)
  // the first effect, then the ones added after it (Add Animation)
  for (const a of [
    ...(el.animation !== undefined ? [el.animation] : []),
    ...(Array.isArray(el.animations) ? el.animations : []),
  ]) {
    if (
      !a ||
      typeof a !== 'object' ||
      !ANIMATION_EFFECTS.has(a.effect) ||
      // an imported Appear is an instant fade
      !(a.duration >= 0 && a.duration <= 20000) ||
      !(a.delay >= 0 && a.delay <= 10000) ||
      !TRIGGERS.has(a.trigger) ||
      // a scroll effect follows the scroll position, and nothing else does
      SCROLL_EFFECTS.has(a.effect) !== (a.trigger === 'scroll') ||
      (HOVER_EFFECTS.has(a.effect) && a.trigger !== 'hover') ||
      (LOOP_EFFECTS.has(a.effect) && a.trigger !== 'loop') ||
      // batch 4: a shader on a shape or a picture with a preset of ours, the axis effects on text, the
      // lens on hover or as a loop
      (a.effect === 'shader-bg' &&
        ((el.type !== 'shape' && el.type !== 'image') ||
          !SHADER_PRESETS.has(a.params?.preset ?? 'aurora'))) ||
      ((a.effect === 'axis-morph' || a.effect === 'axis-lens') && el.type !== 'text') ||
      (a.effect === 'axis-lens' && a.trigger !== 'hover' && a.trigger !== 'loop') ||
      (a.sync !== undefined && (typeof a.sync !== 'string' || !a.sync)) ||
      !validParams(a.params) ||
      (a.easing !== undefined && !stepEasing(a.easing)) ||
      (a.split !== undefined && !['line', 'word', 'grapheme'].includes(a.split)) ||
      // batch 3 (docs/spec/motion.md, 9.11): a scrub plays an entrance or an emphasis; a
      // pin holds a group; a page colour is a colour
      (a.effect === 'scroll-scrub' &&
        a.params?.of !== undefined &&
        (!ANIMATION_EFFECTS.has(a.params.of) ||
          SCROLL_EFFECTS.has(a.params.of) ||
          HOVER_EFFECTS.has(a.params.of) ||
          LOOP_EFFECTS.has(a.params.of))) ||
      (a.effect === 'pin-scrub' && el.type !== 'group') ||
      (a.effect === 'scroll-theme' &&
        !/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(a.params?.color ?? '')) ||
      !Number.isInteger(a.order) ||
      // a motion path, or a scroll scrub that plays one (docs/spec/motion.md, 9.11)
      (a.effect === 'path' || (a.effect === 'scroll-scrub' && a.params?.of === 'path')
        ? typeof a.path !== 'string' || !/^M[\d\s.,MLCZmlcz-]*$/.test(a.path)
        : a.path !== undefined) ||
      (a.byParagraph !== undefined && typeof a.byParagraph !== 'boolean')
    )
      errors.push(`${where}: invalid animation ${JSON.stringify(a)}`)
    else if (a.effect === 'keyframes') {
      const problem = keyframesProblem(a.params?.kf)
      if (problem) errors.push(`${where}: keyframes ${problem}`)
    } else {
      const problem = textMotionProblem(a, el.type)
      if (problem) errors.push(`${where}: ${problem}`)
    }
    // an absolute start on the scene's clock (docs/spec/video.md, 1, Absolute starts)
    if (
      a &&
      a.at !== undefined &&
      (a.trigger !== 'auto' || !(Number.isFinite(a.at) && a.at >= 0 && a.at <= 1800000))
    )
      errors.push(
        `${where}: at must be ms on the scene's clock (0–1800000), on automatic steps only`,
      )
  }

  // how far from the page plane the camera and parallax move it (docs/spec/motion.md, 5.2)
  if (
    el.depth !== undefined &&
    !(el.depth === null || (Number.isFinite(el.depth) && el.depth >= -1 && el.depth <= 1))
  )
    errors.push(`${where}: depth must be a number in −1–1 or null`)

  // a picture cut to a shape: a shape of the library, on pictures only (AUTHORING.md)
  if (el.mask !== undefined) {
    if (el.type !== 'image') errors.push(`${where}: mask is for pictures only`)
    else if (typeof el.mask !== 'string' || !cat.SHAPE_IDS.has(el.mask))
      errors.push(`${where}: unknown mask "${el.mask}": use a shape id from the shape library`)
  }

  switch (el.type) {
    case 'text': {
      // an empty layout placeholder shows its prompt; a field box draws its value
      if (typeof el.text !== 'string' || (!el.text.length && !el.placeholder && !el.field))
        errors.push(`${where}: empty text`)
      // every template frame holds a picture (IMAGES.md, No empty frames), so no text asks
      // the maker for photos; an app's own button (role cta) may still offer to add one
      else if (cat.noEmptyFrames && el.role !== 'cta' && PHOTO_HINTS.some((r) => r.test(el.text)))
        errors.push(
          `${where}: text asks for photos to add or calls a frame empty (IMAGES.md, No empty frames): write what the page shows instead`,
        )
      checkFont(errors, el.fontFamily, where, cat)
      checkAxes(errors, el.fontFamily, el, where, cat)
      if (typeof el.fontSize !== 'number' || el.fontSize < 6 || el.fontSize > 600)
        errors.push(`${where}: fontSize out of range`)
      if (typeof el.fontWeight !== 'number') errors.push(`${where}: fontWeight must be numeric`)
      for (const k of ['italic', 'underline', 'strike']) {
        if (typeof el[k] !== 'boolean') errors.push(`${where}: ${k} must be boolean`)
      }
      if (!ALIGNS.has(el.align)) errors.push(`${where}: bad align`)
      if (el.verticalAlign !== undefined && !['top', 'middle', 'bottom'].includes(el.verticalAlign))
        errors.push(`${where}: bad verticalAlign`)
      if (typeof el.lineHeight !== 'number' || el.lineHeight < 0.5 || el.lineHeight > 4)
        errors.push(`${where}: lineHeight out of range`)
      if (typeof el.letterSpacing !== 'number')
        errors.push(`${where}: letterSpacing must be number`)
      checkColor(errors, el.color, where)
      // a nav link's hover and active-page device (docs/spec/motion.md, 9.30)
      if (el.navState !== undefined) {
        const n = el.navState
        if (!n || !NAV_STYLES.has(n.style)) errors.push(`${where}: navState needs a known style`)
        else {
          if (n.active !== undefined && typeof n.active !== 'boolean')
            errors.push(`${where}: navState.active must be boolean`)
          if (n.color !== undefined) checkColor(errors, n.color, `${where} navState`)
        }
      }
      // script/font coverage: a template's box is set in a family that draws its scripts
      const checkScripts = (family, text) => {
        // a font that is not a GladOffice font has no script data here: nothing to check
        if (cat.fallbackFonts && !cat.FONTS.has(family)) return
        const scripts = cat.FONT_SCRIPTS.get(family) ?? new Set()
        // a document's box may keep words in another script among letters its family
        // draws: the script fallbacks draw them (docs/spec/fonts.md, Script fallback)
        if (
          cat.fallbackFonts &&
          scriptRuns(scripts, text).some((r) => r.fallback === null && /\p{L}/u.test(r.text))
        )
          return
        for (const c of SCRIPTS) {
          if (c.re.test(text) && !c.tags.some((t) => scripts.has(t)))
            errors.push(
              `${where}: font "${family}" cannot render ${c.name} text "${text.slice(0, 24)}"`,
            )
        }
      }
      if (el.paragraphs !== undefined) {
        // rich text (schema 2): runs override the base style and join to `text`
        for (const run of checkRuns(errors, el, where, cat))
          checkScripts(run.fontFamily ?? el.fontFamily, run.text)
      } else if (typeof el.text === 'string') checkScripts(el.fontFamily, el.text)
      // crude overflow check: per-script width estimate (CJK glyphs are full-width,
      // Arabic is cursive-compact; latin averages ~0.62em). Text wraps inside its box, so
      // what cannot fit is a word wider than the box, or more wrapped lines than its height.
      const lineWidth = (line) => {
        let w = 0
        for (const ch of line) {
          if (/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/.test(ch)) w += 1.0
          else if (/[؀-ۿ]/.test(ch)) w += 0.5
          else w += 0.62
        }
        return w * el.fontSize * (1 + (el.letterSpacing || 0))
      }
      const lines = String(el.text).split('\n')
      // CJK breaks between any two characters; Thai, Lao, Khmer and Burmese between
      // dictionary words (written without spaces); other scripts between words
      const words = lines
        .flatMap((line) => line.split(/[\s぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+/))
        .flatMap((word) =>
          NO_SPACE_SCRIPTS.test(word) ? Array.from(WORDS.segment(word), (s) => s.segment) : [word],
        )
      const widestWord = Math.max(0, ...words.map(lineWidth))
      if (widestWord > el.width * 1.45)
        cat.warnings.push({
          code: 'layout',
          message: `${where}: a word is wider than its box (est ${Math.round(widestWord)}px vs ${el.width}px wide)`,
        })
      const wrapped = lines.reduce(
        (sum, line) => sum + Math.max(1, Math.ceil(lineWidth(line) / el.width)),
        0,
      )
      const estHeight = wrapped * el.fontSize * (el.lineHeight || 1.2)
      // an auto-height box grows to its text, as does a text that hugs its lines in auto
      // layout (the layout engine measures it); tools/render.mjs measures where it ends
      if (el.autoHeight === false && el.layout?.height !== 'hug' && estHeight > el.height * 1.45)
        cat.warnings.push({
          code: 'layout',
          message: `${where}: text likely overflows its box (est ${wrapped} lines, ${Math.round(estHeight)}px vs ${el.height}px tall)`,
        })
      break
    }
    case 'shape': {
      if (!cat.SHAPE_IDS.has(el.shapeId)) errors.push(`${where}: unknown shapeId "${el.shapeId}"`)
      checkFill(errors, el.fill, where)
      if (typeof el.strokeWidth !== 'number') errors.push(`${where}: strokeWidth must be number`)
      if (el.strokeWidth > 0 && el.stroke) checkColor(errors, el.stroke, where)
      if (el.fillImage !== undefined) checkPictureFill(errors, el.fillImage, where, cat)
      if (el.fillPattern !== undefined) {
        checkColor(errors, el.fillPattern?.fg, `${where} pattern foreground`)
        checkColor(errors, el.fillPattern?.bg, `${where} pattern background`)
      }
      if (el.strokeGradient !== undefined)
        checkFill(errors, el.strokeGradient, `${where} stroke gradient`)
      break
    }
    case 'line': {
      checkColor(errors, el.stroke, where)
      if (typeof el.strokeWidth !== 'number' || el.strokeWidth < 1)
        errors.push(`${where}: strokeWidth must be >= 1`)
      if (!STROKE_STYLES.has(el.strokeStyle)) errors.push(`${where}: bad strokeStyle`)
      if (!CAPS.has(el.startCap) || !CAPS.has(el.endCap)) errors.push(`${where}: bad line cap`)
      break
    }
    case 'image': {
      if (typeof el.src !== 'string') errors.push(`${where}: src must be a string`)
      // owner decision, 2026-11-10: a template's empty frame renders as a checkerboard
      // (IMAGES.md, No empty frames); a user's design may hold one
      else if (el.src === '') {
        if (cat.noEmptyFrames)
          errors.push(
            `${where}: empty picture frame (src ""): put in a library picture ("asset:<file>"), a generated QR code, or make it the shape the design means`,
          )
      } else if (el.src.startsWith('asset:')) {
        const name = el.src.slice('asset:'.length)
        const problems = cat.checkAsset
          ? cat.checkAsset(name, cat.ASSETS)
          : [`asset "${name}": template assets are not available here`]
        for (const e of problems) errors.push(`${where}: ${e}`)
        cat.usedAssets?.add(name)
      } else if (el.src && !el.src.startsWith('data:'))
        errors.push(
          `${where}: image src must be "asset:<file>" or a data URL — no remote/relative URLs`,
        )
      for (const k of ['cropX', 'cropY', 'cropScale']) {
        if (typeof el[k] !== 'number') errors.push(`${where}: ${k} must be number`)
      }
      if (!el.filters || typeof el.filters !== 'object')
        errors.push(`${where}: filters object required`)
      const g = el.generated
      if (g?.kind === 'icon') {
        checkColor(errors, g.color, `${where} icon`)
        if (g.accent !== undefined) checkColor(errors, g.accent, `${where} icon accent`)
        if (g.library !== undefined && !ICON_LIBRARIES.has(g.library))
          errors.push(`${where}: unknown icon library "${g.library}"`)
        if (g.weight !== undefined && !ICON_WEIGHTS.has(g.weight))
          errors.push(`${where}: unknown icon weight "${g.weight}"`)
        if (
          g.viewBox !== undefined &&
          !(typeof g.viewBox === 'string' && VIEWBOX_RE.test(g.viewBox))
        )
          errors.push(`${where}: icon viewBox must be four numbers`)
      }
      break
    }
    case 'table': {
      const cols = el.columns
      if (!Array.isArray(cols) || !cols.length || cols.some((w) => !(w > 0)))
        errors.push(`${where}: columns must be a non-empty list of positive widths`)
      if (!Array.isArray(el.rows) || !el.rows.length) errors.push(`${where}: rows required`)
      else
        for (const row of el.rows) {
          if (typeof row?.height !== 'number' || row.cells?.length !== cols?.length) {
            errors.push(`${where}: every row needs a height and one cell per column`)
            break
          }
          for (const cell of row.cells) {
            if (typeof cell?.text !== 'string') errors.push(`${where}: every cell needs a text`)
            if (cell?.fill !== undefined) checkColor(errors, cell.fill, `${where} cell`)
            if (cell?.paragraphs !== undefined) checkRuns(errors, cell, `${where} cell`, cat)
            if (cell?.borders && typeof cell.borders === 'object')
              for (const border of Object.values(cell.borders)) {
                checkColor(errors, border?.color, `${where} cell border`)
                if (!Number.isFinite(border?.width))
                  errors.push(`${where}: cell border width must be a finite number`)
              }
          }
        }
      checkFont(errors, el.fontFamily, where, cat)
      checkColor(errors, el.color, where)
      checkColor(errors, el.borderColor, where)
      break
    }
    case 'chart': {
      const c = el.chart
      if (!CHART_TYPES.has(c?.type)) errors.push(`${where}: unknown chart type "${c?.type}"`)
      else if (
        !Array.isArray(c.categories) ||
        !Array.isArray(c.series) ||
        !c.series.length ||
        c.series.some((s) => !Array.isArray(s?.values))
      )
        errors.push(`${where}: a chart needs categories and series with values`)
      if (c?.fontFamily !== undefined) checkFont(errors, c.fontFamily, where, cat)
      for (const key of ['background', 'color', 'gridColor'])
        if (c?.[key] !== undefined) checkColor(errors, c[key], `${where} chart ${key}`)
      for (const [key, [min, max]] of Object.entries(CHART_RANGES))
        if (c?.[key] !== undefined && !(Number.isFinite(c[key]) && c[key] >= min && c[key] <= max))
          errors.push(`${where}: chart ${key} must be a number from ${min} to ${max}`)
      if (c?.marker !== undefined && !CHART_MARKERS.has(c.marker))
        errors.push(`${where}: unknown chart marker "${c.marker}"`)
      if (Array.isArray(c?.series))
        for (const series of c.series) {
          if (series?.color !== undefined) checkColor(errors, series.color, `${where} series`)
          if (Array.isArray(series?.pointColors))
            for (const color of series.pointColors)
              if (color !== null) checkColor(errors, color, `${where} chart point`)
        }
      break
    }
    case 'media': {
      if (el.kind !== 'video' && el.kind !== 'audio')
        errors.push(`${where}: media kind must be video or audio`)
      if (typeof el.src !== 'string' || !/^(?:data|blob):/.test(el.src))
        errors.push(`${where}: media src must be a data or blob URL`)
      if (typeof el.mimeType !== 'string') errors.push(`${where}: mimeType must be a string`)
      if (
        el.poster !== undefined &&
        !(typeof el.poster === 'string' && /^data:image\/(png|jpeg|webp|gif);/i.test(el.poster))
      )
        errors.push(`${where}: media poster must be an embedded picture`)
      break
    }
    // a 3D model carries its GLB and a picture of it (docs/spec/scene3d-embed.md)
    case 'model3d': {
      if (typeof el.src !== 'string' || !/^data:model\/gltf-binary;base64,/.test(el.src))
        errors.push(`${where}: model3d src must be a GLB data URL`)
      if (!el.camera || typeof el.camera !== 'object')
        errors.push(`${where}: model3d needs a camera`)
      if (
        el.poster !== undefined &&
        !(typeof el.poster === 'string' && /^data:image\/(png|jpeg|webp);/i.test(el.poster))
      )
        errors.push(`${where}: model3d poster must be an embedded picture`)
      break
    }
    case 'group': {
      if (!Array.isArray(el.children) || !el.children.length)
        errors.push(`${where}: group needs children`)
      else el.children.forEach((c) => checkElement(errors, c, el.width, el.height, where, cat))
      break
    }
    default:
      errors.push(`${where}: unknown element type "${el.type}"`)
  }
}

/** Check a text element's runs; returns the valid runs (for the script check). */
function checkRuns(errors, el, where, cat) {
  const paras = el.paragraphs
  if (!Array.isArray(paras) || !paras.length) {
    errors.push(`${where}: paragraphs must be a non-empty array`)
    return []
  }
  const runs = []
  for (const p of paras) {
    if (!Array.isArray(p?.runs)) {
      errors.push(`${where}: every paragraph needs a runs array`)
      return []
    }
    if (p.align !== undefined && !ALIGNS.has(p.align)) errors.push(`${where}: bad paragraph align`)
    for (const key of ['lineHeight', 'spaceBefore', 'spaceAfter', 'level'])
      if (p[key] !== undefined && !Number.isFinite(p[key]))
        errors.push(`${where}: paragraph ${key} must be a finite number`)
    for (const r of p.runs) {
      if (typeof r?.text !== 'string') {
        errors.push(`${where}: every run needs a text string`)
        return []
      }
      runs.push(r)
    }
  }
  const joined = paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
  if (joined !== el.text) errors.push(`${where}: runs do not join to the element's text`)
  for (const r of runs) {
    if (r.fontFamily !== undefined) checkFont(errors, r.fontFamily, where, cat, 'run font')
    if (r.color !== undefined) checkColor(errors, r.color, `${where} run`)
    if (
      r.fontSize !== undefined &&
      !(typeof r.fontSize === 'number' && r.fontSize >= 2 && r.fontSize <= 800)
    )
      errors.push(`${where}: run fontSize out of range`)
    if (r.fontWeight !== undefined && typeof r.fontWeight !== 'number')
      errors.push(`${where}: run fontWeight must be numeric`)
    if (r.letterSpacing !== undefined && typeof r.letterSpacing !== 'number')
      errors.push(`${where}: run letterSpacing must be a number`)
    if (r.fontStretch !== undefined)
      checkAxes(
        errors,
        r.fontFamily ?? el.fontFamily,
        { fontStretch: r.fontStretch },
        `${where} run`,
        cat,
      )
    for (const k of ['italic', 'underline', 'strike'])
      if (r[k] !== undefined && typeof r[k] !== 'boolean')
        errors.push(`${where}: run ${k} must be boolean`)
  }
  return runs
}

/**
 * Ids used by more than one element of a page, groups' children included. Translations
 * and sizes are keyed by page and element id, so a repeated id would give every element
 * that shares it the same text (docs/spec/template-semantics.md, Translations).
 */
/** every element's box on the page (a group's children sit relative to the group) */
export function pageBoxes(page) {
  const boxes = new Map()
  const walk = (els, dx, dy) => {
    for (const el of Array.isArray(els) ? els : []) {
      if (!el) continue
      const box = { x: el.x + dx, y: el.y + dy, width: el.width, height: el.height }
      boxes.set(el, box)
      if (el.type === 'group') walk(el.children, box.x, box.y)
    }
  }
  walk(page.elements, 0, 0)
  return boxes
}

/**
 * A website's topbar links: nav text linking to a page or to a section of one, in the top
 * 220 px of the page. When several link to one place (a logo or a call to action marked as
 * nav), the one in the row of links counts: the commonest size, then nearest the row's
 * middle.
 */
export function topbarLinks(page, boxes = pageBoxes(page)) {
  const all = [...boxes].filter(
    ([el, box]) =>
      el.type === 'text' && el.role === 'nav' && el.link?.page && box.y + box.height <= 220,
  )
  const sizes = new Map()
  for (const [el] of all) sizes.set(el.fontSize, (sizes.get(el.fontSize) ?? 0) + 1)
  const size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0]
  const mid = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0
  const cx = ([, b]) => b.x + b.width / 2
  const rowX = mid(all.filter(([el]) => el.fontSize === size).map(cx))
  const best = new Map()
  for (const entry of all) {
    const key = `${entry[0].link.page}#${entry[0].link.element ?? ''}`
    const score = (e) => (e[0].fontSize === size ? 0 : 1e6) + Math.abs(cx(e) - rowX)
    if (!best.has(key) || score(entry) < score(best.get(key))) best.set(key, entry)
  }
  const keep = new Set([...best.values()].map(([el]) => el))
  return all.flatMap(([el]) => (keep.has(el) ? [el] : []))
}

/**
 * The topbar link a page shows as active (docs/spec/motion.md, 9.30): the first, left to
 * right, that leads to the page itself, not to its footer section (which every page
 * repeats); a page may have none.
 */
export function activeTopbarLink(t, page, links, boxes = pageBoxes(page)) {
  const footers = new Set(
    [...boxes.keys()].filter((el) => el.section === 'footer').map((el) => el.id),
  )
  return links
    .filter((l) => l.link.page === page.id && !footers.has(l.link.element))
    .sort((a, b) => boxes.get(a).x - boxes.get(b).x)[0]
}

/**
 * Website topbar links (docs/spec/motion.md, 9.30; AUTHORING.md, Websites): each carries a
 * nav state, active exactly on the link to its own page, and no second device (an
 * underline or `hover-underline`).
 */
export function navStateProblems(t) {
  const problems = []
  if (t.category !== 'website' || !Array.isArray(t.pages)) return problems
  for (const p of t.pages) {
    const boxes = pageBoxes(p)
    const links = topbarLinks(p, boxes)
    const active = activeTopbarLink(t, p, links, boxes)
    for (const el of links) {
      const where = `page ${p.id} ${el.id}`
      if (!el.navState) {
        problems.push(`${where}: a topbar link needs a navState`)
        continue
      }
      if (!!el.navState.active !== (el === active))
        problems.push(`${where}: navState.active must mark the first link to its own page, only it`)
      const effects = [...(el.animations ?? []), ...(el.animation ? [el.animation] : [])]
      if (el.underline || effects.some((a) => a?.effect === 'hover-underline'))
        problems.push(`${where}: a link with a navState takes no underline or hover-underline`)
    }
  }
  return problems
}

// hovers that do not move their element (docs/spec/motion.md, 9.31); a press is a press
const STILL_HOVERS = new Set([
  'hover-zoom',
  'hover-fill',
  'hover-underline',
  'cursor-trail',
  'tap-press',
  'axis-lens',
])
/** the most a large card may lift (px) or tilt (degrees) on hover (motion.md, 9.31) */
export const LIFT_MAX = 6
export const TILT_MAX = 4

/** does this step move its element on hover (a lift above 0, a tilt, any other hover) */
export function movingHover(a) {
  if (a?.trigger !== 'hover' || STILL_HOVERS.has(a.effect)) return false
  if (a.effect === 'hover-lift') return (a.params?.distance ?? LIFT_MAX) > 0
  return true
}

/** a card that may lift or tilt on hover: a group with both sides at least 200 px */
export const largeCard = (el) => el?.type === 'group' && el.width >= 200 && el.height >= 200

/** the texts a reader reads (layout/cut.ts, READING); a chart's own labels are `label` */
const READING_ROLES = new Set([
  'title',
  'heading',
  'subtitle',
  'body',
  'list',
  'quote',
  'cta',
  'nav',
  'eyebrow',
  'stat',
  'caption',
  'price',
  'contact',
])

/**
 * Reading text in scaled art (docs/spec/auto-layout.md, Template validator): in a website or
 * app template, a shown text with a reading role (or none) inside a `scaleContent` group
 * shrinks with the page on a phone; it belongs in the flow.
 */
export function scaledTextProblems(t) {
  if (!['website', 'mobile-app'].includes(t?.category) || !Array.isArray(t.pages)) return []
  const out = []
  for (const p of t.pages) {
    const ids = []
    const walk = (els, inArt) => {
      for (const e of Array.isArray(els) ? els : []) {
        if (e?.type === 'group') walk(e.children, inArt || e.scaleContent === true)
        else if (
          inArt &&
          e?.type === 'text' &&
          !e.hidden &&
          (!e.role || READING_ROLES.has(e.role)) &&
          String(e.text ?? '').trim()
        )
          ids.push(e.id)
      }
    }
    walk(p?.elements, false)
    if (ids.length)
      out.push(
        `page ${p.id}: reading text in scaled art (scaleContent), it shrinks with the page on a phone: ${ids.join(', ')}`,
      )
  }
  return out
}

/**
 * Hovers that move (docs/spec/motion.md, 9.31; AUTHORING.md, Animations): never on a link,
 * a nav item or a button; else only on a large card, lifting at most 6 px or tilting at
 * most 4°.
 */
export function hoverMotionProblems(t) {
  const problems = []
  if (!Array.isArray(t?.pages)) return problems
  for (const p of t.pages) {
    const walk = (els) => {
      for (const el of Array.isArray(els) ? els : []) {
        if (!el || typeof el !== 'object') continue
        const where = `page ${p.id} ${el.id}`
        const effects = [
          ...(el.animation ? [el.animation] : []),
          ...(Array.isArray(el.animations) ? el.animations : []),
        ]
        for (const a of effects) {
          if (!movingHover(a)) continue
          if ((el.link && el.type !== 'group') || el.role === 'nav' || el.role === 'cta')
            problems.push(
              `${where}: a link, nav item or button never moves on hover (${a.effect}): give it a colour, fill or underline state`,
            )
          else if (!largeCard(el))
            problems.push(
              `${where}: ${a.effect} moves an element that is not a large card (a group, both sides >= 200 px): use the shadow (hover-lift, distance 0) or hover-zoom`,
            )
          else if (a.effect === 'hover-lift' && a.params?.distance > LIFT_MAX)
            problems.push(`${where}: hover-lift distance at most ${LIFT_MAX}`)
          else if (a.effect === 'hover-tilt' && (a.params?.angle ?? TILT_MAX) > TILT_MAX)
            problems.push(`${where}: hover-tilt angle at most ${TILT_MAX}`)
          else if (a.effect !== 'hover-lift' && a.effect !== 'hover-tilt')
            problems.push(
              `${where}: ${a.effect} on hover moves the card: use hover-lift or hover-tilt`,
            )
        }
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(p.elements)
  }
  return problems
}

/**
 * Scroll fade on decoration only (docs/spec/motion.md, 9.34, owner decision 2026-11-03):
 * a title, a body text, a button, a label, a figure, a content picture or a group that
 * holds content never fades as the page scrolls.
 */
export function scrollFadeProblems(t) {
  const problems = []
  if (!Array.isArray(t?.pages)) return problems
  for (const p of t.pages) {
    const walk = (els) => {
      for (const el of Array.isArray(els) ? els : []) {
        if (!el || typeof el !== 'object') continue
        const effects = [
          ...(el.animation ? [el.animation] : []),
          ...(Array.isArray(el.animations) ? el.animations : []),
        ]
        if (effects.some((a) => a?.effect === 'scroll-fade') && !isDecorative(el))
          problems.push(
            `page ${p.id} ${el.id}: scroll-fade on ${elementKind(el)}, which is content: a scroll fade is for decoration only (motion.md 9.34)`,
          )
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(p.elements)
  }
  return problems
}

export function repeatedIds(elements) {
  const seen = new Set()
  const repeated = new Set()
  const visit = (els) => {
    for (const el of els) {
      if (typeof el?.id === 'string') {
        if (seen.has(el.id)) repeated.add(el.id)
        seen.add(el.id)
      }
      if (el?.type === 'group' && Array.isArray(el.children)) visit(el.children)
    }
  }
  visit(elements)
  return [...repeated]
}

/**
 * The page and element rules shared by templates and documents. `minElements`
 * is the template floor (a template page needs at least two elements; a
 * document page may be empty); `usedAssets` collects the `asset:` images;
 * `uniqueIds` holds a template's element ids unique within each page.
 */
/**
 * Per-page motion limits (docs/spec/motion.md, 1.2 and 6.3): at most three loops a page,
 * at most three parallax layers (distinct depths) a section, each clearly visible (at least
 * PARALLAX_MIN_RATE of the scroll, its strength a fraction); a synced effect follows an
 * element of the page (9.7).
 */
function checkMotionLimits(errors, elements, i, size) {
  const effects = (el) => [
    ...(el.animation ? [el.animation] : []),
    ...(Array.isArray(el.animations) ? el.animations : []),
  ]
  const all = []
  const walk = (els) => {
    for (const el of els) {
      all.push(el)
      if (el.type === 'group' && Array.isArray(el.children)) walk(el.children)
    }
  }
  walk(elements)
  const loops = all.filter((el) => effects(el).some((a) => a?.trigger === 'loop')).length
  if (loops > 3) errors.push(`page ${i}: ${loops} looping elements, at most 3`)
  // a synced effect follows an element of the same page
  const ids = new Set(all.map((el) => el.id))
  for (const el of all)
    for (const a of effects(el))
      if (typeof a?.sync === 'string' && !ids.has(a.sync))
        errors.push(`page ${i}: ${el.id} syncs with "${a.sync}", which is not on the page`)
  const sections = elements.filter((el) => el.role === 'section')
  const layers = new Map()
  for (const el of all) {
    if (!effects(el).some((a) => a?.effect === 'scroll-parallax')) continue
    const mid = el.y + el.height / 2
    const band = sections.find((s) => s.y <= mid && s.y + s.height >= mid)
    const key = band?.id ?? ''
    if (!layers.has(key)) layers.set(key, new Set())
    layers.get(key).add(el.depth ?? `inferred ${el.id}`)
  }
  for (const [key, depths] of layers)
    if (depths.size > 3)
      errors.push(`page ${i}: ${depths.size} parallax layers in section "${key}", at most 3`)
  for (const { el, a, rate } of parallaxRates({ elements }, size)) {
    const strength = a.params?.strength
    if (strength !== undefined && !(Number.isFinite(strength) && strength > 0 && strength <= 1))
      errors.push(
        `page ${i}: ${el.id}: scroll-parallax strength ${strength} is not a fraction in 0–1`,
      )
    else if (rate < PARALLAX_MIN_RATE)
      errors.push(
        `page ${i}: ${el.id}: scroll-parallax moves ${Math.round(rate * 100)} px per 100 px of scroll, under ${Math.round(PARALLAX_MIN_RATE * 100)} (motion.md 6.3): remove it`,
      )
  }
}

export function validatePages(
  t,
  cat,
  {
    minElements,
    usedAssets = new Set(),
    fallbackFonts,
    requireRoles,
    uniqueIds,
    noCustom,
    noEmptyFrames,
  },
) {
  const errors = []
  const warnings = []
  if (!Array.isArray(t.pages) || !t.pages.length) {
    errors.push('pages required')
    return { errors, warnings }
  }
  // per-document view of the catalog that records which assets the pages use
  const catWithUsage = {
    ...cat,
    usedAssets,
    fallbackFonts,
    noCustom,
    noEmptyFrames,
    warnings,
    pageIds: new Set(t.pages.map((p) => p.id)),
    // each page's element ids, for in-page links (docs/spec/motion.md, 9.11)
    elementIds: new Map(
      t.pages.map((p) => {
        const ids = new Set()
        const walk = (els) => {
          for (const el of Array.isArray(els) ? els : []) {
            ids.add(el?.id)
            if (el?.type === 'group') walk(el.children)
          }
        }
        walk(p.elements)
        return [p.id, ids]
      }),
    ),
  }
  // a template's kind follows its category, a saved document says its own
  const kind = t.kind ?? KIND_OF_CATEGORY[t.category] ?? (t.category ? 'design' : undefined)
  const kindRoles = PAGE_ROLES_BY_KIND[kind]
  catWithUsage.kind = kind
  for (let i = 0; i < t.pages.length; i++) {
    const p = t.pages[i]
    if (!p.id) errors.push(`page ${i} missing id`)
    checkLayoutFields(errors, p, `page ${i}`, catWithUsage, true)
    if (
      p.height !== undefined &&
      !(typeof p.height === 'number' && p.height >= 300 && p.height <= 20000)
    )
      errors.push(`page ${i}: height must be a number in 300–20000`)
    if (p.name !== undefined && (typeof p.name !== 'string' || !p.name.trim()))
      errors.push(`page ${i}: name must be a non-empty string`)
    checkCustom(errors, p.custom, `page ${i}`, catWithUsage)
    if (p.role !== undefined) {
      if (!ALL_PAGE_ROLES.has(p.role)) errors.push(`page ${i}: unknown page role "${p.role}"`)
      else if (kindRoles && !kindRoles.has(p.role))
        errors.push(`page ${i}: page role "${p.role}" is not one of a ${kind}'s`)
    }
    if (
      p.transition !== undefined &&
      (!TRANSITIONS.has(p.transition?.effect) ||
        !(p.transition.duration >= 100 && p.transition.duration <= 3000) ||
        !validParams(p.transition.params))
    )
      errors.push(`page ${i}: invalid transition ${JSON.stringify(p.transition)}`)
    // the page camera (docs/spec/motion.md, 5.1)
    const cam = p.camera
    if (
      cam !== undefined &&
      !(
        cam &&
        CAMERA_MOVES.has(cam.move) &&
        (cam.amount === undefined ||
          (Number.isFinite(cam.amount) && cam.amount >= 0 && cam.amount <= 0.1)) &&
        (cam.duration === undefined ||
          (Number.isFinite(cam.duration) && cam.duration >= 0 && cam.duration <= 120000)) &&
        (cam.direction === undefined || CAMERA_DIRECTIONS.has(cam.direction))
      )
    )
      errors.push(`page ${i}: invalid camera ${JSON.stringify(cam)}`)
    if (Array.isArray(p.elements))
      checkMotionLimits(errors, p.elements, i, { width: t.width, height: p.height ?? t.height })
    // Advance Slide › After: how long the page shows before moving on by itself (ms)
    if (
      p.advanceAfter !== undefined &&
      !(Number.isFinite(p.advanceAfter) && p.advanceAfter >= 500 && p.advanceAfter <= 60000)
    )
      errors.push(`page ${i}: advanceAfter must be a number of ms in 500–60000`)
    checkFill(errors, p.background, `page ${i} background`)
    if (p.backgroundImage !== undefined)
      checkPictureFill(errors, p.backgroundImage, `page ${i} background`, catWithUsage)
    // an auto-layout page counts what its section groups hold
    const count = (els) =>
      els.reduce(
        (a, e) => a + (e?.type === 'group' && e.autoLayout ? count(e.children ?? []) : 1),
        0,
      )
    if (
      !Array.isArray(p.elements) ||
      (p.autoLayout ? count(p.elements) : p.elements.length) < minElements
    )
      errors.push(
        minElements > 0
          ? `page ${i}: needs at least ${minElements} elements`
          : `page ${i}: elements must be an array`,
      )
    else {
      p.elements.forEach((el) =>
        checkElement(errors, el, t.width, p.height ?? t.height, `page${i}`, catWithUsage),
      )
      if (requireRoles && !hasContentRole(p.elements))
        errors.push(`page ${i}: no element has a text or media role`)
      if (uniqueIds) {
        const repeated = repeatedIds(p.elements)
        if (repeated.length)
          errors.push(`page ${i}: element ids must be unique in a page: ${repeated.join(', ')}`)
      }
    }
  }
  // a full-width section fills its parent (docs/spec/auto-layout.md, Full-width sections fill)
  for (const f of fullWidthFindings({ ...t, kind }))
    if (f.action === 'fill')
      warnings.push({
        code: 'full-width-fixed',
        message: `page ${f.page}#${f.id}: as wide as the design but fixed in an auto-layout column, so it stops short on a wide screen; make it fill (tools/fill-full-width.mjs)`,
      })
  // a text never covers the text above it (docs/spec/auto-layout.md, No negative text gaps):
  // templates only, where the measured record is in the catalogue
  if (cat.TEXT_GAPS_MEASURED && (t.category === 'website' || t.category === 'mobile-app'))
    for (const f of textOverlapFindings(t, cat.TEXT_GAPS_MEASURED.get(t.id)))
      warnings.push({
        code: 'text-overlaps-previous',
        message: `page ${f.page}#${f.id}: pulled ${-f.margin} px up into the text above it (${f.prev}), its ink may cover that text; run node tools/no-negative-text-gap.mjs ${t.id} --write`,
      })
  return { errors, warnings }
}

/** Validate one saved design document (.glad content), separating errors from warnings. */
export function validateDocument(doc, cat) {
  const errors = []
  // schema 2 added text runs, schema 3 vertical alignment and hidden slides; older
  // documents are read as they are
  if (![1, 2, 3].includes(doc?.schema)) errors.push('schema must be 1, 2 or 3')
  if (typeof doc?.name !== 'string') errors.push('name must be a string')
  if (
    typeof doc?.width !== 'number' ||
    typeof doc?.height !== 'number' ||
    doc.width < 1 ||
    doc.height < 1
  )
    errors.push('bad dimensions')
  if (doc?.kind !== undefined && !['deck', 'site', 'app', 'design', 'video'].includes(doc.kind))
    errors.push(`unknown kind "${doc.kind}"`)
  // the design items the user chose (template-semantics.md, Visual styles); an old
  // whole-style `style` becomes `design` when the file loads
  const design = doc?.design
  if (
    design !== undefined &&
    !(
      design &&
      design.items &&
      typeof design.items === 'object' &&
      Object.entries(design.items).every(
        ([k, v]) => DESIGN_ITEMS.includes(k) && typeof v === 'string' && v.length > 0,
      ) &&
      Number.isFinite(design.version) &&
      (design.photoColour === undefined || design.photoColour === true)
    )
  )
    errors.push(
      `design needs items (an option id for any of ${DESIGN_ITEMS.join(', ')}) and a version`,
    )
  // the motion seed and what auto-animate chose (docs/spec/motion.md, 1.9)
  const motion = doc?.motion
  if (
    motion !== undefined &&
    !(
      motion &&
      typeof motion === 'object' &&
      (motion.seed === undefined || typeof motion.seed === 'string') &&
      (motion.family === undefined || typeof motion.family === 'string') &&
      (motion.palette === undefined ||
        (Array.isArray(motion.palette) && motion.palette.every((x) => typeof x === 'string'))) &&
      (motion.version === undefined || Number.isFinite(motion.version)) &&
      // a website's or app's motion policy (docs/spec/motion.md, 9.27)
      (motion.policy === undefined ||
        ['never', 'hover-only', 'system', 'always'].includes(motion.policy))
    )
  )
    errors.push(
      'motion needs a seed, family and version of the right types, a list palette and a policy of never, hover-only, system or always',
    )
  // a document may use device fonts and an imported deck its author's (warnings);
  // only templates are held to the GladOffice fonts
  const pages = validatePages(doc ?? {}, cat, { minElements: 0, fallbackFonts: true })
  // a hover that moves a link or a small element (motion.md, 9.31): a warning in a document
  const moving = hoverMotionProblems(doc).map((message) => ({ code: 'motion', message }))
  return { errors: [...errors, ...pages.errors], warnings: [...pages.warnings, ...moving] }
}
