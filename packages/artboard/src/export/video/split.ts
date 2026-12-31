// SPDX-License-Identifier: Apache-2.0
// A page split into layers for the video export (docs/spec/editors.md, Video and animated
// GIF export), as data: the layers in paint order, what moves each, which effects the
// compositor draws from a layer's picture and which the player must show frame by frame.
// Pure: the model, the timeline and the planned click times (layers.ts renders them).
import type { CanvasElement, MediaElement, Page } from '../../types'
import { mediaCrop } from '../../media/frame'

/** a clip's crop and filters for the frame loop (docs/spec/video.md, 11, Framing a clip) */
function mediaFrame(el: MediaElement): Pick<LayerMeta, 'frame'> {
  const crop = mediaCrop(el)
  if (crop.scale === 1 && crop.x === 0.5 && crop.y === 0.5 && !el.filters) return {}
  return { frame: { ...crop, ...(el.filters ? { filters: el.filters } : {}) } }
}
import type { MotionFrame } from '../../animation/frame'
import { groupEnd, type Step, type Timeline } from '../../animation/timeline'
import { paintOn } from '../../animation/effects/keyframes-colour'
import { TRANSITIONS } from '../../animation/effects/transitions'
import type { VideoPlan } from './plan'
import { movingModel } from './model3d'
import { svgArtworkOf } from '../../media/artwork'
import { imageMask } from '../../utils/mask'
import { clipOutset } from '../../animation/clip-shape'
import { recolours, vectorOf, vectorParts, vectorShape, type VectorElement } from './stroke-plan'
import {
  IDENTITY,
  mul,
  parseOrigin,
  rotation,
  translate,
  type LayerMeta,
  type Mat,
  type PageMeta,
  clipOf,
  type TargetGeom,
} from './scene'

const keyOf = (s: { id: string; paragraph?: number }) =>
  s.paragraph == null ? s.id : `${s.id}#${s.paragraph}`

/** the frame fields the compositor draws from a layer's picture (scene.ts, draw.ts) */
export const NATIVE_FIELDS: ReadonlySet<string> = new Set([
  'opacity',
  'x',
  'y',
  'xp',
  'yp',
  'scale',
  'rotate',
  'inset',
  'circle',
  'ellipse',
  'round',
  'polygon',
  'blur',
  'saturate',
  'contrast',
  'hue',
  'squash',
  'shake',
  'lift',
  'plates',
  'boil',
  'sy',
  'sx',
  'bright',
  'gray',
  'sepia',
  'glow',
  'skew',
  'wh',
  'hard',
  'spot',
  'mk',
  'rx',
  'ry',
  'pz',
  // colour keyframes: a picture a colour (tint.ts, custom-motion-extras.md 12.9)
  'fc',
  'sc',
  'gc',
])

/** the parts the compositor draws as layers of their own (single marked nodes) */
const NATIVE_PARTS = new Set(['tape', 'follower', 'sheen', 'hover-fill'])

const fieldsOf = (frames: readonly MotionFrame[] | undefined) =>
  (frames ?? []).flatMap((f) => Object.keys(f).filter((k) => k !== 'o'))

/**
 * The part a picture moves inside its frame by (Ken Burns, a pan, motion.md 2.4): drawn
 * from one picture of it, clipped to its frame, when the frame is a plain rectangle
 * (`plainFrame`); else the player shows it.
 */
const PICTURE = 'picture'

/** which elements' pictures sit in a plain frame (`plainFrame`), by id */
type Framed = (id: string) => boolean
const noFrames: Framed = () => false

/**
 * An image whose frame clips its picture to a plain rectangle: no rounding, circle or mask
 * shape, no shadow (which the frame casts from the picture), and a picture to show.
 */
const plainFrame = (el: CanvasElement): boolean =>
  el.type === 'image' && !!el.src && el.radius === 0 && !imageMask(el) && !el.shadow

/** Living Photo's clock step (docs/spec/living-photo.md, 5) */
const LIVING = 'living-photo'

/** a step's parts the compositor draws as layers of their own */
const nativeParts = (s: Step, framed: Framed = noFrames) =>
  (s.parts ?? []).filter(
    (p) =>
      (NATIVE_PARTS.has(p.part) || (p.part === PICTURE && framed(s.id))) &&
      fieldsOf(p.kf).every((k) => NATIVE_FIELDS.has(k)),
  )

/** the frame fields a text segment is drawn with from its own picture (glyphs.ts) */
const MOVE_FIELDS = new Set(['opacity', 'x', 'y', 'xp', 'yp'])
const SEGMENT_FIELDS = new Set([...MOVE_FIELDS, 'scale', 'rotate'])

/**
 * A text effect drawn from pictures of the text taken once (layers.ts, `glyphs`): its
 * segments (lines, words or graphemes) each moved by its own frame, or its graphemes set
 * where the letter spacing of the moment lays them out (tracking in), or where the
 * browser lays out the number of the moment (a count up).
 */
export const glyphStep = (s: Step, scaled = true): boolean =>
  s.paragraph == null &&
  !s.ov &&
  !s.parts?.length &&
  !s.mask &&
  fieldsOf(s.kf).every((k) => NATIVE_FIELDS.has(k)) &&
  (s.count
    ? !s.seg && !s.sty
    : s.seg
      ? !s.sty &&
        !!s.seg.kf &&
        !s.seg.per &&
        !s.seg.caret &&
        !s.seg.co &&
        s.seg.by !== 'parts' &&
        fieldsOf(s.seg.kf).every((k) => (scaled ? SEGMENT_FIELDS : MOVE_FIELDS).has(k))
      : s.sty?.p === 'letterSpacing')

/**
 * A step canvas 2D cannot draw from its layer's picture: the player shows it, captured
 * frame by frame (text segments, a count up, overlays, a computed style, parts drawn along a stroke,
 * an outline, a text mark or a fill, a picture moving in a frame that is not plain).
 * `framed` says which elements' pictures sit in a plain frame, `lettered` which are
 * unturned text whose `glyphStep`s are drawn from pictures of the text (absent: none),
 * `scaled` whether segments that scale or turn are among them, `vectors` which are plain
 * shapes whose drawing strokes the compositor strokes itself (stroke-plan.ts).
 */
export const sampledStep = (
  s: Step,
  framed: Framed = noFrames,
  lettered: Framed = noFrames,
  scaled = true,
  vectors: Framed = noFrames,
): boolean =>
  // a living picture's clock draws nothing itself: its frames are a clip's (living.ts)
  s.effect !== LIVING &&
  !(lettered(s.id) && glyphStep(s, scaled)) &&
  (!!(s.seg || s.ov || s.sty || s.count) ||
    (s.parts ?? []).length >
      nativeParts(s, framed).length + (vectors(s.id) ? vectorParts(s).length : 0) ||
    fieldsOf(s.kf).some((k) => !NATIVE_FIELDS.has(k) && k !== 'boil'))

/** what a page plays on: animated targets (`id` or `id#paragraph`) and clips that play */
function animatedTargets(timeline: Timeline): { targets: Set<string>; clips: Set<string> } {
  const targets = new Set<string>()
  const clips = new Set<string>()
  for (const s of allSteps(timeline))
    if (s.kind === 'media') {
      if (s.effect === 'play') clips.add(s.id)
    } else targets.add(keyOf(s))
  // a video's timed elements are hidden outside their time (docs/spec/video.md, 1)
  for (const id of Object.keys(timeline.times ?? {})) targets.add(id)
  return { targets, clips }
}

export const allSteps = (t: Timeline): Step[] => [
  ...t.auto,
  ...t.clicks.flat(),
  ...(t.camera ?? []),
  ...(t.loops ?? []),
]

/** each step with when it starts on the page's clock (clicks at their planned times) */
function stepTimes(timeline: Timeline, clicks: number[]): { s: Step; at: number }[] {
  const out: { s: Step; at: number }[] = []
  const group = (steps: Step[] | undefined, at: number | undefined) => {
    if (at === undefined) return
    let start = 0
    for (const s of steps ?? []) {
      start += s.delay
      out.push({ s, at: at + start })
    }
  }
  group(timeline.auto, 0)
  group(timeline.camera, 0)
  group(timeline.loops, groupEnd(timeline.auto))
  timeline.clicks.forEach((steps, k) => group(steps, clicks[k]))
  return out
}

/** a paint-order piece of the page: one element, its paragraph or its part, and what moves it */
interface Unit {
  chain: string[]
  el: CanvasElement
  /** a paragraph of a By Paragraph build; 'own': the element without its moving pieces */
  part?: number | 'own'
  /** a part of the element drawn as a layer of its own (`data-motion-part`) */
  piece?: string
  media?: string
  /** a 3D clip's or an artwork's clock: ms into the page it starts (docs/spec/video.md, 12) */
  clock?: number
  /** an animated SVG editor picture, drawn at its clock (docs/spec/svg-editor.md) */
  artwork?: true
  /** a code element's frames (code.ts), at the opacity no step sets */
  code?: { alpha: number }
  /** a living picture, its frames from the Living Photo runtime (living-photo.md, 5) */
  living?: true
  /** opted out of motion blur, itself or a group around it (motion/film-post.md, 11.1) */
  still?: true
  /** a pixel-art picture: its layer is drawn without smoothing */
  pixelated?: true
}

/** an animated SVG picture: one the SVG editor's sampler draws (`sampled`), or still */
const artworkOf = (el: CanvasElement) =>
  el.type === 'image' && el.src ? svgArtworkOf(el.src) : null

/**
 * Whether the pages show an animated SVG picture without the SVG editor's metadata: the
 * export draws it still (`artworkStill`) and the notice says so.
 */
export function stillArtwork(pages: Page[]): boolean {
  const still = (els: CanvasElement[]): boolean =>
    els.some((el) => {
      if (el.hidden) return false
      if (el.type === 'group') return still(el.children)
      const art = artworkOf(el)
      return !!art?.animated && !art.sampled
    })
  return pages.some((page) => still(page.elements))
}

/** whether the pages show a light field that moves: only a video document's is drawn moving */
export function hasMovingField(pages: Page[]): boolean {
  const moving = (els: CanvasElement[]): boolean =>
    els.some(
      (el) =>
        !el.hidden &&
        (el.type === 'group'
          ? moving(el.children)
          : el.type === 'lightfield' && el.field.speed !== 0),
    )
  return pages.some((page) => moving(page.elements))
}

/** an element's box (0,0 – w,h) in page px, through its parent's matrix */
export const boxOf = (el: CanvasElement, parent: Mat): Mat =>
  mul(
    mul(parent, translate(el.x + el.width / 2, el.y + el.height / 2)),
    mul(rotation(el.rotation || 0), translate(-el.width / 2, -el.height / 2)),
  )

/**
 * The page's layers in paint order with each target's geometry (paragraphs and parts are
 * measured later, on the rendered page), the windows in which a layer is captured as the
 * player shows it, and each layer's boil frames. Pure: the model, the timeline and the
 * planned click times. In a video (`video`) a moving 3D model is a clip of its own.
 */
export function splitLayers(
  page: Page,
  width: number,
  height: number,
  timeline: Timeline,
  clicks: number[] = [],
  video = false,
  /**
   * false: text effects are captured frame by frame (tests compare the two); 'moves': only
   * segments that move and fade are drawn from glyphs (glyphs.ts, `scaledGlyphs`)
   */
  glyphs: boolean | 'moves' = true,
  /** false: drawing strokes are captured frame by frame too (tests compare the two) */
  strokes = true,
  reveal: readonly string[] = [],
  /** the APNG, GIF and animated WebP pictures (animated-picture.ts), played as artwork */
  animated: ReadonlySet<string> = new Set(),
  /** the code elements that run (code.ts), each a picture by now (drawableDocument) */
  code: ReadonlySet<string> = new Set(),
): {
  meta: PageMeta
  units: Unit[][]
  /** targets measured on the page: paragraphs (`id#n`) and parts (`id@part`) */
  measured: Map<string, { id: string; index?: number; part?: string }>
} {
  const { targets, clips } = animatedTargets(timeline)
  for (const id of reveal) targets.add(id)
  // an element's own opacity as its captured picture has it: a step's is a factor of it, but a
  // pixel asset's frame group is captured at full opacity (TargetGeom.rest)
  const baked = (el: CanvasElement) =>
    el.type === 'group' && el.assetFrame && targets.has(el.id) ? 1 : el.opacity
  const steps = allSteps(timeline)
  // the pictures in a plain frame, which move inside it from one picture of them
  const plain = new Set<string>()
  const findPlain = (els: CanvasElement[]) => {
    for (const el of els)
      if (el.type === 'group') findPlain(el.children)
      else if (plainFrame(el)) plain.add(el.id)
  }
  findPlain(page.elements)
  const framed: Framed = (id) => plain.has(id)
  // the text drawn from pictures of its glyphs: a text element, it and its groups unturned
  const letters = new Set<string>()
  const findLetters = (els: CanvasElement[]) => {
    for (const el of els)
      if (el.rotation) continue
      else if (el.type === 'group') findLetters(el.children)
      else if (el.type === 'text') letters.add(el.id)
  }
  if (glyphs) findLetters(page.elements)
  const lettered: Framed = (id) => letters.has(id)
  // the plain shapes the compositor strokes or paints itself, outside a group drawn at a scale
  // of its own or see-through (the captured pictures have its opacity in them)
  const plainShapes = new Map<string, VectorElement>()
  const findShapes = (els: CanvasElement[]) => {
    for (const el of els)
      if (el.type === 'group') {
        if (!el.drawScale && baked(el) === 1) findShapes(el.children)
      } else if (vectorShape(el, els)) plainShapes.set(el.id, el)
  }
  if (strokes) findShapes(page.elements)
  const vectors: Framed = (id) => plainShapes.has(id)
  const geoms: Record<string, TargetGeom> = {}
  const measured = new Map<string, { id: string; index?: number; part?: string }>()
  for (const key of targets) {
    const hash = key.lastIndexOf('#')
    if (hash > 0) measured.set(key, { id: key.slice(0, hash), index: Number(key.slice(hash + 1)) })
  }
  /** the native parts of each target, in step order */
  const partsOf = new Map<string, string[]>()
  for (const s of steps)
    for (const p of nativeParts(s, framed)) {
      const key = keyOf(s)
      const list = partsOf.get(key) ?? []
      if (!list.includes(p.part)) list.push(p.part)
      partsOf.set(key, list)
      // a picture's part is its frame's inside, known from the model (set below)
      if (p.part !== PICTURE) measured.set(`${key}@${p.part}`, { id: s.id, part: p.part })
    }
  // the living pictures (their step carries the runtime's plan) and when their clocks start
  const living = new Map<string, number>()
  for (const { s, at } of stepTimes(timeline, clicks))
    if (s.effect === LIVING && s.lp && !living.has(s.id)) living.set(s.id, at)
  const units: Unit[] = []
  // `faded`: a group around them is see-through, and fades its children as one picture
  const walk = (
    els: CanvasElement[],
    chain: string[],
    parent: Mat,
    from = 0,
    quiet = false,
    faded = false,
    // the opacity of the groups around them: baked into still pictures, not into a live frame
    fade = 1,
  ) => {
    for (const el of els) {
      if (el.hidden) continue
      const still = quiet || el.motionBlur === false
      const box = boxOf(el, parent)
      // an element's own clip and blend are drawn here: it is a target (masks-blend.md 10.5)
      const outset = clipOutset(el)
      const clip = el.clipShape ? clipOf(el.clipShape, el.width, el.height, outset) : null
      if (clip || el.blend) targets.add(el.id)
      // a 3D clip's or a light field's clock starts with its time, else its group's
      // (video.md, 12 and 14)
      const start = el.time?.start ?? from
      const model =
        video && ((el.type === 'model3d' && movingModel(el)) || el.type === 'lightfield')
      // an SVG editor picture or an animated PNG, GIF or WebP plays on its own clock, in a
      // design as in a video
      const art = artworkOf(el)
      // an animated PNG, GIF or WebP whose frame would lose part of its look (a see-through
      // group or picture, a border, shadow or mask, Ken Burns parts) keeps its still capture
      const plays =
        animated.has(el.id) &&
        el.type === 'image' &&
        plainFrame(el) &&
        !faded &&
        el.opacity >= 1 &&
        !(el.borderWidth && el.borderColor) &&
        !partsOf.get(el.id)?.length
      // running code (its poster, or the stand-in box when it has none) draws the page's
      // moment, not one from its own start (code-layer.md, 6)
      const runs = code.has(el.id)
      const artwork = (!!art?.animated && art.sampled) || plays || runs
      const lives = el.type === 'image' && living.has(el.id)
      const media =
        (el.type === 'media' && el.kind === 'video' && clips.has(el.id)) ||
        model ||
        artwork ||
        lives
      if (targets.has(el.id) || media)
        geoms[el.id] = {
          parent,
          cx: el.x + el.width / 2,
          cy: el.y + el.height / 2,
          x: el.x,
          y: el.y,
          w: el.width,
          h: el.height,
          box,
          ...(clip ? { clip } : {}),
          ...(el.blend ? { blend: el.blend } : {}),
          ...(outset ? { outset } : {}),
          ...(el.type === 'group' && el.assetFrame ? { rest: el.opacity } : {}),
        }
      const own = targets.has(el.id) ? [...chain, el.id] : chain
      if (el.type === 'group' && !runs) {
        walk(el.children, own, box, start, still, faded || el.opacity < 1, fade * baked(el))
        continue
      }
      const paras = [...measured.entries()]
        .filter(([, p]) => p.id === el.id && p.index !== undefined)
        .sort((a, b) => a[1].index! - b[1].index!)
      const parts = partsOf.get(el.id) ?? []
      if (parts.includes(PICTURE) && el.type === 'image') {
        // the frame's inside (its border off), which clips the picture as it moves
        const b = el.borderWidth && el.borderColor ? el.borderWidth : 0
        geoms[`${el.id}@${PICTURE}`] = {
          parent: box,
          cx: el.width / 2,
          cy: el.height / 2,
          x: b,
          y: b,
          w: el.width - 2 * b,
          h: el.height - 2 * b,
          box: mul(box, translate(b, b)),
          frame: true,
        }
      }
      const mark = {
        ...(still ? { still: true as const } : {}),
        // pixel art: a layer of its own, drawn without smoothing (design-styles.md); not in
        // a see-through group, whose children overlap as one picture
        ...(el.type === 'image' && el.pixelated && !faded ? { pixelated: true as const } : {}),
      }
      if (paras.length || parts.length) {
        units.push({ chain: own, el, part: 'own', ...mark })
        for (const [key, p] of paras)
          units.push({ chain: [...own, key], el, part: p.index, ...mark })
        for (const part of parts)
          units.push({ chain: [...own, `${el.id}@${part}`], el, piece: part, ...mark })
      } else
        units.push({
          chain: own,
          el,
          ...mark,
          ...(media ? { media: el.id } : {}),
          ...(model || artwork ? { clock: runs ? 0 : start } : {}),
          ...(lives ? { clock: living.get(el.id)!, living: true as const } : {}),
          ...(artwork ? { artwork: true as const } : {}),
          ...(runs ? { code: { alpha: fade * baked(el) } } : {}),
        })
    }
  }
  walk(page.elements, [], IDENTITY)

  // consecutive pieces moved by the same targets share a layer; a clip is always its own
  const groups: Unit[][] = [[]]
  const chains: string[][] = [[]]
  for (const u of units) {
    const last = groups.length - 1
    const prev = groups[last]!.at(-1)
    const same =
      chains[last]!.join('\n') === u.chain.join('\n') &&
      !u.media &&
      !prev?.media &&
      !u.still === !prev?.still &&
      !u.pixelated === !prev?.pixelated
    if (same) groups[last]!.push(u)
    else {
      groups.push([u])
      chains.push(u.chain)
    }
  }
  const full = { x: 0, y: 0, w: width, h: height }
  const layers: LayerMeta[] = groups.map((g, i) => ({
    chain: chains[i]!,
    rect: full,
    ...(g[0]?.media ? { media: g[0].media } : {}),
    // a filled slot's clip covers its box (docs/spec/video.md, 11, Slots)
    ...(g[0]?.media && g[0].el.type === 'media' && g[0].el.fit ? { cover: true as const } : {}),
    ...(g[0]?.media && g[0].el.type === 'media' ? mediaFrame(g[0].el) : {}),
    ...(g[0]?.el.type === 'media' && g[0].el.clip?.still ? { steady: true as const } : {}),
    ...(g[0]?.clock !== undefined ? { clock: g[0].clock } : {}),
    ...(g[0]?.artwork ? { artwork: true as const } : {}),
    ...(g[0]?.code ? { code: g[0].code } : {}),
    ...(g[0]?.living ? { living: true as const } : {}),
    ...(g[0]?.still ? { still: true as const } : {}),
    ...(g[0]?.pixelated ? { pixelated: true as const } : {}),
  }))

  // what each target's steps set once: its transform origin and a material mask
  for (const s of steps) {
    const g = geoms[keyOf(s)]
    if (!g) continue
    if (s.origin && g.x !== undefined && g.y !== undefined) {
      const [ox, oy] = parseOrigin(s.origin, g.w, g.h)
      g.cx = g.x + ox
      g.cy = g.y + oy
    }
    if (s.mask && !g.mask) g.mask = s.mask
  }
  // when a layer shows as the player plays it, and a boil's frames
  const timed = stepTimes(timeline, clicks)
  const spanOf = (s: Step) =>
    s.kind === 'loop' ? (s.reps ? s.reps * s.duration : Infinity) : s.duration
  // a text whose layer is captured as the player shows it (a step's window, and the wait
  // before an entrance) while one of its glyph steps plays is captured for those steps too:
  // the player's picture has every effect in it, the glyphs only their own (a sheen or a
  // line drawn over rising text, a light sweep over its group)
  const capturedWhen = (key: string) =>
    timed.flatMap(({ s, at }) =>
      layers.some((l) => l.chain.at(-1) === key && l.chain.includes(keyOf(s))) &&
      sampledStep(s, framed, lettered, glyphs === true, vectors)
        ? [{ from: at > 0 ? 0 : at, to: at + spanOf(s) }]
        : [],
    )
  const overlapped = new Set(
    timed.flatMap(({ s, at }) => {
      const key = keyOf(s)
      if (!lettered(s.id) || !glyphStep(s, glyphs === true)) return []
      const end = at + spanOf(s)
      return capturedWhen(key).some((w) => at < w.to && w.from < end) ? [key] : []
    }),
  )
  for (const { s, at } of timed) {
    const key = keyOf(s)
    const sampled = sampledStep(
      s,
      framed,
      (id) => !overlapped.has(id) && lettered(id),
      glyphs === true,
      vectors,
    )
    // a plain shape's drawing stroke: its own layer strokes it (scene.ts `vectorState`)
    const shape = !sampled && plainShapes.get(s.id)
    if (shape && s.paragraph == null && vectorParts(s).length)
      for (const layer of layers)
        if (layer.chain.at(-1) === key && !layer.vector) layer.vector = vectorOf(shape, s)
    // or its colour keyframes: painted in the colour of the moment (tint.ts)
    if (shape && s.paint && recolours(paintOn(timeline, s.id)!))
      for (const layer of layers) if (layer.chain.at(-1) === key) layer.recolour ??= vectorOf(shape)
    const drawn = !sampled && lettered(s.id) && glyphStep(s, glyphs === true)
    const boil = [
      ...new Set(
        (s.kf ?? []).flatMap((f) =>
          f.boil !== undefined && f.boil >= 0 ? [Math.round(f.boil)] : [],
        ),
      ),
    ]
    if (!sampled && !drawn && !boil.length) continue
    const span = s.kind === 'loop' ? (s.reps ? s.reps * s.duration : Infinity) : s.duration
    // an entrance waits at its first frame (the player holds it), anything else shows it
    const entrance = (s.kind ?? 'entrance') === 'entrance'
    for (const layer of layers) {
      if (!layer.chain.includes(key)) continue
      if (sampled) {
        const list = (layer.sampled ??= [])
        if (at > 0) list.push(entrance ? { from: 0, to: at, at } : { from: 0, to: at })
        list.push({ from: at, to: at + span })
      }
      // the text's own layer, drawn from its glyphs while the step plays (before an
      // entrance it is not shown)
      if (drawn && layer.chain.at(-1) === key)
        (layer.glyphs ??= []).push({ from: at, to: at + span, step: steps.indexOf(s) })
      if (boil.length && layer.chain.at(-1) === key)
        layer.boil = [...new Set([...(layer.boil ?? []), ...boil])].sort((a, b) => a - b)
    }
  }
  // letters whose look stays changed (`seg.i`): the player's page goes on, live while a later
  // effect of the layer plays and one picture between them (the first window at a moment counts)
  for (const layer of layers) {
    const own = timed
      .filter(({ s }) => s.kind !== 'media' && layer.chain.includes(keyOf(s)))
      .map(({ s, at }) => ({ s, from: at, to: at + spanOf(s) }))
    const stays = Math.min(...own.flatMap(({ s, to }) => (s.seg?.i && s.hold ? [to] : [])))
    if (!Number.isFinite(stays)) continue
    const later = own.filter(({ to }) => to >= stays)
    const ends = later.map(({ to }) => to).sort((a, b) => b - a)
    ;(layer.sampled ??= []).push(
      ...later.map(({ from, to }) => ({ from, to })),
      ...ends.filter(Number.isFinite).map((at) => ({ from: at, to: Infinity, at })),
    )
  }
  return { meta: { width, height, targets: geoms, layers }, units: groups, measured }
}

const turns = (frames: readonly MotionFrame[] | undefined) =>
  !!frames?.some((f) => (f.rx ?? 0) !== 0 || (f.ry ?? 0) !== 0)

/**
 * What the compositor draws approximately: the effects and transitions that turn in 3-D
 * (drawn flat, without perspective). Steps the player shows (sampledStep) are exact; the
 * transitions are drawn from their own keyframes.
 */
export function simplifiedEffects(plan: Pick<VideoPlan, 'pages'>): string[] {
  const out = new Set<string>()
  for (const p of plan.pages) {
    const t = p.timeline
    for (const s of allSteps(t))
      if (!sampledStep(s) && (turns(s.kf) || s.parts?.some((x) => turns(x.kf)))) out.add(s.effect)
    const tr = p.transition
    if (tr && turns(TRANSITIONS[tr.effect]?.keyframes?.({} as never))) out.add(tr.effect)
  }
  return [...out]
}
