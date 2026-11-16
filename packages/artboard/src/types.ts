// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
/**
 * Artboard document model (Apache-2.0). All coordinates are page-space pixels. `x`/`y` are the
 * element's top-left corner before rotation; rotation is degrees clockwise around the
 * element center. Group children use coordinates relative to the group's top-left.
 */
import type { ElementRole, PageRole, SectionKind } from './roles'
import type { EasingId } from './animation/easing'
import type { ElementComposite } from './animation/clip-shape'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import type { DocMotion, FilmSettings } from './types-motion'
export type { DocMotion, FilmSettings, MotionPolicy } from './types-motion'
import type { AssetRig, AssetSwatch, SwatchRefs } from './types-asset'
export type { AssetBone, AssetRig, AssetSwatch, SwatchRefs } from './types-asset'

export type Fill = string | GradientFill

interface GradientStop {
  color: string
  /** 0..1 position along the gradient axis */
  offset: number
}

export interface GradientFill {
  type: 'linear' | 'radial'
  /** degrees, CSS convention (0 = to top), linear only */
  angle: number
  stops: GradientStop[]
}

/** PowerPoint's pattern fill: a preset (`a:pattFill prst`, utils/patterns.ts) in two colours */
export interface PatternFill {
  preset: string
  fg: string
  bg: string
}

/** a page's background picture (Format Background) */
export interface BackgroundImage {
  src: string
  mode: 'stretch' | 'tile'
  /** tile: one tile's size in page px (default: the picture's own size) */
  tile?: { width: number; height: number }
  /** 0 (opaque) to 1 */
  transparency?: number
  /** a procedural texture: how `src` was made (docs/spec/editors.md, Shades and procedural textures) */
  texture?: TextureSpec
}

export const TEXTURE_KINDS = [
  'paper',
  'fibre',
  'concrete',
  'linen',
  'wood',
  'metal',
  'noise',
  'terrazzo',
  'halftone',
  'riso',
] as const
export type TextureKind = (typeof TEXTURE_KINDS)[number]
export type TextureBlend = 'normal' | 'multiply' | 'overlay'

/** a procedural texture's settings; the same settings always make the same tile */
export interface TextureSpec {
  kind: TextureKind
  /** integer 0–9999 */
  seed: number
  /** 0.25–4: the tile is 256 × scale × the design scale px */
  scale: number
  /** 0–1: how strongly the marks show */
  contrast: number
  /** the marks' colour and the ground's; absent: white to black, tinted by `base` */
  colors?: [ink: string, ground: string]
  blend: TextureBlend
  /** 0–1: the texture over `base` */
  opacity: number
  /** the colour under the texture when it was made; 'transparent' gives a translucent tile */
  base: string
}

/** a ramp of shades made from one colour (docs/spec/editors.md, Shades) */
export interface ColorRamp {
  /** the colour it was made from (one of `colors`) */
  base: string
  /** darkest first */
  colors: string[]
}

/** PowerPoint's Glow, Soft Edges and Reflection on shapes and pictures (schema 3) */
export interface Effects {
  /** a coloured halo `size` px wide around the element */
  glow?: { color: string; size: number }
  /** px the edges fade over */
  softEdge?: number
  /** a mirrored copy below: `size` 0–1 of the height, `distance` px, `transparency` 0–1 */
  reflection?: { size: number; distance: number; transparency: number }
}

export interface Shadow {
  x: number
  y: number
  blur: number
  color: string
  /** PowerPoint's inner shadow: cast inside the edges (schema 3) */
  inner?: boolean
  /** a perspective silhouette (schema 3): scale (1 = 100 %; `sy` < 0 lays it on the
   * ground) and skew (degrees) around `align` (t, b, l, r, tl, tr, bl, br, ctr; b) */
  sx?: number
  sy?: number
  kx?: number
  ky?: number
  align?: string
}

/**
 * where clicking an element goes: another page of this document (or an element of it, such
 * as a section: docs/spec/motion.md, 9.11, In-page links), or a URL. An app's page link may
 * carry the transition the screen arrives with when reached through it (9.18).
 */
export type ElementLink =
  { page: string; element?: string; transition?: LinkTransition } | { url: string }

/**
 * The arrival a page link plays in an exported app (docs/spec/motion.md, 9.20): a page
 * transition, its duration (ms; else the transition's own) and options
 */
export interface LinkTransition {
  effect: TransitionEffect
  duration?: number
  params?: Record<string, number | string | boolean>
}

export type AnimationEffect =
  | 'fade'
  | 'fly-left'
  | 'fly-right'
  | 'fly-up'
  | 'fly-down'
  | 'zoom'
  | 'wipe'
  | 'typewriter'
  /** a figure's number rolls up from 0 while it fades in (animation/countup.ts) */
  | 'count-up'
  /** media only: PowerPoint's Play, Pause and Stop media animations */
  | 'play'
  | 'pause'
  | 'stop'
  /** emphasis: plays and returns to the element as it is */
  | 'pulse'
  | 'spin'
  | 'grow'
  | 'teeter'
  /** exit: plays and leaves the element hidden */
  | 'disappear'
  | 'fade-out'
  | 'fly-out-down'
  | 'fly-out-up'
  | 'fly-out-left'
  | 'fly-out-right'
  | 'wipe-out'
  | 'zoom-out'
  | 'shrink-turn'
  /** a motion path: the element travels along `ElementAnimation.path` */
  | 'path'
  /** websites: moves by the element's depth as its section scrolls past (trigger `scroll`) */
  | 'scroll-parallax'
  /** batch 1, part 1 (docs/spec/motion.md, 9.7): springs and handmade entrances */
  | 'rise'
  | 'scale-in'
  | 'drop'
  | 'squash-pop'
  | 'stop-motion'
  | 'stamp'
  | 'tape'
  | 'cutout-drop'
  /** drawing lines: strokes, text marks and routes */
  | 'draw-on'
  | 'line-boil'
  | 'underline-draw'
  | 'highlighter'
  | 'route-draw'
  /** loops (trigger `loop`; `sheen` also plays once) */
  | 'float'
  | 'rotate-loop'
  | 'heartbeat'
  | 'sheen'
  /** websites and apps: trigger `hover` */
  | 'hover-lift'
  | 'hover-zoom'
  | 'hover-fill'
  | 'hover-underline'
  /** the humour families (docs/spec/motion.md, 3.12 and 9.8) */
  | 'window-drag'
  | 'popup-slam'
  | 'wordart-bounce'
  | 'caption-slam'
  | 'crash-zoom'
  | 'annotate'
  | 'tier-drop'
  | 'chat-pop'
  | 'danmaku'
  | 'deep-fry'
  | 'blink'
  | 'rainbow-cycle'
  | 'glitter'
  | 'stuck-progress'
  | 'hourglass'
  | 'fireworks'
  | 'cursor-trail'
  /** masks and pictures, text and numbers, material reveals and assembly signatures (docs/spec/motion.md, 9.9) */
  | 'iris'
  | 'diagonal-wipe'
  | 'blinds'
  | 'torn-reveal'
  | 'focus-in'
  | 'colour-in'
  | 'ken-burns'
  | 'polaroid'
  | 'film-develop'
  | 'spotlight'
  | 'light-sweep'
  | 'text-rise'
  | 'text-blur'
  | 'text-pop'
  /** one text showing several words in turn (docs/spec/motion.md, 9.35) */
  | 'word-swap'
  | 'track-in'
  | 'odometer'
  | 'flip-board'
  | 'decode'
  | 'chalk-write'
  | 'neon-on'
  | 'ink-roll'
  | 'brush-reveal'
  | 'hatch-in'
  | 'scribble-in'
  | 'ink-bleed'
  | 'plate-register'
  | 'layer-stack'
  | 'fold-up'
  | 'grid-slide'
  | 'grid-push'
  | 'parts-reveal'
  | 'fan-reveal'
  | 'blueprint-build'
  | 'glass-focus'
  | 'block-slam'
  /** batch 2 (docs/spec/motion.md, 9.10): charts, orders, particles and ambient, morph */
  | 'chart-grow'
  | 'progress-fill'
  | 'bar-race'
  | 'card-flip'
  | 'confetti'
  | 'fall-loop'
  | 'twinkle'
  | 'breeze'
  | 'shape-morph'
  /**
   * batch 3, the app and material half (docs/spec/motion.md, 9.12): the press (trigger
   * `hover`), a nested zoom loop and the material signatures
   */
  | 'tap-press'
  | 'infinite-zoom'
  | 'carve'
  | 'drip'
  | 'build-up'
  | 'mesh-drift'
  | 'film-burn'
  /** batch 3, the scroll half (docs/spec/motion.md, 9.11): websites, trigger `scroll` */
  | 'scroll-scrub'
  | 'pin-scrub'
  | 'sticky-stack'
  | 'h-scroll'
  | 'fixed-backdrop'
  | 'scroll-theme'
  | 'scroll-fade'
  | 'scroll-value'
  /** batch 3: a ticker (trigger `loop`) and a tilting card (trigger `hover`) */
  | 'marquee'
  | 'hover-tilt'
  /** the gallery effects (docs/spec/motion.md, 9.13); the group ones play on its children */
  | 'radial-stagger'
  | 'ripple-ring'
  | 'quake'
  | 'needle-sweep'
  | 'neon-strike'
  | 'skew-settle'
  | 'deal'
  | 'explode'
  | 'callout-draw'
  | 'inscribe'
  | 'pendulum'
  | 'fire-flicker'
  | 'lamp-flicker'
  | 'letters-converge'
  | 'slider-reveal'
  | 'row-build'
  /** batch 4 (docs/spec/motion.md, 9.14): shader backgrounds, the turntable, variable axes */
  | 'shader-bg'
  | 'turntable-3d'
  | 'axis-morph'
  | 'axis-lens'
  /** the signature effects (docs/spec/motion.md, 9.17) */
  | 'stitch'
  | 'weave'
  | 'pull-print'
  | 'cut-unfold'
  | 'fold-unfold'
  | 'tile-flip'
  | 'lead-light'
  | 'pattern-grow'
  | 'backlight'
  | 'halftone-develop'
  | 'dab-in'
  | 'spray-in'
  | 'pixel-resolve'
  | 'paint-fill'
  | 'key-block'
  | 'iso-build'
  | 'glitch-in'
  | 'crt-on'
  | 'smear-in'
  | 'stomp'
  | 'scroll-unroll'
  /** gaps the flagship designers found (docs/spec/motion.md, 9.20) */
  | 'blur-in'
  | 'wiggle'
  | 'shake'
  | 'glow-up'
  /** a video's custom motion: keyframes in `params.kf` (docs/spec/video.md, 5) */
  | 'keyframes'

/** an animation effect, played in present mode and exported HTML */
export interface ElementAnimation {
  effect: AnimationEffect
  /** ms */
  duration: number
  /** ms after the previous animation of the same trigger group starts */
  delay: number
  /**
   * 'auto': plays when the page appears (a website: when scrolled into view) · 'click':
   * waits for a click / next key · 'loop': repeats after the automatic sequence until the
   * page leaves · 'hover': plays while the pointer is over the element or it has keyboard
   * focus (websites and apps) · 'scroll': follows the scroll position (websites) (motion.md, 1.9)
   */
  trigger: 'auto' | 'click' | 'loop' | 'hover' | 'scroll'
  /** play order on the page (ascending) */
  order: number
  /** effect `path`: SVG path data (M, L, C, Z) in page px from the element's position */
  path?: string
  /** a text box's effect plays paragraph by paragraph (PowerPoint's Sequence › By Paragraph) */
  byParagraph?: boolean
  /** the effect's parameters where they differ from its defaults (animation/effects) */
  params?: Record<string, number | string | boolean>
  /** a named easing (EASING_IDS), steps(n) or cubic-bezier(…), not the effect's own */
  easing?: EasingId
  /**
   * the id of an element on the same page whose effect this one follows in time: it
   * starts with it, or when a route-draw's head reaches this element (docs/spec/motion.md, 9.7)
   */
  sync?: string
  /** a text effect's segments: lines, words or graphemes (docs/spec/motion.md, 1.9) */
  split?: 'line' | 'word' | 'grapheme'
  /**
   * an automatic step's start, ms on the page's (a video scene's) clock: it starts then
   * whatever its order, delay, sync and its element's time; a later step without one
   * counts its delay from it (docs/spec/video.md, 1, Absolute starts)
   */
  at?: number
  /** the sound it plays when it starts (docs/spec/sound-effects.md); automatic and click steps only */
  sound?: EffectSound
}

/**
 * A sound an effect or a page's transition plays (docs/spec/sound-effects.md): a built-in
 * sound's id (`@gladoffice/music-core/sfx`), or one an opened file brought, kept as it came
 */
export type EffectSound = SfxId | ImportedSound

/** a sound from an opened file: its file name and its bytes as a `data:audio/…;base64,` URL */
export interface ImportedSound {
  name: string
  src: string
}

/** a page camera move (docs/spec/motion.md, 5.1): the elements move by their depth */
export interface PageCamera {
  /** `push-in`, `pull-out` and `depth-parallax`: docs/spec/motion.md, 9.7 */
  move: 'drift' | 'push-in' | 'pull-out' | 'depth-parallax'
  /** the move of a layer at depth ±1, as a share of the page width (0.01); push-in and
   * pull-out: the page plane's scale change (0.05, 0.06) */
  amount?: number
  /** ms; default: the automatic sequence plus 4 s, or the page's own time */
  duration?: number
  /** which way the camera travels; default: chosen from the document's seed */
  direction?: 'right' | 'left' | 'up' | 'down'
}

/** PowerPoint's slide transitions the show plays (`random` picks one each time) */
export type TransitionEffect =
  | 'fade'
  | 'push'
  | 'zoom'
  | 'wipe'
  | 'split'
  | 'circle'
  | 'cover'
  | 'uncover'
  | 'dissolve'
  | 'random'
  /** PowerPoint's Morph: what the slides share moves between them (a fade elsewhere) */
  | 'morph'
  /** batch 1 (docs/spec/motion.md, 9.7): PowerPoint plays its nearest transition */
  | 'parallax-push'
  | 'brush-wipe'
  | 'plate-slide'
  | 'eraser-wipe'
  | 'grid-push'
  /** the kitsch family's (docs/spec/motion.md, 3.12): PowerPoint 2003's checkerboard, blinds, newsflash */
  | 'checkerboard'
  | 'blinds-tr'
  | 'newsflash'
  /** batch 2 (docs/spec/motion.md, 2.11): PowerPoint 2010 and 2013's, then signatures */
  | 'zoom-through'
  | 'page-curl'
  | 'curtains'
  | 'ripple'
  | 'gallery'
  | 'conveyor'
  | 'cube'
  | 'press'
  | 'pop-up-page'
  | 'ink-wipe'
  | 'torn-paper'
  | 'seam'
  | 'shutter'
  | 'pixel-dissolve'
  | 'scroll-roll'
  | 'whip-pan'
  /** batch 3 (docs/spec/motion.md, 9.12): Material's app transitions and the film burn */
  | 'shared-axis'
  | 'container-transform'
  | 'fade-through'
  | 'film-burn'

interface PageTransition {
  effect: TransitionEffect
  /** ms */
  duration: number
  /** the transition's parameters (docs/spec/motion.md, 9.12: `shared-axis`'s `axis` x, y, z) */
  params?: Record<string, number | string | boolean>
}

/** when an element shows on its scene's clock, ms (docs/spec/video.md, 1) */
export interface ElementTime {
  start?: number
  end?: number
}

/** a sound on a video's audio lanes, on the video's clock (docs/spec/video.md, Audio tracks) */
export interface AudioClip {
  id: string
  /** the lane it sits on */ track: 'music' | 'sfx' | 'voice'
  /** a built-in sound's id (`@gladoffice/music-core/sfx`), or audio bytes as a data URL */
  src: SfxId | string
  name: string
  /** ms on the video's clock when it starts */
  start: number
  /** ms played (after `offset`); a looped clip repeats its source to fill it */
  duration: number
  /** ms into the source where playing starts (trim) */
  offset?: number
  /** 0 to 1, absent 1 */
  volume?: number
  /** ms */ fadeIn?: number
  fadeOut?: number
  loop?: boolean
  /** background music from the library: the piece's id (as `MediaElement.music`) */
  piece?: string
  /** the music's tempo, beats a minute (20–300): the timeline's beat grid (docs/spec/video.md, 3) */
  bpm?: number
  /** beats in a bar (1–16, absent 4): the meter's numerator */
  beatsPerBar?: number
  /** ms into the piece where `src` begins (the music picker's start trim, absent 0): the beat grid's origin */
  pieceStart?: number
}

/** a caption on a video's clock, ms (docs/spec/video.md, 10) */
export interface CaptionCue {
  id: string
  start: number
  /** after `start`, at least 200 ms */
  end: number
  /** at most 500 characters; \n breaks a line */
  text: string
}

/** how a video's captions look (docs/spec/video.md, 10); document content, never chrome */
export interface CaptionStyle {
  /** the font family; absent: the document's body font */
  font?: string
  /** a share of the frame's short side, 0.02 to 0.12; absent 0.05 */
  size?: number
  /** the text colour; absent #FFFFFF */
  color?: string
  /** behind the text: a dark translucent plate (absent), a dark outline, or nothing */
  background?: 'plate' | 'outline' | 'none'
  /** where the captions sit; absent bottom */
  position?: 'bottom' | 'top'
}

/** a video's one caption track, sorted by start and never overlapping (docs/spec/video.md, 10) */
export interface Captions {
  cues: CaptionCue[]
  style?: CaptionStyle
}

/** what the document is, which decides how it exports and presents */
export type DocKind = 'deck' | 'site' | 'app' | 'design' | 'video'

/**
 * What a decoration element (one without a `role`) is, so a visual style can restyle it
 * (docs/spec/template-semantics.md, Visual styles): the page's ground, an accent
 * shape, a card or panel, a divider rule, a border, an ornamental line, a connector, an
 * ornament piece, the page's texture (a full-bleed element at the bottom of the page) or
 * part of an illustration (chart, icon and seam strokes), which a style never restyles
 */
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
] as const
export type DecoKind = (typeof DECO_KINDS)[number]

/** the kind of an ornament piece (`deco: 'ornament'`), swapped like for like by a style */
export const ORNAMENT_KINDS = ['corner', 'divider', 'sticker', 'edge', 'frame'] as const
export type OrnamentKind = (typeof ORNAMENT_KINDS)[number]

/** the eleven items of a visual style, each set to an option of its own */
export const STYLE_ITEMS = [
  'colour',
  'fonts',
  'lines',
  'shapes',
  'layout',
  'motion',
  'texture',
  'ornaments',
  'icons',
  'charts',
  'photos',
] as const
export type StyleItem = (typeof STYLE_ITEMS)[number]

/**
 * The design items the editors change one at a time (docs/spec/editors.md, Changing design
 * items): a style's items without texture, ornaments and layout
 */
export const DESIGN_ITEMS = [
  'colour',
  'fonts',
  'lines',
  'shapes',
  'icons',
  'charts',
  'photos',
  'motion',
] as const
export type DesignItem = (typeof DESIGN_ITEMS)[number]

/**
 * The colour roles of a scheme (docs/spec/editors.md, Light and dark colours); the same roles
 * as stylepick's colour sets
 */
export const SCHEME_ROLES = [
  'ground',
  'text',
  'primary',
  'surface',
  'muted',
  'accent',
  'accent2',
  'line',
] as const
export type SchemeRole = (typeof SCHEME_ROLES)[number]
export type SchemeName = 'light' | 'dark'
/** one set: each role's colour as `#rrggbb` */
export type SchemeSet = Record<SchemeRole, string>
/** both colour schemes of a document; `shown`: the set its own colours are written in */
export interface ColorScheme {
  light: SchemeSet
  dark: SchemeSet
  /** absent: light */
  shown?: SchemeName
  /**
   * The other set's colours written out once (`schemeColourMap`, docs/spec/editors.md, Light
   * and dark colours): per page id, per element id (`''` the page), per kind, each shown
   * colour (`#rrggbb`) → the other set's. Absent: worked out when exported.
   */
  map?: SchemeColourMap
}

/** per page id, per element id (`''` the page), per kind: shown `#rrggbb` → other `#rrggbb` */
export type SchemeColourMap = Record<
  string,
  Record<string, Partial<Record<'text' | 'fill' | 'panel', Record<string, string>>>>
>

/**
 * The realistic drawn kinds: real thread, cord and hardware drawn in layers of shading
 * (docs/spec/editors.md, Drawn and compound lines). They are their own pattern: dash and
 * compound do not apply.
 */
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
] as const
export type LayeredStrokeKind = (typeof LAYERED_STROKE_KINDS)[number]

/** a drawn line (schema 3): generated from `strokeParams` with a seed from the element id */
export const STROKE_KINDS = [
  'hand-drawn',
  'yarn',
  'stitch',
  'chalk',
  'woodcut',
  'brush',
  'crayon',
  ...LAYERED_STROKE_KINDS,
] as const
export type StrokeKind = (typeof STROKE_KINDS)[number]

/** a drawn line's parameters, each 0–1 (`segment`: a stitch's length to the width; 0 = continuous) */
export const STROKE_PARAMS = ['wobble', 'pressure', 'grain', 'taper', 'segment'] as const
export interface StrokeParams {
  wobble: number
  pressure: number
  grain: number
  taper: number
  segment: number
}

/** PowerPoint's compound line types (`a:ln cmpd`); single when absent */
export type StrokeCompound = 'dbl' | 'thickThin' | 'thinThick' | 'tri'

interface ElementBase extends ElementComposite {
  id: string
  x: number
  y: number
  width: number
  height: number
  /** degrees clockwise around center */
  rotation: number
  /** 0..1 */
  opacity: number
  locked?: boolean
  hidden?: boolean
  /** drawn by a PowerPoint slide master or layout: Hide background graphics hides it */
  master?: boolean
  name?: string
  link?: ElementLink
  /** the first animation effect */
  animation?: ElementAnimation
  /** further effects on the same element (Add Animation), each with its own timing */
  animations?: ElementAnimation[]
  /**
   * how far the element is from the page plane, −1 far … 1 near, null fixed; absent:
   * inferred (docs/spec/motion.md, 5.2; animation/depth.ts)
   */
  depth?: number | null
  /** what the element is for (docs/spec/template-semantics.md, Roles); none: decoration */
  role?: ElementRole
  /** with role `section`: the band of a web page it is */
  section?: SectionKind
  /** what a decoration element is for a visual style (never together with `role`) */
  deco?: DecoKind
  /** with `deco: 'ornament'`: the kind of piece */
  ornamentKind?: OrnamentKind
  /**
   * the top-level properties the user set by hand ('fill', 'fontFamily', 'animation'…;
   * 'runs' for the text runs' own formatting): a style leaves them as they are. Only user
   * edits add to it; templates never carry it (utils/custom.ts)
   */
  custom?: string[]
  /** how it sits in its parent: sizing, margin, constraints (docs/spec/auto-layout.md) */
  layout?: LayoutChild
  /**
   * when it shows on its scene's clock, ms, in a video document (docs/spec/video.md, 1):
   * from `start` (absent: 0) until `end` (absent: the scene's end); other kinds keep it
   */
  time?: ElementTime
  /** false: never motion-blurred in a video's export (docs/spec/motion/film-post.md, 11.1) */
  motionBlur?: false
  /** what the tablet and phone widths change (websites; docs/spec/auto-layout.md) */
  responsive?: Responsive
  /**
   * design chrome (docs/spec/auto-layout.md, Apps): a phone's status bar drawn in the design.
   * The editor, PNG and PDF draw it; the HTML export and Present never do (the device draws its own)
   */
  chrome?: 'status-bar'
}

// ───────────────────────── auto layout and breakpoints (docs/spec/auto-layout.md)

/** a group (or a page) that lays out its children in a row or a column */
export interface AutoLayout {
  direction: 'row' | 'column'
  /** px between children on the main axis */
  gap: number
  /** px between lines when wrapping; absent: `gap` */
  lineGap?: number
  /** px inside the group's edges */
  padding: Insets
  /** rows only: children flow onto further lines when they do not fit */
  wrap?: boolean
  /** cross axis */
  align: 'start' | 'center' | 'end' | 'stretch'
  /** main axis */
  justify: 'start' | 'center' | 'end' | 'space-between'
  /** a row that scrolls sideways with snapping instead of wrapping (Mobile patterns) */
  swipe?: boolean
}

export interface Insets {
  t: number
  r: number
  b: number
  l: number
}

export type Sizing = 'fixed' | 'fill' | 'hug'
export type HConstraint = 'left' | 'right' | 'left-right' | 'center' | 'scale'
export type VConstraint = 'top' | 'bottom' | 'top-bottom' | 'center' | 'scale'

/** how an element sits in its parent (auto layout or absolute) */
export interface LayoutChild {
  /** absent: 'fixed' */
  width?: Sizing
  /** absent: 'fixed' (text: 'hug'); 'ratio': the stored width:height ratio */
  height?: Sizing | 'ratio'
  /** with 'fill' on the main axis: its share of the free space; absent 1 */
  grow?: number
  minWidth?: number
  maxWidth?: number
  /** a hugging element is at least this tall (a section keeps its design height) */
  minHeight?: number
  /** with height 'ratio': width / height instead of the stored one (art direction) */
  ratio?: number
  /** px outside the child */
  margin?: Insets
  /** out of the auto layout: placed by its constraints */
  absolute?: boolean
  /**
   * a child kept in the viewport: `top` or `bottom` of the page as it scrolls (a top bar, a
   * tab bar; sticky), `stay` where it was designed on the screen (a floating button; fixed)
   */
  pin?: 'top' | 'bottom' | 'stay'
  constraints?: { h: HConstraint; v: VConstraint }
}

export type Breakpoint = 'tablet' | 'phone'

/** what a breakpoint changes; everything else is inherited */
export interface LayoutOverride {
  hidden?: boolean
  order?: number
  x?: number
  y?: number
  width?: number
  height?: number
  layout?: Partial<LayoutChild>
  autoLayout?: Partial<AutoLayout>
  fontSize?: number
  align?: TextAlign
  /** an auto-layout group of links drawn as a menu button */
  collapse?: boolean
  /** text: line height */
  lineHeight?: number
  /** a stack of heading-and-text pairs drawn as an accordion */
  accordion?: boolean
  /** pages: the id of the call to action repeated in a sticky bar */
  ctaBar?: string
}

export type Responsive = Partial<Record<Breakpoint, LayoutOverride>>

export type TextAlign = 'left' | 'center' | 'right' | 'justify'
type TextTransform = 'none' | 'uppercase' | 'lowercase' | 'capitalize'
type ListStyle = 'none' | 'bullet' | 'number'

/** PowerPoint's numbering styles (`buAutoNum type`) */
export type NumberStyle =
  | 'arabicPeriod'
  | 'arabicParenR'
  | 'alphaLcPeriod'
  | 'alphaUcPeriod'
  | 'alphaLcParenR'
  | 'romanLcPeriod'
  | 'romanUcPeriod'

/** the base-style fields a run may override */
export type TextRunStyle = Partial<
  Pick<
    TextElement,
    | 'fontFamily'
    | 'fontSize'
    | 'fontWeight'
    | 'fontStretch'
    | 'italic'
    | 'underline'
    | 'strike'
    | 'color'
    | 'letterSpacing'
    | 'baseline'
    | 'textTransform'
  >
> & {
  /** a link on the run (schema 3): `page:<page id>` or a web address */
  href?: string
  /** a highlight colour behind the run (PowerPoint's Text Highlight Color) */
  highlight?: string
}

/** a stretch of text with optional overrides of the element's base style */
export interface TextRun extends TextRunStyle {
  text: string
}

/** the properties a paragraph may set for itself (schema 3); absent = the box's */
export interface ParagraphProps {
  /**
   * Resolved imported list marker, separate from editable text; positions in px. A
   * numbered one keeps its PowerPoint scheme (`buAutoNum` type) and start: its number is
   * counted again where it draws (`paragraphMarkers`), `text` is the number it had. A
   * `soft` one is the line after a soft break (`<a:br>`): no marker, and the count goes on.
   */
  marker?: TextRun & {
    x: number
    indent: number
    image?: string
    width: number
    height: number
    numType?: string
    startAt?: number
    soft?: boolean
  }
  align?: TextAlign
  /** px */
  spaceBefore?: number
  /** px */
  spaceAfter?: number
  /** list indent level, 0–8 (1.4 em per level) */
  level?: number
  /** right to left (PowerPoint's paragraph direction); left to right when absent */
  rtl?: boolean
}

/** one line of the element's text (lists number paragraphs) */
export interface TextParagraph extends ParagraphProps {
  runs: TextRun[]
}

export interface TextElement extends ElementBase {
  type: 'text'
  /** plain text; \n for line breaks. Always the paragraphs' run texts joined by \n */
  text: string
  /**
   * per-run styling (docs/spec/editors.md, Rich text). Absent when no run overrides the
   * base style; kept canonical by `src/text/runs.ts`.
   */
  paragraphs?: TextParagraph[]
  fontFamily: string
  fontSize: number
  fontWeight: number
  /**
   * the width, % of the face's normal width (CSS font-stretch), 50–200; 100 when absent.
   * Draws in a family hosted with a width axis (docs/spec/editors.md, Font width and variable axes)
   */
  fontStretch?: number
  /**
   * other variable-font axes by tag (font-variation-settings), e.g. { CASL: 1, slnt: -8 };
   * never wght, wdth or ital (their own fields)
   */
  fontVariation?: Record<string, number>
  italic: boolean
  underline: boolean
  strike: boolean
  /** superscript or subscript (a run's own, usually; schema 3) */
  baseline?: 'none' | 'super' | 'sub'
  align: TextAlign
  /** multiplier, e.g. 1.2 */
  lineHeight: number
  /** em units, e.g. 0.05 */
  letterSpacing: number
  color: string
  textTransform?: TextTransform
  listStyle?: ListStyle
  shadow?: Shadow
  /** text background highlight */
  backgroundColor?: string
  /** stroke/outline */
  strokeColor?: string
  strokeWidth?: number
  /** when true, height follows content (the default for new text) */
  autoHeight?: boolean
  /**
   * PowerPoint's Shrink text on overflow (a fixed-height box, schema 3): sizes stay nominal
   * and the box draws at `fontScale` (0–1) with `lnSpcReduction` (0–0.2) off the line height
   */
  autofit?: 'shrink'
  fontScale?: number
  lnSpcReduction?: number
  /** WordArt's text warp (PowerPoint's `prstTxWarp` preset and its adjustments; schema 3) */
  warp?: { preset: string; adj?: Record<string, number> }
  /** internal margins between the box and its text, px (schema 3); none when absent */
  insets?: { l: number; t: number; r: number; b: number }
  /** false: paragraphs stay on one line (PowerPoint's Wrap text in shape off; schema 3) */
  wrap?: boolean
  /** where the text sits in a fixed-height box (schema 3); top when absent */
  verticalAlign?: 'top' | 'middle' | 'bottom'
  /** a bulleted list's symbol, colour and size (% of the text) (schema 3) */
  bulletChar?: string
  bulletColor?: string
  bulletSize?: number
  /** a numbered list's style and first number (schema 3) */
  numberStyle?: NumberStyle
  numberStart?: number
  /** text direction (schema 3): rotated 90°, 270°, or letters stacked upright */
  vertical?: 'vert' | 'vert270' | 'stacked'
  /** text in columns (schema 3), 2–16, filled one after the other; `columnGap` in px */
  columns?: number
  columnGap?: number
  /** the box shows a field instead of its text: the page's number, or today's date */
  field?: 'slide-number' | 'date'
  /** a date box's PowerPoint field type when not datetime1 (datetime2–datetime13: a long
   * date, a time), written back so the box keeps its format */
  fieldType?: string
  /** one of the Header and Footer boxes */
  footer?: 'date' | 'text' | 'number'
  /** a layout placeholder: its prompt shows on the canvas while it is empty (schema 3) */
  placeholder?: PlaceholderRole
  /** a website nav link's hover and active-page device (docs/spec/motion.md, 9.30) */
  navState?: NavState
}

/** the nav-state devices (docs/spec/motion.md, 9.30) */
export const NAV_STYLES = [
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
] as const
export type NavStyle = (typeof NAV_STYLES)[number]

/**
 * One device for a nav link's hover and its active page, drawn on the link's runs: `color`
 * is its accent (the text colour when absent), `active` marks the link of its own page
 */
export interface NavState {
  style: NavStyle
  active?: boolean
  color?: string
}

export type PlaceholderRole = 'title' | 'subtitle' | 'body' | 'body2' | 'heading' | 'heading2'

/** a slide layout: where its placeholders sit (docs/spec/editors.md, Layouts) */
export interface SlideLayout {
  id: string
  name: string
  placeholders: {
    role: PlaceholderRole
    x: number
    y: number
    width: number
    height: number
    /** px */
    fontSize: number
    fontWeight?: number
    align?: TextAlign
    verticalAlign?: 'top' | 'middle' | 'bottom'
  }[]
}

/** a review comment on a page (docs/spec/editors.md, Comments) */
export interface PageComment {
  id: string
  author: string
  text: string
  /** ISO time */
  at: string
  /** where its badge sits, page px */
  x: number
  y: number
}

/** a section of a deck (PowerPoint's Sections) */
export interface Section {
  id: string
  name: string
  /** the page id of its first slide */
  start: string
  /** its slides are folded away in the rail */
  collapsed?: boolean
}

/** a slide master or one of its layouts, edited in Slide Master view */
export interface MasterPage {
  id: string
  name: string
  kind: 'master' | 'layout'
  /** a layout page: the `SlideLayout` it stands for */
  layout?: string
  /** a layout with a background of its own (else it shows the master's) */
  ownBackground?: boolean
  /** a layout that does not show the master's shapes (PowerPoint's showMasterSp="0") */
  hidesMaster?: boolean
  /** its background, its own shapes and its placeholder boxes (role and prompt) */
  page: Page
}

export interface ImageFilters {
  brightness: number // 100 = neutral
  contrast: number // 100
  saturate: number // 100
  blur: number // px, 0
  grayscale: number // 0..100
  sepia: number // 0..100
  hueRotate: number // deg, 0
}

export const NEUTRAL_FILTERS: ImageFilters = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  hueRotate: 0,
}

/** PowerPoint picture colour effects; colours are resolved #RRGGBB or #RRGGBBAA. */
export type ImageRecolor =
  | { kind: 'grayscale' }
  | { kind: 'duotone'; colors: [string, string] }
  | { kind: 'biLevel'; threshold: number }
  | { kind: 'clrChange'; from: string; to: string; useA: boolean }

export interface ImageElement extends ElementBase, Effects {
  type: 'image'
  /** data URL, blob URL or https URL; empty string = placeholder frame */
  src: string
  /**
   * the template library picture it shows (its file name in the library), kept so the
   * picture library can offer pictures for its slot (docs/spec/editors.md, Pictures for a
   * style); dropped when the picture is replaced by another source
   */
  picture?: string
  /**
   * the template picture its slot was made with: it stays while the pictures follow the
   * style, so the slot keeps the subject and kind of the template's picture
   */
  pictureOrigin?: string
  /** a zoom: the picture of its target slide (`link`) or section, played as a zoom */
  zoom?: ImageZoom
  /** an equation: its LaTeX (the picture is the formula drawn) */
  equation?: string
  /** natural aspect used by crop math (w/h), 0 when unknown */
  naturalAspect?: number
  /** crop pan offsets, 0..1 fraction of the overflow */
  cropX: number
  cropY: number
  /** crop zoom >= 1 */
  cropScale: number
  /** PowerPoint's crop (schema 3): fractions cut from each side, the rest stretched over
   * the box; overrides the cover-fit crop above */
  stretch?: { l: number; t: number; r: number; b: number }
  /** corner radius px, or 'circle' (the ellipse inside the box) */
  radius: number | 'circle'
  /** the shape the picture is cut to (schema 3): a shape library id, as `ShapeElement.shapeId`.
   * A known mask wins over `radius`; it covers the box, and the crop and flips move the
   * picture inside it, never the shape (utils/mask.ts) */
  mask?: string
  flipH: boolean
  flipV: boolean
  filters: ImageFilters
  /** A blip recolour effect, independent of the editor's adjustable image filters. */
  recolor?: ImageRecolor
  shadow?: Shadow
  borderColor?: string
  borderWidth?: number
  /** set when the picture is generated by the editor (icon, QR code) — keeps it re-editable */
  generated?: GeneratedImage
  /** an empty frame left for the user's material (docs/spec/video.md, 11, Slots) */
  slot?: 'picture' | 'video' | 'screenshot'
}

/** the icon libraries (docs/spec/editors.md, Icons) */
export const ICON_LIBRARIES = ['lucide', 'phosphor'] as const
export type IconLibrary = (typeof ICON_LIBRARIES)[number]
/** Phosphor's weights; a Lucide icon takes its line weight from one */
export const ICON_WEIGHTS = ['thin', 'light', 'regular', 'bold', 'fill', 'duotone'] as const
export type IconWeight = (typeof ICON_WEIGHTS)[number]

export interface GeneratedIcon {
  kind: 'icon'
  /** the library's own name, kebab case (or the same words with spaces) */
  name: string
  /** the icon's inner SVG, the literal source of truth: it paints with `currentColor`
   * (Lucide: strokes from the root; Phosphor: filled, wrapped in its own paint), and the
   * duotone layer's elements carry `data-accent` */
  markup: string
  color: string
  /** Lucide only */
  strokeWidth: number
  /** absent: Lucide */
  library?: IconLibrary
  /** absent: regular */
  weight?: IconWeight
  /** the duotone layer's colour; absent: `color` at opacity 0.2 */
  accent?: string
  /** absent: `0 0 24 24` (Lucide's grid) */
  viewBox?: string
}

/** QR code, re-encodable */
export interface GeneratedQr {
  kind: 'qr'
  text: string
  color: string
  background: string
}

export type GeneratedImage = GeneratedIcon | GeneratedQr

export interface ShapeElement extends ElementBase, Effects {
  type: 'shape'
  /** id into the shape library */
  shapeId: string
  /** the shape's own outline (schema 3): an SVG path in the 0 0 100 100 viewBox, which
   * stretches with the box and overrides `shapeId` (PowerPoint presets, freeforms) */
  path?: string
  fillRule?: 'evenodd'
  /** a pen or highlighter stroke from the Draw tab: the eraser removes it (utils/ink.ts) */
  ink?: boolean
  /** the yellow handles' values, PowerPoint's own (`a:avLst`; data/adjust.ts) */
  adjust?: Record<string, number>
  fill: Fill
  /** a picture or texture fill (schema 3), drawn inside the outline instead of `fill` */
  fillImage?: BackgroundImage
  /** a pattern fill (schema 3), drawn instead of `fill`, which keeps its foreground */
  fillPattern?: PatternFill
  /** PowerPoint's top bevel (schema 3; `a:sp3d/a:bevelT`), its size in px: drawn as a
   * lighting gradient round the edge (approx) */
  bevel?: { width: number; height: number; preset: string }
  stroke?: string
  strokeWidth: number
  /** dash pattern preset */
  strokeStyle?: 'solid' | 'dashed' | 'dotted' | 'dash-dot'
  /** Imported PowerPoint dash lengths in stroke widths, with the source preset for saving. */
  strokeDash?: { preset: string; values: number[] }
  /** a gradient outline (schema 3); `stroke` keeps its first stop */
  strokeGradient?: GradientFill
  /** PowerPoint's cap, join and compound types (schema 3); flat, round and single when absent */
  strokeCap?: 'flat' | 'round' | 'square'
  strokeJoin?: 'round' | 'bevel' | 'miter'
  strokeCompound?: StrokeCompound
  /** a drawn line instead of a plain stroke (the dash pattern stays in `strokeStyle`) */
  strokeKind?: StrokeKind
  strokeParams?: StrokeParams
  shadow?: Shadow
  flipH?: boolean
  flipV?: boolean
  /** a native SVG asset's shape: the swatches its colours name (svg-asset-library.md, 11) */
  swatch?: SwatchRefs
}

/** PowerPoint's Slide Zoom and Section Zoom (`section`: the section's id) */
export interface ImageZoom {
  kind: 'slide' | 'section'
  section?: string
  /** Return to Zoom: back to the zoom's slide after the target */
  return?: boolean
}

/** a custom slide show: its slides as page ids, in play order */
export interface CustomShow {
  id: string
  name: string
  pages: string[]
}

/** a ruler guide: a vertical line at x = `pos`, or a horizontal one at y = `pos` (page px) */
export interface Guide {
  orient: 'v' | 'h'
  pos: number
}

/** the look of a default shape (PowerPoint's theme `objectDefaults/spDef`) */
export type ShapeDefaults = Partial<
  Pick<ShapeElement, 'fill' | 'stroke' | 'strokeWidth' | 'strokeStyle' | 'shadow'>
>

export type LineCap =
  'none' | 'arrow' | 'triangle' | 'stealth' | 'diamond' | 'circle' | 'square' | 'bar'

/** A connector end glued to an element: its id and connection site (`connectionSites`). */
export interface ConnectorEnd {
  id: string
  site: number
}

/**
 * PowerPoint's connector: the line runs from the box's top left to its bottom right
 * (flipped: from the other corners), straight, elbow or curved; glued ends follow their
 * elements (utils/connectors.ts).
 */
export interface Connector {
  kind: 'straight' | 'elbow' | 'curved'
  /** an elbow or curve that leaves and arrives vertically (PowerPoint: turned 90°) */
  vertical?: boolean
  flipH?: boolean
  flipV?: boolean
  start?: ConnectorEnd
  end?: ConnectorEnd
}

export interface LineElement extends ElementBase {
  type: 'line'
  /** a connector, drawn between its box's corners; otherwise (below) a plain line */
  connector?: Connector
  /** the segment runs horizontally through the box center; rotate to angle it */
  stroke: string
  strokeWidth: number
  strokeStyle: 'solid' | 'dashed' | 'dotted' | 'dash-dot'
  strokeDash?: ShapeElement['strokeDash']
  /** a double or triple rule, as on shapes (schema 3) */
  strokeCompound?: StrokeCompound
  /** a drawn line, as on shapes */
  strokeKind?: StrokeKind
  strokeParams?: StrokeParams
  startCap: LineCap
  endCap: LineCap
  /** Imported arrow-end dimensions in stroke widths. */
  startCapSize?: { length: number; width: number }
  endCapSize?: { length: number; width: number }
}

export interface GroupElement extends ElementBase {
  type: 'group'
  children: CanvasElement[]
  /** lays out its children in a row or column (docs/spec/auto-layout.md) */
  autoLayout?: AutoLayout
  /** without auto layout: the content scales as one picture with the group's width */
  scaleContent?: true
  /** drawn only (layout/render.ts, never stored): the factor its content is drawn at */
  drawScale?: number
  /** a native SVG asset (svg-asset-library.md, 11): its swatches and rig; a part's bone pivot (% of its box) */
  assetSwatches?: AssetSwatch[]
  assetRig?: AssetRig
  pivot?: [number, number]
}

export interface CellBorder {
  strokeDash?: ShapeElement['strokeDash']
  color: string
  /** px; 0 draws no line */
  width: number
}

/** one cell of a table: rich text like a text box, and its own look */
export interface TableCell {
  /** plain text, \n between paragraphs; always the paragraphs' text */
  text: string
  paragraphs?: TextParagraph[]
  fill?: Fill
  verticalAlign?: 'top' | 'middle' | 'bottom'
  /** on the top-left cell of a merge */
  colSpan?: number
  rowSpan?: number
  /** a cell covered by a merge (drawn by the cell that spans it) */
  merged?: boolean
  borders?: Partial<Record<'top' | 'right' | 'bottom' | 'left' | 'tlToBr', CellBorder>>
}

export interface TableRow {
  /** px */
  height: number
  cells: TableCell[]
}

/** the text style every cell starts from (as a text box's base style) */
export type TableTextStyle = Pick<
  TextElement,
  | 'fontFamily'
  | 'fontSize'
  | 'fontWeight'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'color'
  | 'align'
  | 'lineHeight'
  | 'letterSpacing'
>

/** PowerPoint-like table styles (the built-in gallery's common looks) */
export type TableStyleId =
  'none' | 'light-grid' | 'banded-blue' | 'banded-gray' | 'dark-blue-header' | 'orange-header'

/** a table style with its options; the cells' own fills draw over it */
export interface TableLook {
  style: TableStyleId
  /** the first row is a header: the style's header fill, colour and bold */
  header: boolean
  /** body rows alternate the style's band fill */
  banded: boolean
}

/** Imported table formatting before editing, used to keep style inheritance on export. */
export interface PptxTableCellSource {
  fill?: Fill
  borders: NonNullable<TableCell['borders']>
  /** The resolved text look, without geometry. */
  text: TableTextStyle & Pick<TextElement, 'text' | 'paragraphs'>
  /** Authored XML only; absent means inherit the table style. */
  fillXml?: string
  borderXml: Partial<Record<'top' | 'right' | 'bottom' | 'left', string>>
  textXml?: string
  /** Run defaults originating in the table style, keyed by character range. */
  runs: Array<{
    start: number
    end: number
    inherited: Array<'color' | 'bold' | 'italic' | 'fontFamily'>
  }>
}

/** Image parts referenced by retained table XML; data is base64, never a fetched URL. */
export type PptxTableImageSource =
  | { type: string; data: string; contentType: string; extension: string }
  | { type: string; external: true; target: string }

/** Table-level storage survives .glad cell sanitization. Canvas values remain editable. */
export interface PptxTableStyleSource {
  styleId?: string
  /** Theme-resolved style definition, preserving regions instead of baking cell fills. */
  definitionXml?: string
  /** Provenance is valid only while the grid dimensions and merge spans still match. */
  grid: string
  cells: Array<Array<PptxTableCellSource | null>>
  /** Referenced images, keyed by relationship ID in the original slide/style part. */
  images?: Record<string, PptxTableImageSource>
  styleImages?: Record<string, PptxTableImageSource>
}

/** a grid of cells (schema 3); the box is the sum of its columns and rows */
export interface TableElement extends ElementBase, TableTextStyle {
  type: 'table'
  /** column widths, px */
  columns: number[]
  rows: TableRow[]
  /** space between a cell's edge and its text, px */
  padding: number
  /** the default cell border */
  borderColor: string
  borderWidth: number
  look?: TableLook
  /** PowerPoint table style GUID and independent region toggles. */
  styleId?: string
  firstRow?: boolean
  firstCol?: boolean
  lastRow?: boolean
  lastCol?: boolean
  bandRow?: boolean
  bandCol?: boolean
  /** Separates imported computed canvas formatting from explicit cell overrides. */
  pptxStyle?: PptxTableStyleSource
  /** columns run right to left (the first column is the rightmost) */
  rtl?: boolean
}

/** `combo`: clustered columns with the last series as a line on a secondary axis */
export type ChartType =
  'column' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter' | 'radar' | 'combo'

export type ChartPalette = 'office' | 'blue' | 'warm' | 'cool' | 'mono'

export interface ChartSeriesData {
  name: string
  /** one per category; null for a blank */
  values: (number | null)[]
  color?: string
  /** a point's own colour (pie wedges, single bars) */
  pointColors?: (string | null)[]
  /** a combo chart's series: columns or a line (absent: the last series is the line) */
  plot?: 'column' | 'line'
  /** a combo chart's series on the secondary value axis (absent: the line is) */
  secondary?: boolean
}

/** a chart's data and options (docs/spec/editors.md, Charts) */
export interface ChartData {
  type: ChartType
  /** column and bar only */
  grouping?: 'clustered' | 'stacked' | 'percent'
  /** 3-D clustered columns or bars, or a 3-D pie */
  threeD?: boolean
  /** the category labels (scatter: the x values) */
  categories: string[]
  series: ChartSeriesData[]
  title?: string
  legend: 'none' | 'bottom' | 'top' | 'right' | 'left'
  dataLabels?: boolean
  gridlines?: boolean
  axisTitles?: { category?: string; value?: string }
  palette?: ChartPalette
  fontFamily?: string
  color?: string
  /** the chart area's fill (chart styles) */
  background?: string
  /** the chart style last applied, 1–9 (Chart Design › Chart Styles) */
  style?: number
  /** px, 0.5–24: line, scatter and radar series and a combo's lines; absent 3 */
  lineWidth?: number
  /** 0–0.5 of a bar's thickness: columns and bars, not 3-D; dropped in PPTX */
  barRadius?: number
  /** the major gridlines' colour, only with `gridlines` */
  gridColor?: string
  /** px, 8–120: the body text at the chart's own size (title 1.2×); absent 20 (10 pt) */
  fontSize?: number
  /** the points of line, scatter and radar series; absent: circles */
  marker?: ChartMarker
}

export const CHART_MARKERS = ['none', 'circle', 'square', 'diamond'] as const
export type ChartMarker = (typeof CHART_MARKERS)[number]
/** the numeric chart style fields' ranges, inclusive (`.glad` and the agent's chart ops) */
export const CHART_STYLE_RANGES = {
  lineWidth: [0.5, 24],
  barRadius: [0, 0.5],
  fontSize: [8, 120],
} as const

export interface ChartElement extends ElementBase {
  type: 'chart'
  chart: ChartData
}

/** a video or audio clip embedded in the document (docs/spec/editors.md, Video and audio) */
export interface MediaElement extends ElementBase {
  type: 'media'
  kind: 'video' | 'audio'
  /** the media bytes, as a data or blob URL */
  src: string
  mimeType: string
  /** shown while it is not playing */
  poster?: string
  loop?: boolean
  /** 0 to 1 */
  volume?: number
  /**
   * the page's background music (docs/spec/editors.md, Background music): the library
   * piece's id, or none for an upload, the name it was applied under, the score as
   * edited in the Music editor (a `.gladmusic` data URL), which wins over the piece, and
   * the trim and fades baked into the clip
   */
  music?: { piece?: string; name: string; score?: string; trim?: MusicTrim }
  /** the source's length, ms, measured when it was added (docs/spec/video.md, 11) */
  duration?: number
  /** a video document's clip settings (docs/spec/video.md, 11); other kinds keep and ignore it */
  clip?: MediaClip
  /** 'cover': a video fills its box, cut at its edges (a filled slot); absent: contained */
  fit?: 'cover'
}

/** how a video document plays a media element (docs/spec/video.md, 11) */
export interface MediaClip {
  /** ms into the source where playing starts (absent: 0) */
  offset?: number
  /** the playback rate, 0.25 to 4 (absent: 1) */
  rate?: number
  /** no sound */
  muted?: true
  /** sound fades, ms */
  fadeIn?: number
  fadeOut?: number
}

/** background music's trim and fades over the piece's whole `length`, in seconds */
export interface MusicTrim {
  start: number
  end: number
  fadeIn: number
  fadeOut: number
  length: number
}

/**
 * content from another site, from the embed code the site gives (docs/spec/editors.md,
 * Embeds): an iframe, or a script snippet run in a frame of its own. The editor never
 * loads it until the user presses Preview.
 */
export interface EmbedElement extends ElementBase {
  type: 'embed'
  kind: 'iframe' | 'snippet'
  /** the code kept: the iframe rebuilt from the attributes kept, or the snippet as pasted */
  code: string
  /** iframe: its https address */
  src?: string
  /** the site it comes from ("youtube.com"); "" when a snippet names none */
  host: string
  title?: string
  /** width / height of the code's own size */
  aspect?: number
}

/** a 3D model's orbit camera (docs/spec/scene3d-embed.md, The element); up is always +Y */
export interface Model3dCamera {
  /** degrees about +Y; 0 looks from +Z (the front), 90 from +X (the right) */
  azimuth: number
  /** degrees above the horizon, -89 to 89 */
  elevation: number
  /** metres from the target, > 0 */
  distance: number
  /** vertical field of view, degrees, 5 to 120 */
  fov: number
  /** the point looked at, metres */
  target: [number, number, number]
}

/** a 3D model: a GLB, its camera and a poster picture (docs/spec/scene3d-embed.md) */
export interface Model3dElement extends ElementBase {
  type: 'model3d'
  /** the GLB, `data:model/gltf-binary;base64,…` */
  src: string
  camera: Model3dCamera
  /** the model's bounding sphere, metres */
  bounds: { center: [number, number, number]; radius: number }
  /** a transparent PNG drawn from `camera`: what every page shows where WebGL is not running */
  poster?: string
  /** the view the poster was drawn for (`posterKey`); another view: the poster is stale */
  posterOf?: string
  /** 16 numbers, column-major: the GLB's coordinates to the scene (PowerPoint's am3d:trans) */
  matrix?: number[]
  /** the PowerPoint block's other parts, written back as they came */
  pptx?: Record<string, unknown>
  /** Interactive on the web: the exported website turns it (scene3d-embed.md, Live 3D) */
  interactive?: boolean
  /** with `interactive`: it turns by itself on the web */
  autoRotate?: boolean
  /** a video's 3D clip: degrees a second about the target, -360 to 360 (scene3d.md, Video) */
  turn?: number
}

/** Native HTML controls designed on a website or app canvas (editors.md, Form controls). */
export const FORM_CONTROLS = [
  'text',
  'email',
  'number',
  'textarea',
  'checkbox',
  'radio',
  'select',
  'button',
] as const

export interface FormControlElement extends ElementBase {
  type: 'form'
  control: (typeof FORM_CONTROLS)[number]
  label: string
  /** HTML name; radios with the same name form one group. Separate from the layer name. */
  fieldName: string
  value: string
  placeholder: string
  checked: boolean
  step: number
  options: string[]
  fontFamily: string
  fontSize: number
  fontWeight: number
  color: string
  fill: string
  stroke: string
  strokeWidth: number
  radius: number
}

export type CanvasElement =
  | MediaElement
  | EmbedElement
  | FormControlElement
  | TextElement
  | ImageElement
  | ShapeElement
  | LineElement
  | GroupElement
  | TableElement
  | ChartElement
  | Model3dElement

export type ElementType = CanvasElement['type']

export interface Page {
  id: string
  background: Fill
  elements: CanvasElement[]
  /** overrides the document height for this page (long web pages) */
  height?: number
  /** page name (web page / app screen), used for navigation and export file names */
  name?: string
  /** what the page is for (docs/spec/template-semantics.md, Roles) */
  role?: PageRole
  transition?: PageTransition
  /**
   * the sound played when the page appears in the show, with or without a transition
   * (PowerPoint's transition sound; docs/spec/sound-effects.md)
   */
  transitionSound?: EffectSound
  /** what the user set on the page by hand ('transition'), which a style leaves; never in
   * templates (docs/spec/template-semantics.md, Visual styles) */
  custom?: string[]
  /** Advance Slide › After: ms the show stays before moving on by itself */
  advanceAfter?: number
  /** the page's camera move (docs/spec/motion.md, 5.1) */
  camera?: PageCamera
  /** review comments on the page (schema 3) */
  comments?: PageComment[]
  /** a picture over `background` (docs/spec/editors.md, Format Background) */
  backgroundImage?: BackgroundImage
  /** speaker notes of a slide (plain text) */
  notes?: string
  /** a slide skipped when presenting (schema 3) */
  hidden?: boolean
  /** the layout it was made from (`ArtboardDocument.layouts`, or a built-in one) */
  layout?: string
  /** the page as a container of its sections (websites; docs/spec/auto-layout.md) */
  autoLayout?: AutoLayout
  responsive?: Responsive
}

/** PowerPoint's colour scheme slots */
export type ThemeColorSlot =
  | 'dk1'
  | 'lt1'
  | 'dk2'
  | 'lt2'
  | 'accent1'
  | 'accent2'
  | 'accent3'
  | 'accent4'
  | 'accent5'
  | 'accent6'
  | 'hlink'
  | 'folHlink'

/** a deck's theme: its colour scheme (#rrggbb) and its heading (major) and body (minor) fonts */
export interface DocTheme {
  name?: string
  colors: Record<ThemeColorSlot, string>
  fonts: { major: string; minor: string }
}

/**
 * the design items a document carries (`ArtboardDocument.design`; docs/spec/
 * template-semantics.md, Visual styles): the option of each item the user chose
 */
export interface DocDesign {
  items: Partial<Record<DesignItem, string>>
  /** the item data's version */
  version: number
  /** photos take the palette's colour */
  photoColour?: true
  /**
   * options imported from a DESIGN.md, with their values, so the file carries them and later
   * item changes still know them (docs/spec/stylepick.md 8.1)
   */
  imported?: Partial<Record<'colour' | 'fonts' | 'shapes', { id: string; values: unknown }>>
}

export interface ArtboardDocument {
  /** schema version of the .glad file */
  schema: 3
  id: string
  name: string
  width: number
  /** default page height; a page may override it (`Page.height`) */
  height: number
  pages: Page[]
  /** the deck's slide layouts; absent = the built-in set (schema 3) */
  layouts?: SlideLayout[]
  /** the slide master and its layouts as pages (Slide Master view) */
  masters?: MasterPage[]
  /** sections of the deck, in order; each starts at a slide and runs to the next one */
  sections?: Section[]
  /** the deck's theme (schema 3); absent = Office's */
  theme?: DocTheme
  /** Set as Default Shape: the look shapes inserted from now on take */
  defaultShape?: ShapeDefaults
  /** ruler guides over every slide (PowerPoint's Guides) */
  guides?: Guide[]
  /** Custom Slide Shows: named runs of some of the slides, in an order of their own */
  customShows?: CustomShow[]
  kind?: DocKind
  /** a video's audio clips, at most 64 (docs/spec/video.md, Audio tracks) */
  audio?: AudioClip[]
  /** a video's captions, at most 2000 cues (docs/spec/video.md, 10) */
  captions?: Captions
  /**
   * the design items chosen (docs/spec/template-semantics.md, Visual styles): each
   * chosen item's option, the item data's version, and whether photos take the colour.
   * Absent: "As designed", the template's own values
   */
  design?: DocDesign
  /**
   * the id of the template the document was made from, or whose design it last took
   * whole (docs/spec/template-semantics.md, Visual styles): the Design panel's "Back to
   * the template's design" applies it again
   */
  template?: string
  /** the motion seed and what auto-animate chose (docs/spec/motion.md, 1.9) */
  motion?: DocMotion
  /** a video's motion blur, grade and grain (docs/spec/motion/film-post.md, 11.1) */
  film?: FilmSettings
  /** shades made from colours (docs/spec/editors.md, Shades), at most 8 */
  ramps?: ColorRamp[]
  /**
   * both colour schemes by role (docs/spec/editors.md, Light and dark colours); absent: worked
   * out from the document's own colours when needed
   */
  colorScheme?: ColorScheme
  createdAt: number
  updatedAt: number
}

/** Localized template metadata (searchable in every locale) */
interface TemplateI18nEntry {
  name?: string
  tags?: string[]
  description?: string
}

/** Template = document content + catalog metadata */
export interface TemplateMeta {
  id: string
  name: string
  category: string
  tags: string[]
  width: number
  height: number
  /** dominant colors for the gallery filter */
  palette: string[]
  /** premium-feeling short description shown in gallery */
  description?: string
  /** the model and effort that authored this template (e.g. 'Opus 5.5 xhigh', 'GPT 6 Astra xhigh') */
  author?: string
  /** translations keyed by locale (e.g. 'zh', 'fr') */
  i18n?: Record<string, TemplateI18nEntry>
  /** language of the design's own text (ISO 639-1, e.g. 'en', 'ar'); derived by the catalog build */
  lang?: string
  /** number of pages */
  pageCount?: number
  /** some pages are long, scrolling web pages (derived by the catalog build) */
  scroll?: boolean
  /** empty photo frames the user is expected to fill */
  photos?: number
  /** image elements that already carry artwork (derived by the catalog build) */
  images?: number
  /** languages the template's text has a translation in (derived by the catalog build) */
  tr?: string[]
  /** ids of the picker's styles its artwork is in (template-semantics.md, Styles and looks) */
  styles?: string[]
  /** ids of the templates' own looks: layout, composition and visual traits */
  looks?: string[]
  /** ids of the days of the year it is made for (template-semantics.md, Occasions) */
  occasions?: string[]
  /** ids of the use cases it is made for, most fitting first (template-semantics.md, Uses) */
  uses?: string[]
  /**
   * a gallery entry another editor opens (an SVG editor sample, svg-editor.md, Samples):
   * its card shows this picture instead of a live render
   */
  thumb?: string
  /** that entry's file: the preview shows it, Use opens it */
  artwork?: string
}

/**
 * The use vocabulary's names in one language (`search/uses.<lang>.json`): group id → name,
 * use-case id → [name, group id]
 */
export interface UseNames {
  groups: Record<string, string>
  uses: Record<string, [string, string]>
}

export interface Template extends TemplateMeta {
  /**
   * the id of the video template this static design was made from
   * (docs/spec/template-semantics.md, Design templates from video templates)
   */
  from?: string
  /**
   * when the template file was first written, ISO 8601 UTC to the second; the catalogue's
   * order only, never shown and left out of the catalogue metadata
   * (docs/spec/template-semantics.md, Creation time)
   */
  created?: string
  pages: Page[]
  /**
   * a website's or app's two colour schemes with the other set's colours written out
   * (docs/spec/template-semantics.md, Light and dark)
   */
  colorScheme?: ColorScheme
  /**
   * a video template's sound: built-in sounds by id, library music by `piece` with `src`
   * "" (docs/spec/template-semantics.md, Sound and captions)
   */
  audio?: AudioClip[]
  /** a video template's captions (docs/spec/video.md, 10) */
  captions?: Captions
  /** a video template's film look and motion blur (docs/spec/motion/film-post.md) */
  film?: FilmSettings
}

export type SizePreset = {
  name: string
  width: number
  height: number
  category: string
}
