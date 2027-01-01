// SPDX-License-Identifier: Apache-2.0
// One video frame as data (docs/spec/editors.md, Video and animated GIF export): which
// layers of which pages are drawn, with what opacity, transform and clips, computed from
// the sampler's numbers alone. `draw.ts` paints it; the tests compare it.
import type { MotionFrame } from '../../animation/frame'
import type { Piece } from '../../animation/registry'
import { sampleTimeline, type ElementState } from '../../animation/sample'
import { transitionFrame, transitionOrigin } from '../../animation/transition-frame'
import type { Step, Timeline } from '../../animation/timeline'
import type { MaskPlan } from '../../animation/pieces'
import type { BlendMode } from '../../animation/clip-shape'
import type { ImageFilters } from '../../types'
import { videoAt, type VideoPlan } from './plan'
import { layerTint } from './tint'
import { nestLooks, type Bounds, type GroupLook, type Nested } from './nest'
import { slidesOf } from '../../fly-through/slides'
import { flyThroughDrive, flyThroughScene, type FlyThroughUnder } from './fly-through-frames'
import type { PlaneShot } from '../../fly-through/kind'

/** a 2D affine matrix as canvas `setTransform(a, b, c, d, e, f)` takes it */
export type Mat = [number, number, number, number, number, number]

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

/** `m` then `n`: the matrix that applies `n` first, then `m` (as `m · n`) */
export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ]
}

export const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y]
export function rotation(deg: number): Mat {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return [c, s, -s, c, 0, 0]
}

/** where a target sits at rest: what it moves in and its own box (page px) */
export interface TargetGeom {
  /** its parent's coordinates → page px (the page itself: identity) */
  parent: Mat
  /** its transform origin in its parent's coordinates (the box's centre unless set) */
  cx: number
  cy: number
  /** its box's top-left corner in its parent's coordinates (where its pieces are placed) */
  x?: number
  y?: number
  /** its box's size (the base of % moves and clips) */
  w: number
  h: number
  /** its own box (0,0 – w,h) → page px, its own rotation included */
  box: Mat
  /** its colour (CSS currentColor: a glow, pieces without a colour of their own) */
  color?: string
  /** a material reveal's generated mask (pieces.ts MaskPlan), which `mk` steps through */
  mask?: MaskPlan
  /**
   * a picture inside its frame (split.ts, `picture`): clipped to its own box at rest, which
   * its moves do not move (the frame stays, the picture moves inside it)
   */
  frame?: true
  /** its own clipShape in its box, px, and its blend (motion/masks-blend.md 10.5) */
  clip?: ClipShape
  blend?: BlendMode
  /** px it draws past its box: its clips are measured in the box grown by it (10.2) */
  outset?: number
  /**
   * a pixel asset's frame group (svg-asset-library.md, 15 Hosts): captured at full opacity,
   * drawn at this one, its rest opacity, while no step sets its opacity, which is its own
   */
  rest?: number
}

/** a layer: what it draws (page px) and which targets move it, outermost first */
export interface LayerMeta {
  chain: string[]
  /** where its picture goes, page px */
  rect: { x: number; y: number; w: number; h: number }
  /** a video clip played from its Play command, or a 3D clip (element id) */
  media?: string
  /** the clip covers its box, cut at its edges (`MediaElement.fit`); else contained */
  cover?: true
  /** a video clip's crop and filters (`media/frame.ts`), when it has any */
  frame?: { scale: number; x: number; y: number; filters?: ImageFilters }
  /** a clip that stands still over its scene's transition (`MediaClip.still`) */
  steady?: true
  /** a 3D clip (docs/spec/video.md, 12) or an artwork: ms into the page its clock starts */
  clock?: number
  /** an animated SVG editor picture: its frames are drawn on the page (svg-editor.md) */
  artwork?: true
  /**
   * an artwork whose frames a code element draws (code.ts), each at `alpha`: the opacity of
   * it and its groups, which its still picture has and a frame has not;
   * a frame it cannot draw shows the poster
   */
  code?: { alpha: number }
  /** a living picture: its frames come from the Living Photo runtime (living-photo.md, 5) */
  living?: true
  /**
   * page-clock windows [from, to) in which the layer is drawn as the player shows it (an
   * effect canvas 2D cannot draw from one picture: text segments, overlays, a computed
   * style, a stroke drawn along its length, an outline morph, a text mark): at each
   * moment, or at `at` throughout (an entrance waiting at its first frame)
   */
  sampled?: { from: number; to: number; at?: number }[]
  /**
   * page-clock windows [from, to) in which the layer's picture is its text drawn from its
   * glyphs as step `step` (split.ts `allSteps`) lays them out at that moment (layers.ts);
   * its targets' moves, opacity and clips are drawn as usual
   */
  glyphs?: { from: number; to: number; step: number }[]
  /**
   * page-clock windows [from, to), each from a frame's own time, in which the layer is shown
   * larger than its picture is sharp: another picture of it at rest, of the part `rect` those
   * frames show at `scale`, takes its place (capture.ts); its op stays the sampler's
   */
  deep?: DeepPicture[]
  /** a hand-drawn boil's frames, each captured once */
  boil?: number[]
  /** the colours its element shows (tint.ts keys), each captured once (custom-motion-extras.md 12.9) */
  tints?: string[]
  /** never motion-blurred: an element opted out (docs/spec/motion/film-post.md, 11.1) */
  still?: true
  /** its picture is empty (nothing of it is on the page): only its pieces are drawn */
  blank?: true
  /** a pixel-art picture, drawn without smoothing (editors/design-styles.md, Pixel-art pictures) */
  pixelated?: true
  /**
   * a plain shape whose stroke draws on: while its parts play, the compositor strokes it
   * itself in place of its picture (split.ts `vectorOf`, stroke-draw.ts)
   */
  vector?: VectorShape
  /**
   * a plain shape or line with colour keyframes: the compositor paints it in its colour of
   * the moment in place of its picture (tint.ts)
   */
  recolour?: VectorShape
}

export interface DeepPicture {
  from: number
  to: number
  /** page px */
  rect: { x: number; y: number; w: number; h: number }
  /** output px per page px */
  scale: number
  /** the boil's frame and the colour it shows then */
  boil?: number
  tint?: string
}

/**
 * A shape as the compositor strokes it (docs/spec/editors/design-animation.md, Strokes
 * drawn on natively): its paths in its own box's px, flipped in that box as ShapeBody
 * flips it, and its paint.
 */
export interface VectorShape {
  /** the element: its parts are `id@stroke`, `id@fill`, `id@piece-k` */
  id: string
  /** its box's size */
  w: number
  h: number
  flipH?: true
  flipV?: true
  /** the outline, filled with `fill` when it has one */
  d: string
  fill?: string
  fillRule?: 'evenodd'
  /** the paths stroked: the outline, or each of its pieces, with the length its dash is cut by */
  strokes: { part: string; d: string; len: number }[]
  /** the stroke's colour; absent: none */
  stroke?: string
  width: number
  cap: 'butt' | 'round' | 'square'
  join: 'round' | 'bevel' | 'miter'
  /** the element's own opacity */
  alpha: number
  /** a dashed outline: its route and its dash pattern, px, which the drawn strokes reveal */
  dash?: { d: string; pattern: number[] }
  /** a stroke fading out at its end (utils/stroke-fade.ts): its route, length and share */
  fade?: { d: string; len: number; share: number }
  /** its glow (ElementNode: two drop shadows of half its size round the whole body) */
  glow?: { color: string; size: number }
}

/** how far a drawing stroke is drawn: each stroked path's draw (null: whole), the fill's opacity */
export interface VectorState {
  draw: (number | null)[]
  /** where each path's drawn stretch starts (a draw range); absent or null: its start */
  from?: (number | null)[]
  fill?: number
}

export interface PageMeta {
  /** page px */
  width: number
  height: number
  targets: Record<string, TargetGeom>
  layers: LayerMeta[]
}

/**
 * a clip in its target's own box, px: a rectangle (x, y, w, h; `r` its corners' radius), a
 * circle (cx, cy, r), an ellipse (cx, cy, rx, ry) or a polygon (x y pairs, filled nonzero as
 * CSS fills it)
 */
export type ClipShape =
  | { rect: [number, number, number, number]; r?: number }
  | { circle: [number, number, number] }
  | { ellipse: [number, number, number, number] }
  | { poly: number[] }

/** a CSS filter function with its length in page px (the drawing scales lengths) */
export type FilterFn =
  | ['blur', number]
  | ['brightness' | 'grayscale' | 'sepia' | 'saturate' | 'contrast', number]
  | ['hue-rotate', number]
  | ['drop-shadow', number, number, number, string]

/** a soft mask in a target's own box: a radial spot, or a material mask's frame */
export interface SoftMask {
  /** the box → page px, and its size */
  matrix: Mat
  w: number
  h: number
  /** [radius px, cx %, cy %, feather %] */
  spot?: [number, number, number, number]
  /** the generated mask and the frame (0 … n − 1) shown */
  mask?: { plan: MaskPlan; frame: number }
}

/** a generated piece drawn beside its element (registry.ts Piece) */
export interface PieceOp {
  look: Piece['look']
  /** its box (0,0 – w,h) → page px, its frame applied */
  matrix: Mat
  w: number
  h: number
  alpha: number
  color: string
  /** a ghost: the element's own picture (its layer) moved as the piece */
  ghost?: { layer: number; matrix: Mat }
  /** a ghost's clip in its own box (`matrix`) and its filters (docs/spec/motion.md, 9.17) */
  clip?: ClipShape
  filters?: FilterFn[]
}

/** one layer as drawn */
export interface DrawOp {
  layer: number
  alpha: number
  /** page px → page px: the layer's picture as its targets move it */
  matrix: Mat
  /** clip paths in their target's own box (`matrix`: that box → page px) */
  clips: { matrix: Mat; shape: ClipShape }[]
  /** a playing clip: seconds into it (its picture replaces the poster), and its box */
  clip?: number
  clipBox?: { matrix: Mat; w: number; h: number; cover?: true }
  /** CSS filters, innermost first, their lengths in page px */
  filters?: FilterFn[]
  /** soft masks, outermost first */
  masks?: SoftMask[]
  /** drawn as the player shows it at this page-clock time (LayerMeta.sampled) */
  sample?: number
  /** its picture: its text's glyphs laid out at this page-clock time (LayerMeta.glyphs) */
  glyphs?: number
  /** its picture: the one of LayerMeta.deep that starts at this page-clock time */
  deep?: number
  /** a hand-drawn boil's frame (LayerMeta.boil) */
  boil?: number
  /** its element's colour of the moment (LayerMeta.tints) */
  tint?: string
  /** its picture: its shape stroked as far as it is drawn (LayerMeta.vector) */
  vector?: VectorState
  /** pieces drawn right after the layer */
  pieces?: PieceOp[]
  /**
   * motion blur (blur.ts): this op and the `count - 1` after it move together; they are
   * drawn once and averaged over `moves` (page px → page px, one per sample across the
   * shutter), then through a blur of `smear` output px
   */
  trail?: { count: number; moves: Mat[]; smear?: number }
  /** how it mixes with what is below (its chain's innermost blend; masks-blend.md 10.5) */
  blend?: BlendMode
  /**
   * the groups around it that are drawn as one picture with what follows in them, outermost
   * first (nest.ts); what it has of its own lies inside the last of them
   */
  groups?: GroupLook[]
}

const pct = (n: number, of: number) => (n / 100) * of

/**
 * The move a frame makes, in page px, about the target's transform origin: translate,
 * rotate, then scale as CSS composes them; squash and stretch (`squash`, `sx`, `sy`) scale
 * each axis as the player does. A 3-D turn (`rx`, `ry`) is drawn flattened: the turned
 * axis shrinks by the cosine of the angle, without perspective (the notice says so).
 */
export function motionMatrix(f: MotionFrame, g: TargetGeom): Mat {
  const tx = (f.x ?? 0) + pct(f.xp ?? 0, g.w)
  const ty = (f.y ?? 0) + pct(f.yp ?? 0, g.h)
  const k = f.scale ?? 1
  const q = f.squash ?? 1
  const turnY = Math.cos(((f.ry ?? 0) * Math.PI) / 180)
  const turnX = Math.cos(((f.rx ?? 0) * Math.PI) / 180)
  const sx = (k / q) * (f.sx ?? 1) * turnY
  const sy = k * q * (f.sy ?? 1) * turnX
  const r = f.rotate ?? 0
  const [kx, ky] = f.skew ?? [0, 0]
  const [w, h] = f.wh ?? [1, 1]
  const inOwn = kx || ky || w !== 1 || h !== 1
  if (!tx && !ty && sx === 1 && sy === 1 && !r && !inOwn) return IDENTITY
  let local = mul(translate(g.cx + tx, g.cy + ty), rotation(r))
  local = mul(mul(local, [sx, 0, 0, sy, 0, 0]), translate(-g.cx, -g.cy))
  const move = mul(mul(g.parent, local), invert(g.parent))
  if (!inOwn) return move
  // the own width and height and the shear come after the element's own rotation (player.ts writes it after the own
  // transform): in the box's own axes, about the origin, which its own rotation keeps
  const [ox, oy] = applyMat(mul(invert(g.box), g.parent), g.cx, g.cy)
  const tan = (d: number) => Math.tan((d * Math.PI) / 180)
  const about = [w, h * tan(ky), w * tan(kx), h, 0, 0] as Mat
  const shaped = mul(mul(translate(ox, oy), about), translate(-ox, -oy))
  return mul(move, mul(mul(g.box, shaped), invert(g.box)))
}

/** where `m` takes the point (x, y) */
export const applyMat = (m: Mat, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

/** the box of `r` through each of `ms`, grown by `pad`: [left, top, right, bottom] */
export function boxOf(r: LayerMeta['rect'], ms: Mat[], pad = 0): Bounds {
  const pts = ms.flatMap((m) =>
    [r.x, r.x + r.w].flatMap((x) => [r.y, r.y + r.h].map((y) => applyMat(m, x, y))),
  )
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [
    Math.min(...xs) - pad,
    Math.min(...ys) - pad,
    Math.max(...xs) + pad,
    Math.max(...ys) + pad,
  ]
}

/** a matrix's average scale (filter lengths follow the element's own scale, as in CSS) */
export const scaleOf = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

/** `f`, given in an element's own px, in page px: `m` turns a shadow's offset too */
function onPage(f: FilterFn, m: Mat): FilterFn {
  if (f[0] === 'blur') return ['blur', f[1] * scaleOf(m)]
  if (f[0] !== 'drop-shadow') return f
  return [f[0], ...applyMat([m[0], m[1], m[2], m[3], 0, 0], f[1], f[2]), f[3] * scaleOf(m), f[4]]
}

/** the canvas 2D filter functions of a frame (the player's CSS filter, keyframes.ts frameCss) */
export function filtersOf(f: MotionFrame, color = '#ffffff'): FilterFn[] {
  const out: FilterFn[] = []
  if (f.bright !== undefined && f.bright !== 1) out.push(['brightness', f.bright])
  if (f.gray) out.push(['grayscale', f.gray])
  if (f.sepia) out.push(['sepia', f.sepia])
  if (f.blur) out.push(['blur', f.blur])
  if (f.saturate !== undefined && f.saturate !== 1) out.push(['saturate', f.saturate])
  if (f.contrast !== undefined && f.contrast !== 1) out.push(['contrast', f.contrast])
  if (f.hue) out.push(['hue-rotate', f.hue])
  if (f.lift)
    out.push([
      'drop-shadow',
      0,
      f.lift * 0.6,
      f.lift,
      `rgba(0,0,0,${Math.min(0.28, f.lift * 0.02)})`,
    ])
  if (f.plates && (f.plates[0] || f.plates[1])) {
    const [dx, dy] = f.plates
    const a = Math.min(0.55, Math.hypot(dx, dy) / 12)
    out.push(['drop-shadow', dx, dy, 0, `rgba(255,72,176,${a})`])
    out.push(['drop-shadow', -dx, -dy, 0, `rgba(0,120,191,${a})`])
  }
  if (f.glow) out.push(['drop-shadow', 0, 0, f.glow, color])
  if (f.hard) out.push(['drop-shadow', f.hard, f.hard, 0, '#000'])
  return out
}

/** a CSS transform origin (`50% 100%`, `left top`, `0 0`, px) in a box of `w` × `h` */
export function parseOrigin(origin: string, w: number, h: number): [number, number] {
  const words: Record<string, [number, 'x' | 'y' | '']> = {
    left: [0, 'x'],
    right: [100, 'x'],
    top: [0, 'y'],
    bottom: [100, 'y'],
    center: [50, ''],
  }
  const parts = origin.trim().split(/\s+/)
  let x = w / 2
  let y = h / 2
  const value = (part: string, of: number) =>
    part.endsWith('%') ? (parseFloat(part) / 100) * of : parseFloat(part) || 0
  // keywords may come in either order (`bottom left`)
  if (parts.length === 2 && words[parts[0]!]?.[1] === 'y' && words[parts[1]!]?.[1] !== 'y')
    parts.reverse()
  parts.slice(0, 2).forEach((part, i) => {
    const word = words[part]
    const of = i === 0 ? w : h
    const v = word ? (word[0] / 100) * of : value(part, of)
    if (i === 0) x = v
    else y = v
  })
  return [x, y]
}

/**
 * a frame's clip in its target's box (CSS: a circle's % radius is of the box's diagonal / √2;
 * `inset(0)` clips to the box, as the editor and the player draw it: a window's photo stays in),
 * measured in the box grown by `outset` on every side, as CSS's margin box (masks-blend.md 10.2)
 */
export function clipOf(f: MotionFrame, w: number, h: number, outset = 0): ClipShape | null {
  const shape = boxClip(f, w + 2 * outset, h + 2 * outset)
  return shape && outset ? moved(shape, -outset) : shape
}

/** a clip shape moved by `d` along both axes */
function moved(s: ClipShape, d: number): ClipShape {
  if ('poly' in s) return { poly: s.poly.map((v) => v + d) }
  if ('ellipse' in s) {
    const [cx, cy, rx, ry] = s.ellipse
    return { ellipse: [cx + d, cy + d, rx, ry] }
  }
  if ('circle' in s) {
    const [cx, cy, r] = s.circle
    return { circle: [cx + d, cy + d, r] }
  }
  const [x, y, w, h] = s.rect
  return { ...s, rect: [x + d, y + d, w, h] }
}

function boxClip(f: MotionFrame, w: number, h: number): ClipShape | null {
  if (f.polygon && f.polygon.length >= 6)
    return { poly: f.polygon.map((v, i) => pct(v, i % 2 ? h : w)) }
  if (f.ellipse) {
    const [rx, ry, cx, cy] = f.ellipse
    return { ellipse: [pct(cx, w), pct(cy, h), pct(rx, w), pct(ry, h)] }
  }
  if (f.circle) {
    const [r, cx, cy] = f.circle
    return { circle: [pct(cx, w), pct(cy, h), pct(r, Math.hypot(w, h) / Math.SQRT2)] }
  }
  if (f.inset) {
    const [top, right, bottom, left] = f.inset
    const x = pct(left, w)
    const y = pct(top, h)
    const rect: [number, number, number, number] = [
      x,
      y,
      Math.max(0, w - x - pct(right, w)),
      Math.max(0, h - y - pct(bottom, h)),
    ]
    return f.round ? { rect, r: f.round } : { rect }
  }
  return null
}

/** what a frame's pieces draw: each in its box beside the target, moved by its own frame */
function pieceOps(st: ElementState, g: TargetGeom, outer: Mat, ghost: number): PieceOp[] {
  const out: PieceOp[] = []
  for (const p of st.pieces ?? []) {
    const x = (g.x ?? g.cx - g.w / 2) + p.x
    const y = (g.y ?? g.cy - g.h / 2) + p.y
    const box = mul(g.parent, translate(x, y))
    const geom: TargetGeom = {
      parent: g.parent,
      cx: x + p.w / 2,
      cy: y + p.h / 2,
      w: p.w,
      h: p.h,
      box,
    }
    const move = mul(outer, motionMatrix(p.frame, geom))
    // a piece is unseen until its frames say otherwise (the player starts it at opacity 0)
    const alpha = p.frame.opacity ?? 0
    if (alpha <= 0) continue
    const op: PieceOp = {
      look: p.look,
      matrix: mul(move, box),
      w: p.w,
      h: p.h,
      alpha,
      color: p.color ?? g.color ?? '#ffffff',
    }
    if (p.look === 'ghost') {
      op.ghost = {
        layer: ghost,
        matrix: mul(move, mul(mul(g.parent, translate(p.x, p.y)), invert(g.parent))),
      }
      // a folded half or a panel: a copy clipped and shaded as the player draws it (9.17)
      const clip = clipOf(p.frame, p.w, p.h)
      if (clip) op.clip = clip
      const filters = filtersOf(p.frame, op.color)
      if (filters.length) op.filters = filters
    }
    out.push(op)
  }
  return out
}

/** the blend of the innermost target of a chain that has one */
const blendOf = (meta: PageMeta, chain: string[]): BlendMode | undefined =>
  chain
    .map((key) => meta.targets[key]?.blend)
    .filter(Boolean)
    .at(-1)

/** the moment a sampled layer shows at `t`, or undefined outside its windows */
export const sampledAt = (windows: LayerMeta['sampled'], t: number): number | undefined => {
  const w = windows?.find((w) => t >= w.from && t < w.to)
  return w ? (w.at ?? t) : undefined
}

/** a drawing stroke's parts as the sampler has them now; null when none of them plays */
function vectorState(v: VectorShape, states: Map<string, ElementState>): VectorState | null {
  const fill = states.get(`${v.id}@fill`)
  const parts = v.strokes.map((s) => states.get(`${v.id}@${s.part}`))
  if (!fill && !parts.some(Boolean)) return null
  const out: VectorState = { draw: parts.map((st) => st?.draw ?? null) }
  if (parts.some((st) => st?.drawFrom !== undefined))
    out.from = parts.map((st) => st?.drawFrom ?? null)
  if (fill?.fill !== undefined) out.fill = fill.fill
  return out
}

/**
 * The draw list of one page at one moment (states from the sampler, `local` ms on the
 * page's clock): each layer with its targets' moves, clips, filters and soft masks
 * multiplied out, outermost first; a layer the player must show (`sampled`) as it is.
 */
export function pageOps(
  meta: PageMeta,
  states: Map<string, ElementState>,
  clips: Map<string, number | null> = new Map(),
  local = 0,
): DrawOp[] {
  const ops: DrawOp[] = []
  const nested: Nested[] = []
  meta.layers.forEach((layer, i) => {
    // a video's element outside its time is not drawn (docs/spec/video.md, 1)
    if (layer.chain.some((key) => states.get(key)?.out)) return
    const sample = sampledAt(layer.sampled, local)
    if (sample !== undefined) {
      // before its first entrance the player hides it: the first frame it waits at (a
      // decode's scrambled glyphs, a round cap's dot) is not there yet (motion.md, 9.36)
      if (layer.chain.some((key) => states.get(key)?.visible === false)) return
      // the player's picture has every move and clip in it; the pieces and blend are drawn here
      const op: DrawOp = { layer: i, alpha: 1, matrix: IDENTITY, clips: [], sample }
      const mode = blendOf(meta, layer.chain)
      if (mode) op.blend = mode
      const key = layer.chain.at(-1)
      const st = key ? states.get(key) : undefined
      const g = key ? meta.targets[key] : undefined
      if (st?.visible && st.pieces?.length && g) op.pieces = pieceOps(st, g, IDENTITY, i)
      ops.push(op)
      return
    }
    let alpha = 1
    let matrix = IDENTITY
    const looks: Nested['looks'] = []
    const pieces: PieceOp[] = []
    let boil: number | undefined
    for (const key of layer.chain) {
      const st = states.get(key)
      const g = meta.targets[key]
      const shapes: DrawOp['clips'] = []
      const filters: FilterFn[] = []
      const masks: SoftMask[] = []
      const own = Math.max(0, st?.opacity ?? g?.rest ?? 1)
      if (st || g?.clip || g?.blend || own < 1)
        looks.push({ key, alpha: own, clips: shapes, filters, masks, blend: g?.blend })
      alpha *= own
      // a still target's own clip (masks-blend.md 10.5)
      if (!st && g?.clip) shapes.push({ matrix: mul(matrix, g.box), shape: g.clip })
      if (!st) continue
      if (!st.visible) return
      if (g) {
        const outer = matrix
        if (g.frame) shapes.push({ matrix: mul(outer, g.box), shape: { rect: [0, 0, g.w, g.h] } })
        matrix = mul(matrix, motionMatrix(st, g))
        const box = mul(matrix, g.box)
        // an animated clip replaces the target's own (CSS: the animation's clip-path wins)
        const shape = clipOf(st, g.w, g.h, g.outset) ?? g.clip
        if (shape) shapes.push({ matrix: box, shape })
        filters.push(...filtersOf(st, g.color).map((f) => onPage(f, box)))
        if (st.spot) masks.push({ matrix: box, w: g.w, h: g.h, spot: st.spot })
        if (st.mk !== undefined && g.mask) {
          const n = g.mask.n - 1
          masks.push({
            matrix: box,
            w: g.w,
            h: g.h,
            mask: { plan: g.mask, frame: n > 0 ? Math.round(st.mk * n) : 0 },
          })
        }
        // the pieces of the layer's own target
        if (key === layer.chain.at(-1) && st.pieces?.length)
          pieces.push(...pieceOps(st, g, outer, i))
      }
      if (st.boil !== undefined && st.boil >= 0) boil = Math.round(st.boil)
    }
    if (alpha <= 0 && !pieces.length) return
    const op: DrawOp = { layer: i, alpha: 1, matrix, clips: [] }
    if (pieces.length) op.pieces = pieces
    if (boil !== undefined && layer.boil?.includes(boil)) op.boil = boil
    const tint = layerTint(layer, states)
    if (tint) op.tint = tint
    if (layer.glyphs?.some((w) => local >= w.from && local < w.to)) op.glyphs = local
    const deep = layer.deep?.find((w) => local >= w.from && local < w.to)
    if (deep) op.deep = deep.from
    const vector = layer.vector && vectorState(layer.vector, states)
    if (vector) op.vector = vector
    const clip = layer.media ? clips.get(layer.media) : undefined
    const g = layer.media ? meta.targets[layer.media] : undefined
    if (clip != null && g) {
      op.clip = clip
      op.clipBox = { matrix: mul(matrix, g.box), w: g.w, h: g.h }
      if (layer.cover) op.clipBox.cover = true
    }
    // an empty layer that moves would still be blurred, over the whole frame (blur.ts)
    const own = op.glyphs ?? op.deep ?? op.clip
    if (layer.blank && own === undefined && !pieces.length) return
    ops.push(op)
    const cut = !!op.clipBox && !!(layer.cover || layer.frame)
    // letters fly out of the box their text rests in, a clip may fill more than its poster
    const loose = op.glyphs !== undefined || !!op.clipBox
    const box = (pad: number) => (loose ? null : boxOf(layer.rect, [matrix], pad))
    nested.push({ op, looks, cut, box })
  })
  nestLooks(nested)
  return ops
}

/**
 * When a clip shows which of its seconds at `t` ms on its page's clock: from its Play
 * command on (PowerPoint's play from the start), held at a Pause, back to its poster
 * (null) at a Stop; null before it plays. A video's clip (`Step.clip`, docs/spec/video.md,
 * 11) plays on from where a Pause left it, from its offset at the earliest, at its rate.
 */
export function clipTime(
  timeline: Pick<Timeline, 'auto' | 'clicks'>,
  clicks: number[],
  id: string,
  t: number,
): number | null {
  return clipState(timeline, clicks, id, t)?.seconds ?? null
}

/** `clipTime`, and whether the clip is playing then (a preview's own players follow it) */
export function clipState(
  timeline: Pick<Timeline, 'auto' | 'clicks'>,
  clicks: number[],
  id: string,
  t: number,
): { seconds: number; running: boolean } | null {
  const commands: { at: number; s: Step }[] = []
  const group = (steps: Step[], at: number) => {
    let start = 0
    for (const s of steps) {
      start += s.delay
      if (s.id === id && s.kind === 'media') commands.push({ at: at + start, s })
    }
  }
  group(timeline.auto, 0)
  timeline.clicks.forEach((steps, k) => {
    const at = clicks[k]
    if (at !== undefined) group(steps, at)
  })
  commands.sort((a, b) => a.at - b.at)
  /** ms of the source shown, and the play that runs */
  let shown: number | null = null
  let playing: { at: number; from: number; rate: number } | null = null
  const position = (at: number) => playing!.from + (at - playing!.at) * playing!.rate
  for (const { at, s } of commands) {
    if (at > t) break
    if (playing) shown = position(at)
    if (s.effect === 'play') {
      const from: number = s.clip ? Math.max(shown ?? 0, s.clip.offset) : 0
      if (!playing || !s.clip) playing = { at, from, rate: s.clip?.rate ?? 1 }
      shown = from
    } else {
      playing = null
      if (s.effect === 'stop') shown = null
    }
  }
  if (playing) return { seconds: position(t) / 1000, running: true }
  return shown === null ? null : { seconds: shown / 1000, running: false }
}

/** a page drawn in a frame */
export interface PageDraw {
  /** the plan's page */
  page: number
  ops: DrawOp[]
  /** the last of them where they stand still over the page's transition */
  over?: DrawOp[]
  /** the incoming page in a transition: its frame on the whole page, and its origin */
  transition?: MotionFrame
  origin?: string
  /** the page shaken by an effect (caption slam), px */
  shake?: [number, number]
  /** a deck's fly-through, drawn before this page (fly-through.ts): the pages' fills, then the fly-through */
  under?: FlyThroughUnder
  /** the page laid out by a fly-through plane: page px → page px, and its opacity */
  plane?: { matrix: Mat; opacity: number }
}

/** whatever the frame needs of each planned page */
export interface PageInput {
  meta: PageMeta
}

/**
 * the draw list of planned page `i` at `local` ms on its clock; code draws the frame's `own`
 * moment where `local` holds the page's end (plan.ts `videoAt`)
 */
export function sampleAt(
  plan: VideoPlan,
  i: number,
  input: PageInput,
  local: number,
  own = local,
): PageDraw {
  const p = plan.pages[i]!
  const states = sampleTimeline(p.timeline, local, { clicks: p.clicks })
  const clips = new Map<string, number | null>()
  for (const layer of input.meta.layers)
    if (layer.media)
      clips.set(
        layer.media,
        layer.code
          ? own / 1000
          : layer.clock !== undefined
            ? local >= layer.clock
              ? (local - layer.clock) / 1000
              : null
            : clipTime(p.timeline, p.clicks, layer.media, local),
      )
  const draw: PageDraw = { page: i, ops: pageOps(input.meta, states, clips, local) }
  // the page moves with every shake (the player adds them on the page's root)
  let sx = 0
  let sy = 0
  for (const st of states.values())
    if (st.shake && st.visible) {
      sx += st.shake[0]
      sy += st.shake[1]
    }
  if (sx || sy) draw.shake = [sx, sy]
  return draw
}

/** The frame at `t` ms on the video's clock: the pages drawn, bottom first. */
export function frameScene(
  plan: VideoPlan,
  t: number,
  input: (planIndex: number) => PageInput,
  /** ms a frame lasts: a page's last frame before a cut shows its end (plan.ts `videoAt`) */
  frame = 0,
  /** a deck with a fly-through: its kind's planes (fly-through.ts `flyThroughPlanes`) */
  planes?: (t: number) => PlaneShot[],
): PageDraw[] {
  const at = videoAt(plan, t, frame)
  const flat = slidesOf(plan.flyThrough?.flyThrough) === 'flat'
  if (plan.flyThrough && planes && !flat) {
    const stops = plan.pages.map((p) => p.stop)
    return flyThroughScene(
      plan.flyThrough,
      stops,
      at,
      (i, local) => sampleAt(plan, i, input(i), local),
      planes,
      (i) => input(i).meta.layers.map((l) => l.chain),
    )
  }
  const out: PageDraw[] = []
  if (at.previous && (!flat || at.transition))
    out.push(sampleAt(plan, at.previous.index, input(at.previous.index), at.previous.local))
  const current = sampleAt(plan, at.current, input(at.current), at.local, at.own)
  if (at.transition) {
    current.transition = transitionFrame(
      at.transition.effect,
      at.transition.duration,
      at.transition.local,
      at.transition.params,
    )
    const origin = transitionOrigin(at.transition.effect)
    if (origin) current.origin = origin
    const steady = (draw: PageDraw | undefined, op: DrawOp) =>
      !!draw && !!input(draw.page).meta.layers[op.layer]?.steady
    // a black screen over the picture keeps it on the page
    let first = current.ops.length
    while (first > 0 && steady(current, current.ops[first - 1]!)) first--
    if (out[0]?.ops.some((op) => steady(out[0], op)) && first < current.ops.length)
      current.over = current.ops.splice(first)
  }
  out.push(current)
  if (flat && plan.flyThrough) {
    const { t, u } = flyThroughDrive(
      plan.flyThrough,
      plan.pages.map((p) => p.stop),
      at,
    )
    out[0]!.under = {
      t,
      fills: at.previous
        ? [
            { page: at.previous.index, alpha: 1 },
            { page: at.current, alpha: u },
          ]
        : [{ page: at.current, alpha: 1 }],
    }
  }
  return out
}
