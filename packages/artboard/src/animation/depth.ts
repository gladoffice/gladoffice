// SPDX-License-Identifier: Apache-2.0
// Depth (docs/spec/motion.md, 5.2): how far an element is from the page plane, which the
// camera and scroll parallax move it by.
import type { CanvasElement, ImageElement, Page } from '../types'
import type { MotionFrame } from './frame'
import { fnv1a } from './random'

const NO_DEPTH_ROLES = new Set(['footer', 'page-number'])

/**
 * The element's depth: its own (`depth`), else inferred from what it is. −1 far … 1 near,
 * 0 the page plane, null fixed (textures, page furniture, masters).
 */
export function depthOf(el: CanvasElement, page: { width: number; height: number }): number | null {
  if (el.depth !== undefined) return el.depth
  if (el.master || el.deco === 'texture' || (el.role && NO_DEPTH_ROLES.has(el.role))) return null
  if (el.deco === 'ornament') {
    if (el.ornamentKind === 'corner') return 0.2
    if (el.ornamentKind === 'edge') return -0.2
    return fnv1a(el.id) % 2 ? 0.2 : -0.2
  }
  // a solid ground or band stays on the page plane: moving it would only show its edges
  if (el.type !== 'image') return 0
  if (el.deco === 'ground') return -1
  // a full-bleed picture: it spans the page's width or height edge to edge
  const fullWidth = el.x <= 1 && el.x + el.width >= page.width - 1
  const fullHeight = el.y <= 1 && el.y + el.height >= page.height - 1
  if (fullWidth || fullHeight) return -1
  if (el.width * el.height >= 0.15 * page.width * page.height) return -0.5
  return 0
}

/**
 * A far picture moved by (x, y) page px keeps its frame: it is scaled just enough to
 * cover the frame and clipped to it, so its edges never show (6.3). Nothing for other
 * elements, rotated ones, or no move.
 */
export function cover(
  el: { type: string; width: number; height: number; rotation: number },
  depth: number | null,
  x: number,
  y: number,
): MotionFrame {
  if (el.type !== 'image' || depth === null || depth >= 0 || el.rotation) return {}
  const w = Math.max(1, el.width)
  const h = Math.max(1, el.height)
  const s = 1 + 2 * Math.max(Math.abs(x) / w, Math.abs(y) / h)
  const margin = 0.5 * (1 - 1 / s)
  const pct = (n: number) => Math.round(n * 1e5) / 1e3
  return {
    scale: s,
    inset: [
      pct(margin - y / (s * h)),
      pct(margin + x / (s * w)),
      pct(margin + y / (s * h)),
      pct(margin - x / (s * w)),
    ],
  }
}

/**
 * A far picture's pan by (x, y) page px inside its own frame (docs/spec/motion.md, 2.4,
 * Inside the frame): the frame part (`picture`) moves by that much in % of the box and is
 * scaled about its centre just enough to keep the frame covered; the frame clips it, so the
 * box never moves or scales. Null for anything but a far picture.
 */
export function panInFrame(
  el: { type: string; width: number; height: number },
  depth: number | null,
  x: number,
  y: number,
): { xp: number; yp: number; scale: number } | null {
  if (el.type !== 'image' || depth === null || depth >= 0) return null
  const w = Math.max(1, el.width)
  const h = Math.max(1, el.height)
  const r = (n: number) => Math.round(n * 1e5) / 1e5 || 0
  return {
    xp: r((100 * x) / w),
    yp: r((100 * y) / h),
    scale: r(1 + 2 * Math.max(Math.abs(x) / w, Math.abs(y) / h)),
  }
}

/**
 * The page camera's focus (docs/spec/motion.md, 5.1): the centre of its largest cut-out (a
 * picture nearer than the page plane), else of its largest picture, else the page's centre.
 */
export function cameraFocus(
  page: Pick<Page, 'elements'>,
  size: { width: number; height: number },
): { x: number; y: number } {
  const pictures = page.elements.filter((el) => el.type === 'image' && !el.hidden)
  const area = (el: CanvasElement) => el.width * el.height
  const largest = (els: CanvasElement[]) =>
    els.reduce<CanvasElement | null>((a, b) => (!a || area(b) > area(a) ? b : a), null)
  const hero = largest(pictures.filter((el) => (depthOf(el, size) ?? 0) > 0)) ?? largest(pictures)
  return hero
    ? { x: hero.x + hero.width / 2, y: hero.y + hero.height / 2 }
    : { x: size.width / 2, y: size.height / 2 }
}

/**
 * Depths for the 2.5D photo (docs/spec/motion.md, 5.2) from which pictures are cut-outs
 * (the picture library's flags, `isCutout`): a cut-out +0.4; a cut-out over a larger picture
 * that holds its centre (its own ground) +0.5, and that ground −0.6. For whoever writes
 * `depth` (auto-animate); the editor does not read the library.
 */
export function cutoutDepths(
  page: Pick<Page, 'elements'>,
  isCutout: (el: ImageElement) => boolean,
): Map<string, number> {
  const out = new Map<string, number>()
  const pictures = page.elements.filter((el): el is ImageElement => el.type === 'image')
  const cutouts = new Set(pictures.filter(isCutout))
  for (const el of cutouts) {
    const cx = el.x + el.width / 2
    const cy = el.y + el.height / 2
    const ground = pictures
      .filter(
        (g) =>
          !cutouts.has(g) &&
          g.width * g.height > el.width * el.height &&
          g.x <= cx &&
          g.x + g.width >= cx &&
          g.y <= cy &&
          g.y + g.height >= cy,
      )
      .sort((a, b) => a.width * a.height - b.width * b.height)[0]
    out.set(el.id, ground ? 0.5 : 0.4)
    if (ground) out.set(ground.id, -0.6)
  }
  return out
}

/** what a layered scene stands on: a cut-out, an inset picture or text over its backdrop */
type SceneKind = 'cutout' | 'inset' | 'text'

/**
 * A layered scene (docs/spec/motion.md, 7.14): a backdrop picture with a cut-out, an inset
 * picture or text lying over it (or a cut-out over a still page), and the depths that
 * part its layers under the `depth-parallax` camera: the backdrop −1 (−0.6 under a cut-out
 * standing on it), insets 0, text and the panels it sits on +0.3, cut-outs +1 (+0.5 over
 * their own ground). Top-level elements only: the camera moves no others. Null: no scene.
 */
export function sceneDepths(
  page: Pick<Page, 'elements'>,
  size: { width: number; height: number },
  isCutout: (el: ImageElement) => boolean,
): { kind: SceneKind; depths: Map<string, number> } | null {
  const pageArea = size.width * size.height
  const area = (el: CanvasElement) => Math.max(0, el.width) * Math.max(0, el.height)
  const els = page.elements.filter((el) => !el.hidden && !el.master)
  const cut = (el: CanvasElement): el is ImageElement =>
    el.type === 'image' && !el.deco && isCutout(el)
  const plain = (el: CanvasElement): el is ImageElement =>
    el.type === 'image' && el.deco !== 'texture' && !el.rotation && !cut(el)
  const edgeToEdge = (el: CanvasElement) =>
    (el.x <= 1 && el.x + el.width >= size.width - 1) ||
    (el.y <= 1 && el.y + el.height >= size.height - 1)
  let backAt = -1
  els.forEach((el, i) => {
    if (
      plain(el) &&
      (el.deco === 'ground' || edgeToEdge(el) || area(el) >= 0.4 * pageArea) &&
      (backAt < 0 || area(el) > area(els[backAt]!))
    )
      backAt = i
  })
  const back = els[backAt]
  /** lies at least half on the backdrop */
  const on = (el: CanvasElement) => {
    if (!back) return false
    const w = Math.min(el.x + el.width, back.x + back.width) - Math.max(el.x, back.x)
    const h = Math.min(el.y + el.height, back.y + back.height) - Math.max(el.y, back.y)
    return w > 0 && h > 0 && w * h >= 0.5 * area(el)
  }
  const has = (el: CanvasElement, type: string): boolean =>
    el.type === type || (el.type === 'group' && el.children.some((c) => has(c, type)))
  const front = back ? els.slice(backAt + 1) : []
  // a cut-out over most of the page is an overlay (doodles, a trail), not a subject
  const cutouts = els.filter(
    (el) => cut(el) && area(el) >= 0.02 * pageArea && area(el) < 0.6 * pageArea,
  )
  const insets = front.filter(
    (el) => plain(el) && area(el) >= 0.02 * pageArea && area(el) < area(back!) && on(el),
  )
  const texts = front.filter(
    (el) =>
      has(el, 'text') &&
      !has(el, 'image') &&
      !el.deco &&
      !(el.role && NO_DEPTH_ROLES.has(el.role)) &&
      on(el),
  )
  const depths = new Map<string, number>()
  if (cutouts.length) {
    for (const [id, d] of cutoutDepths({ elements: [...(back ? [back] : []), ...cutouts] }, cut))
      depths.set(id, d === 0.4 ? 1 : d)
    if (back && !depths.has(back.id)) depths.set(back.id, -1)
  } else if (back && (insets.length || texts.length)) depths.set(back.id, -1)
  else return null
  for (const el of insets) depths.set(el.id, 0)
  for (const el of texts) {
    depths.set(el.id, 0.3)
    // the panel it sits on moves with it: a shape behind it holding its centre (not a band
    // from edge to edge, whose edges would show)
    const cx = el.x + el.width / 2
    const cy = el.y + el.height / 2
    for (const s of front.slice(0, front.indexOf(el)))
      if (
        s.type === 'shape' &&
        (!s.deco || s.deco === 'card') &&
        area(s) < 0.4 * pageArea &&
        !edgeToEdge(s) &&
        s.x <= cx &&
        s.x + s.width >= cx &&
        s.y <= cy &&
        s.y + s.height >= cy
      )
        depths.set(s.id, 0.3)
  }
  return { kind: cutouts.length ? 'cutout' : insets.length ? 'inset' : 'text', depths }
}
