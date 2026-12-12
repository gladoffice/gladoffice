// SPDX-License-Identifier: Apache-2.0
// The motion checker's film (docs/spec/motion/checker.md): a video document sampled frame by
// frame with the export's own timing model (planVideo, videoAt, sampleTimeline), each
// element's on-screen box, opacity and blur composed through its groups. Pure: no DOM, no
// clock, so the CLI, the template validator and the in-app agent read the same numbers.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { sampleTimeline, stepRuns, type ElementState } from '../animation/sample'
import type { Step } from '../animation/timeline'
import { planVideo, videoAt, type PlannedPage } from '../export/video/plan'
import { autoplays } from './model'
import { clipOutline } from '../utils/polygon'
import { clipOutset } from '../animation/clip-shape'
import type { MotionFrame } from '../animation/frame'
import { clipOf } from '../export/video/scene'

/** a 2-D affine map [a, b, c, d, e, f]: (x, y) → (a·x + c·y + e, b·x + d·y + f) */
type Affine = [number, number, number, number, number, number]

/** a drawn element (not a group) of a scene */
export interface FilmLeaf {
  id: string
  el: CanvasElement
  /** the ids of its groups, outermost first */
  groups: string[]
  /** the top-level element it belongs to below the scene's camera layers (`FilmScene.units`) */
  unit: string
  text: boolean
  /** a picture or a video clip */
  picture: boolean
  /** words a reader reads (a CJK character counts half a word) */
  words: number
}

/** one sampled moment of a scene */
export interface FilmFrame {
  /** ms on the scene's clock and on the video's */
  t: number
  vt: number
  /** a page transition is playing into this scene */
  transition: boolean
  /** per leaf: its box's four corners on screen (8 numbers), opacity, blur and the rest */
  corners: Float64Array
  alpha: Float64Array
  blur: Float64Array
  /**
   * per leaf: the box on screen its clips leave visible, its groups' and its own (x0, y0, x1,
   * y1; infinite without a clip, empty when they hide it all): video-gaps item 16
   */
  clip: Float64Array
  rest: string[]
  /**
   * per element id (groups too): its own motion without its groups' and the page camera's,
   * as the four corners of its box in its group, its opacity, blur, scale, turn and the rest
   */
  own: Map<
    string,
    {
      corners: number[]
      alpha: number
      blur: number
      scale: number
      rotate: number
      rest: string
      /** the rest with the page camera's steps */
      full: string
      /** a camera layer: its own motion with the page camera's */
      cam?: { corners: number[]; scale: number; blur: number; rotate: number }
    }
  >
  /** a video clip or a light field plays on screen */
  playing: boolean
}

export interface FilmScene {
  /** the document's page index */
  index: number
  page: Page
  /** ms on the video's clock, and the scene's length */
  start: number
  length: number
  transition?: PlannedPage['transition']
  leaves: FilmLeaf[]
  frames: FilmFrame[]
  /** every step that plays and its start on the scene's clock (the sampler's own rule) */
  runs: { s: Step; at: number }[]
  /** elements by id, groups too, with their place */
  elements: Map<string, { el: CanvasElement; parent?: string }>
  /** the camera layers: full-frame groups, pictures and clips that move as a whole */
  cameras: Set<string>
}

export interface Film {
  width: number
  height: number
  fps: number
  duration: number
  scenes: FilmScene[]
}

const IDENTITY: Affine = [1, 0, 0, 1, 0, 0]

const mul = (m: Affine, n: Affine): Affine => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

/** the map of an element's own box (0..w, 0..h) into its parent's space, moved by `st` */
function placeOf(el: CanvasElement, st: ElementState | undefined): Affine {
  const w = el.width
  const h = el.height
  const dx = (st?.x ?? 0) + ((st?.xp ?? 0) / 100) * w
  const dy = (st?.y ?? 0) + ((st?.yp ?? 0) / 100) * h
  const s = st?.scale ?? 1
  const squash = st?.squash ?? 1
  const sx = (s / squash) * (st?.sx ?? 1)
  const sy = s * squash * (st?.sy ?? 1)
  const r = (((el.rotation ?? 0) + (st?.rotate ?? 0)) * Math.PI) / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  // translate(centre + move) · rotate · scale · translate(−w/2, −h/2)
  const a = cos * sx
  const b = sin * sx
  const c = -sin * sy
  const d = cos * sy
  const cx = el.x + w / 2 + dx
  const cy = el.y + h / 2 + dy
  return [a, b, c, d, cx - a * (w / 2) - c * (h / 2), cy - b * (w / 2) - d * (h / 2)]
}

const cornersOf = (m: Affine, w: number, h: number): number[] => [
  m[4],
  m[5],
  m[0] * w + m[4],
  m[1] * w + m[5],
  m[0] * w + m[2] * h + m[4],
  m[1] * w + m[3] * h + m[5],
  m[2] * h + m[4],
  m[3] * h + m[5],
]

/** the keys of a state the corners, opacity and blur already hold */
const PLACED = new Set([
  'x',
  'y',
  'xp',
  'yp',
  'scale',
  'squash',
  'sx',
  'sy',
  'rotate',
  'opacity',
  'blur',
])
const QUIET = new Set(['visible', 'base', 'out', 'shake'])

const round = (v: unknown): string =>
  typeof v === 'number'
    ? String(Math.round(v * 1000))
    : Array.isArray(v) && v.every((n) => typeof n === 'number')
      ? v.map(round).join(',')
      : JSON.stringify(v)

/** everything else a state draws differently (masks, strokes drawn, filters, pieces, text) */
function restOf(st: ElementState | undefined): string {
  if (!st) return ''
  let out = ''
  for (const k in st) {
    if (PLACED.has(k) || QUIET.has(k)) continue
    const v = st[k as keyof ElementState]
    if (v !== undefined) out += `${k}:${round(v)};`
  }
  return out
}

const CJK = /[぀-ヿ㐀-鿿가-힯豈-﫿]/g

/** words to read: whitespace-separated words, a CJK character half a word */
export function wordCount(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0
  const rest = text.replace(CJK, ' ').trim()
  return (rest ? rest.split(/\s+/).length : 0) + Math.ceil(cjk / 2)
}

/** a box (page px) covers the frame: over `share` of its area, reaching every edge */
const covers = (x: number, y: number, w: number, h: number, width: number, height: number) =>
  w * h >= CAMERA_AREA * width * height &&
  x <= width * 0.08 &&
  y <= height * 0.08 &&
  x + w >= width * 0.92 &&
  y + h >= height * 0.92

/** a layer's box covers this share of the frame to be a camera layer */
const CAMERA_AREA = 0.85

const CUT_NAME = /(^|[-_/:.])cut(out)?([-_.]|$)/i

/** a picture named as a cut-out (`…-cut.webp`, `cutout-…`): a subject, never a camera layer */
export const isCutout = (el: CanvasElement): boolean =>
  el.type === 'image' && (CUT_NAME.test(el.src ?? '') || CUT_NAME.test(el.picture ?? ''))

/** a group whose pictures are all cut-outs (one at least): it carries a subject */
function carriesCutout(group: CanvasElement): boolean {
  const pictures: CanvasElement[] = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'group') walk(el.children)
      else if (el.type === 'image' || el.type === 'media') pictures.push(el)
    }
  }
  if (group.type === 'group') walk(group.children)
  return pictures.length > 0 && pictures.every(isCutout)
}

/** keyframe properties that move a layer as a camera does (and a rack focus's blur) */
const CAMERA_PROPS = ['x', 'y', 'xp', 'yp', 'scale', 'rotate', 'blur'] as const

/** a step that moves, scales, turns or blurs its element (not only fades or clips it) */
export const moves = (s: Step): boolean =>
  !!s.kf?.some((f) =>
    CAMERA_PROPS.some((k) => f[k] !== undefined && f[k] !== (k === 'scale' ? 1 : 0)),
  )

/**
 * The scene's camera layers (docs/spec/motion/checker.md, Camera): every group, picture or
 * clip whose box covers the frame and that its own steps move, scale, turn or blur, the
 * layers of a parallax (two or more at one level, wider than the frame, each moved by its
 * own steps), and of
 * the elements the page camera moves those that cover the frame, else the largest.
 */
function cameraLayers(page: Page, runs: { s: Step }[], width: number, height: number): Set<string> {
  const own = new Set<string>()
  const paged = new Set<string>()
  for (const { s } of runs) {
    if (s.win || s.kind === 'media') continue
    if (s.kind === 'camera') paged.add(s.id)
    else if (moves(s)) own.add(s.id)
  }
  const out = new Set<string>()
  let largest: { id: string; area: number } | undefined
  const walk = (els: CanvasElement[], dx: number, dy: number) => {
    // a parallax camera: two or more layers wider than the frame, each moved by its own
    // steps (by its own amount), at one level
    const wide = els.filter(
      (el) =>
        !el.hidden &&
        el.type !== 'text' &&
        own.has(el.id) &&
        el.x + dx <= 0 &&
        el.x + dx + el.width >= width,
    )
    if (wide.length >= 2) for (const el of wide) out.add(el.id)
    for (const el of els) {
      if (el.hidden) continue
      const layer =
        el.type === 'group'
          ? !carriesCutout(el)
          : el.type === 'media' || (el.type === 'image' && !isCutout(el))
      const full = covers(el.x + dx, el.y + dy, el.width, el.height, width, height)
      if (layer && full && (own.has(el.id) || paged.has(el.id))) out.add(el.id)
      // a map's camera moves its View group inside the map's box (map-element.md, 7)
      if (el.type === 'group' && el.map?.camera?.length)
        for (const c of el.children) if (c.name === 'View' && own.has(c.id)) out.add(c.id)
      if (paged.has(el.id) && el.width * el.height > (largest?.area ?? 0))
        largest = { id: el.id, area: el.width * el.height }
      if (el.type === 'group') walk(el.children, dx + el.x, dy + el.y)
    }
  }
  walk(page.elements, 0, 0)
  if (largest && ![...paged].some((id) => out.has(id))) out.add(largest.id)
  return out
}

/** the elements whose own states make up a unit's motion: the unit and what it holds */
function sceneParts(page: Page, cameras: Set<string>) {
  const elements = new Map<string, { el: CanvasElement; parent?: string }>()
  const leaves: FilmLeaf[] = []
  const walk = (els: CanvasElement[], groups: string[], unit: string | undefined) => {
    for (const el of els) {
      if (el.hidden) continue
      elements.set(el.id, { el, ...(groups.length ? { parent: groups.at(-1) } : {}) })
      // below the camera layers, each top element is a unit
      const own = unit ?? (cameras.has(el.id) && el.type === 'group' ? undefined : el.id)
      if (el.type === 'group') walk(el.children, [...groups, el.id], own)
      else
        leaves.push({
          id: el.id,
          el,
          groups,
          unit: own ?? el.id,
          text: el.type === 'text' && !!el.text?.trim(),
          picture: (el.type === 'image' && !!el.src && !el.generated) || el.type === 'media',
          words: el.type === 'text' ? wordCount(el.text ?? '') : 0,
        })
    }
  }
  walk(page.elements, [], undefined)
  return { elements, leaves }
}

/** a count up's text needs the element texts (the sampler's `texts`) */
function textsOf(page: Page): Map<string, string> {
  const texts = new Map<string, string>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') texts.set(el.id, el.text)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  return texts
}

/**
 * The document as a film: every scene sampled at `fps` on the video's clock, as the video
 * export draws it (full motion).
 */
export function filmOf(
  doc: Pick<ArtboardDocument, 'width' | 'height' | 'pages'> &
    Partial<Pick<ArtboardDocument, 'id' | 'template' | 'motion'>>,
  fps = 30,
): Film {
  const video = { id: '', ...doc, kind: 'video' } as ArtboardDocument
  const plan = planVideo(video, {
    pages: doc.pages.map((_, i) => i),
    perPage: 5000,
  })
  const { width, height } = doc
  const scenes: FilmScene[] = plan.pages.map((p) => {
    const page = doc.pages[p.index]!
    const runs = stepRuns(p.timeline)
    const cameras = cameraLayers(page, runs, width, height)
    const { elements, leaves } = sceneParts(page, cameras)
    return {
      index: p.index,
      page,
      start: p.start,
      length: p.duration,
      ...(p.transition ? { transition: p.transition } : {}),
      leaves,
      frames: [],
      runs,
      elements,
      cameras,
    }
  })
  const texts = scenes.map((s) => textsOf(s.page))
  // each element's own motion leaves the page camera out (it moves the whole frame)
  const bare = plan.pages.map((p) =>
    p.timeline.camera?.some((s) => s.kind === 'camera')
      ? { ...p.timeline, camera: p.timeline.camera.filter((s) => s.kind !== 'camera') }
      : undefined,
  )
  const count = Math.max(1, Math.round((plan.duration * fps) / 1000))
  for (let n = 0; n < count; n++) {
    const vt = (n * 1000) / fps
    const at = videoAt(plan, vt)
    const scene = scenes[at.current]!
    const opts = { texts: texts[at.current] }
    const states = sampleTimeline(plan.pages[at.current]!.timeline, at.local, opts)
    const without = bare[at.current]
    const own = without ? sampleTimeline(without, at.local, opts) : states
    scene.frames.push(frameOf(scene, states, own, at.local, vt, !!at.transition))
  }
  return { width, height, fps, duration: plan.duration, scenes }
}

function frameOf(
  scene: FilmScene,
  states: Map<string, ElementState>,
  bare: Map<string, ElementState>,
  t: number,
  vt: number,
  transition: boolean,
): FilmFrame {
  const n = scene.leaves.length
  const corners = new Float64Array(n * 8)
  const alpha = new Float64Array(n)
  const blur = new Float64Array(n)
  const rest: string[] = []
  const own: FilmFrame['own'] = new Map()
  let playing = false
  // each group's map, opacity and blur, from the outside in
  const placed = new Map<string, { m: Affine; alpha: number; blur: number }>()
  const place = (id: string): { m: Affine; alpha: number; blur: number } => {
    const hit = placed.get(id)
    if (hit) return hit
    const { el, parent } = scene.elements.get(id)!
    const up = parent ? place(parent) : { m: IDENTITY, alpha: 1, blur: 0 }
    const st = states.get(id)
    const local = placeOf(el, st)
    const shown = st && (st.out || !st.visible) ? 0 : 1
    const a = shown * (el.opacity ?? 1) * (st?.opacity ?? 1)
    const out = { m: mul(up.m, local), alpha: up.alpha * a, blur: up.blur + (st?.blur ?? 0) }
    placed.set(id, out)
    const b = bare === states ? st : bare.get(id)
    const drawn = restOf(st)
    own.set(id, {
      corners: cornersOf(b === st ? local : placeOf(el, b), el.width, el.height),
      alpha: (b && (b.out || !b.visible) ? 0 : 1) * (el.opacity ?? 1) * (b?.opacity ?? 1),
      blur: b?.blur ?? 0,
      scale: b?.scale ?? 1,
      rotate: b?.rotate ?? 0,
      rest: b === st ? drawn : restOf(b),
      full: drawn,
      ...(scene.cameras.has(id)
        ? {
            cam: {
              corners: cornersOf(local, el.width, el.height),
              scale: st?.scale ?? 1,
              blur: st?.blur ?? 0,
              rotate: st?.rotate ?? 0,
            },
          }
        : {}),
    })
    return out
  }
  // each element's clip on screen as a box: its state's clip while a step has one, else its clipShape
  const clips = new Map<string, number[] | null>()
  const clipped = (id: string): number[] | null => {
    if (clips.has(id)) return clips.get(id)!
    const { el, parent } = scene.elements.get(id)!
    const up = parent ? clipped(parent) : null
    const st = states.get(id)
    const g = clipOutset(el)
    const shape = st && clipOf(st, 1, 1) ? st : (el.clipShape as MotionFrame | undefined)
    const pts = clipOutline(shape, el.width + 2 * g, el.height + 2 * g)
    let box = up
    if (pts) {
      const m = place(id).m
      const xs = pts.map(([x, y]) => m[0] * (x - g) + m[2] * (y - g) + m[4])
      const ys = pts.map(([x, y]) => m[1] * (x - g) + m[3] * (y - g) + m[5])
      const own = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
      box = up
        ? [
            Math.max(up[0]!, own[0]!),
            Math.max(up[1]!, own[1]!),
            Math.min(up[2]!, own[2]!),
            Math.min(up[3]!, own[3]!),
          ]
        : own
    }
    clips.set(id, box)
    return box
  }
  const clip = new Float64Array(n * 4)
  scene.leaves.forEach((leaf, i) => {
    const p = place(leaf.id)
    clip.set(clipped(leaf.id) ?? [-Infinity, -Infinity, Infinity, Infinity], i * 4)
    corners.set(cornersOf(p.m, leaf.el.width, leaf.el.height), i * 8)
    alpha[i] = Math.max(0, Math.min(1, p.alpha))
    blur[i] = p.blur
    rest.push(own.get(leaf.id)!.full)
    // a clip plays by itself; a light field moves every frame (video.md, 14)
    if (p.alpha > 0.02 && (autoplays(leaf.el) || leaf.el.type === 'lightfield')) playing = true
  })
  for (const id of scene.elements.keys()) place(id)
  return { t, vt, transition, corners, alpha, blur, clip, rest, own, playing }
}

/** the largest distance one of a box's corners moved between two frames, px */
export function cornerMove(a: ArrayLike<number>, b: ArrayLike<number>, at = 0): number {
  let max = 0
  for (let k = 0; k < 8; k += 2) {
    const d = Math.hypot(a[at + k]! - b[at + k]!, a[at + k + 1]! - b[at + k + 1]!)
    if (d > max) max = d
  }
  return max
}

/** whether a leaf's box (8 corners at `at`) overlaps the frame */
export function onScreen(c: ArrayLike<number>, at: number, width: number, height: number): boolean {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let k = 0; k < 8; k += 2) {
    x0 = Math.min(x0, c[at + k]!)
    x1 = Math.max(x1, c[at + k]!)
    y0 = Math.min(y0, c[at + k + 1]!)
    y1 = Math.max(y1, c[at + k + 1]!)
  }
  return x1 > 0 && y1 > 0 && x0 < width && y0 < height
}
