// SPDX-License-Identifier: Apache-2.0
// The motion checker's framing at key moments (docs/spec/motion/checker.md, Framing at key
// moments): once a shot has landed, its subject is large enough, its text is readable at
// 1080p and inside the safe margin, and its labels neither cover what they label nor each
// other. Warnings only.
import { hostedWidth } from '@gladoffice/fonts/hosted'
import type { Captions, TextElement } from '../types'
import { CJK } from '../animation/choreo/timing'
import { onScreen, type Film, type FilmLeaf, type FilmScene } from './motion-film'
import { MOTION_LIMITS as L, type MotionFinding } from './motion-limits'

/** x0, y0, x1, y1 on screen */
type Box = [number, number, number, number]

const ONE_CJK = new RegExp(CJK.source)
const LABELS = new Set(['label', 'stat-label'])

/** the key moments of a shot, ms on its clock: `key <ms>` lines in its notes, else its hold */
export function keyMoments(scene: FilmScene, arrival: number): number[] {
  const marked = [...(scene.page.notes ?? '').matchAll(/\bkey\s+(\d+)\b/gi)]
    .map((m) => Number(m[1]))
    .filter((t) => t <= scene.length)
  return marked.length ? marked : [(Math.min(arrival, scene.length) + scene.length) / 2]
}

/** the index of the frame nearest `t` */
function frameAt(scene: FilmScene, t: number): number {
  let best = 0
  scene.frames.forEach((f, k) => {
    if (Math.abs(f.t - t) < Math.abs(scene.frames[best]!.t - t)) best = k
  })
  return best
}

/** a point of a leaf's own box (px of its box at rest) on screen */
function toScreen(c: ArrayLike<number>, j: number, el: FilmLeaf['el'], u: number, v: number) {
  const o = j * 8
  const fu = u / el.width
  const fv = v / el.height
  return [
    c[o]! + fu * (c[o + 2]! - c[o]!) + fv * (c[o + 6]! - c[o]!),
    c[o + 1]! + fu * (c[o + 3]! - c[o + 1]!) + fv * (c[o + 7]! - c[o + 1]!),
  ] as const
}

/** the screen box of a part (u0, v0, u1, v1) of a leaf's own box */
function partBox(c: ArrayLike<number>, j: number, el: FilmLeaf['el'], p: Box): Box {
  const pts = [
    toScreen(c, j, el, p[0], p[1]),
    toScreen(c, j, el, p[2], p[1]),
    toScreen(c, j, el, p[2], p[3]),
    toScreen(c, j, el, p[0], p[3]),
  ]
  const xs = pts.map((q) => q[0])
  const ys = pts.map((q) => q[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/**
 * Where a text's ink lies in its own box (px at rest), estimated without a font: 0.5 em a
 * character at the font's width (CJK 1 em) plus letter spacing, lines wrapped at the box's width, placed by its
 * alignment and vertical alignment inside its insets.
 */
export function inkOf(el: TextElement): Box {
  const size = el.fontSize * (el.fontScale ?? 1)
  const pad = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const inner = Math.max(1, el.width - pad.l - pad.r)
  const half = hostedWidth(el.fontFamily, el.fontStretch) / 200
  const widths: number[] = []
  for (const line of (el.text ?? '').split('\n')) {
    let w = 0
    for (const ch of line)
      w += (ONE_CJK.test(ch) ? 1 : half) * size + (el.letterSpacing ?? 0) * size
    if (el.wrap === false || w <= inner) widths.push(w)
    else {
      const n = Math.ceil(w / inner)
      for (let k = 1; k < n; k++) widths.push(inner)
      widths.push(w - (n - 1) * inner)
    }
  }
  const wide = el.wrap === false ? Math.max(0, ...widths) : Math.min(inner, Math.max(0, ...widths))
  const tall = widths.length * size * (el.lineHeight || 1.2)
  const u0 =
    pad.l + (el.align === 'center' ? (inner - wide) / 2 : el.align === 'right' ? inner - wide : 0)
  const room = el.height - pad.t - pad.b
  const v0 =
    pad.t +
    (el.verticalAlign === 'middle'
      ? (room - tall) / 2
      : el.verticalAlign === 'bottom'
        ? room - tall
        : 0)
  return [u0, v0, u0 + wide, v0 + tall]
}

const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1])
const meet = (a: Box, b: Box): Box => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
]
/** box `a` lies inside box `b`, give or take 2 px */
const inside = (a: Box, b: Box) =>
  a[0] >= b[0] - 2 && a[1] >= b[1] - 2 && a[2] <= b[2] + 2 && a[3] <= b[3] + 2
const gap = (a: Box, b: Box) =>
  Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]))

/** a text's smallest size at 1080p for its role */
const minimumSize = (role: string | undefined) =>
  role === 'title' ? L.textTitle : role === 'caption' ? L.textCaption : L.textLabel

/** Framing findings of a film at its shots' key moments. */
export function framingChecks(
  film: Film,
  arrivalOf: (scene: FilmScene) => number,
  captions?: Captions,
): MotionFinding[] {
  const out: MotionFinding[] = []
  const W = film.width
  const H = film.height
  const frame: Box = [0, 0, W, H]
  const to1080 = 1080 / Math.min(W, H)
  const safe: Box = [
    L.safeMargin * W,
    L.safeMargin * H,
    (1 - L.safeMargin) * W,
    (1 - L.safeMargin) * H,
  ]
  const where = (scene: FilmScene, t: number) => ({
    scene: scene.index,
    at: Math.round(t),
    time: Math.round(scene.start + t),
  })

  film.scenes.forEach((scene, i) => {
    const endCard = i === film.scenes.length - 1 && film.scenes.length > 1
    const smallest = new Map<string, { px: number; t: number }>()
    const flagged = new Set<string>()
    let subjectDone = endCard
    for (const t of keyMoments(scene, arrivalOf(scene))) {
      const k = frameAt(scene, t)
      const f = scene.frames[k]!
      const c = f.corners
      // what its clips leave visible (its groups' and its own), cut to the frame
      const clipOf = (j: number): Box => [
        f.clip[j * 4]!,
        f.clip[j * 4 + 1]!,
        f.clip[j * 4 + 2]!,
        f.clip[j * 4 + 3]!,
      ]
      const seen = (j: number, b: Box): Box => meet(meet(b, clipOf(j)), frame)
      const shown = scene.leaves
        .map((leaf, j) => ({ leaf, j }))
        .filter(
          ({ leaf, j }) =>
            f.alpha[j]! >= L.keyVisible &&
            onScreen(c, j * 8, W, H) &&
            area(seen(j, partBox(c, j, leaf.el, [0, 0, leaf.el.width, leaf.el.height]))) > 0,
        )
      // the things on screen that can be a subject or a labelled element
      const things = shown.flatMap(({ leaf, j }) => {
        if (
          leaf.text ||
          leaf.el.deco === 'ground' ||
          leaf.el.deco === 'texture' ||
          scene.cameras.has(leaf.id)
        )
          return []
        const b = seen(j, partBox(c, j, leaf.el, [0, 0, leaf.el.width, leaf.el.height]))
        return area(b) >= L.worldCover * W * H || !area(b) ? [] : [{ leaf, box: b }]
      })

      // the subject: the largest unit that is not text, ground, texture, camera or world
      if (!subjectDone && things.length) {
        const units = new Map<string, Box>()
        for (const { leaf, box } of things) {
          const u = units.get(leaf.unit)
          units.set(
            leaf.unit,
            u
              ? [
                  Math.min(u[0], box[0]),
                  Math.min(u[1], box[1]),
                  Math.max(u[2], box[2]),
                  Math.max(u[3], box[3]),
                ]
              : box,
          )
        }
        const [id, b] = [...units].reduce((a, e) => (area(e[1]) > area(a[1]) ? e : a))
        const share = Math.max((b[3] - b[1]) / H, (b[2] - b[0]) / W)
        if (share < L.subjectMin) {
          subjectDone = true
          out.push({
            check: 'subject-size',
            level: 'warn',
            ...where(scene, f.t),
            ids: [id],
            message: `the subject ${id} fills ${Math.round(share * 100)} % of the frame at ${(f.t / 1000).toFixed(2)} s in scene ${scene.index} (at least a third)`,
            fix: 'push in or scale the subject up until it is a third of the frame at its key moment; a small subject in a wide shot names the moment with `key <ms>` in the scene notes',
          })
        }
      }

      const inks = shown
        .filter(({ leaf }) => leaf.text)
        .map(({ leaf, j }) => {
          const el = leaf.el as TextElement
          const scale =
            Math.hypot(c[j * 8 + 2]! - c[j * 8]!, c[j * 8 + 3]! - c[j * 8 + 1]!) / el.width
          return {
            leaf,
            el,
            ink: meet(partBox(c, j, el, inkOf(el)), clipOf(j)),
            px: el.fontSize * (el.fontScale ?? 1) * scale * to1080,
          }
        })
        // shrunk to nothing, or its ink clipped away, it is not shown
        .filter(({ px, ink }) => px >= 1 && area(ink) > 0)
      for (const { leaf, px } of inks) {
        const was = smallest.get(leaf.id)
        if (!was || px < was.px) smallest.set(leaf.id, { px, t: f.t })
      }
      for (const { leaf, ink } of inks) {
        const key = `margin ${leaf.id}`
        if (flagged.has(key)) continue
        if (
          ink[0] >= safe[0] - 0.5 &&
          ink[1] >= safe[1] - 0.5 &&
          ink[2] <= safe[2] + 0.5 &&
          ink[3] <= safe[3] + 0.5
        )
          continue
        flagged.add(key)
        out.push({
          check: 'safe-margin',
          level: 'warn',
          ...where(scene, f.t),
          ids: [leaf.id],
          message: `text ${leaf.id} reaches into the outer 5 % of the frame in scene ${scene.index}`,
          fix: 'keep text inside the safe area (5 % in from every edge); let pictures and shapes bleed instead',
        })
      }
      const labels = inks.filter(({ el }) => LABELS.has(el.role ?? ''))
      for (const l of labels) {
        const key = `cover ${l.leaf.id}`
        // a shape holding the whole label is its plate (a tag, a pill, a bar), not what it labels
        const under = things.filter(({ box }) => !inside(l.ink, box))
        if (flagged.has(key) || !under.length) continue
        const near = under.reduce((a, b) => {
          const d = gap(l.ink, b.box) - gap(l.ink, a.box)
          return d < 0 || (d === 0 && area(b.box) < area(a.box)) ? b : a
        })
        const covered = area(meet(l.ink, near.box)) / area(near.box)
        if (covered <= L.labelCover) continue
        flagged.add(key)
        out.push({
          check: 'label-cover',
          level: 'warn',
          ...where(scene, f.t),
          ids: [l.leaf.id, near.leaf.id],
          message: `label ${l.leaf.id} covers ${Math.round(covered * 100)} % of ${near.leaf.id}, the element it labels`,
          fix: 'set the label beside the element, with a short leader line if it needs one',
        })
      }
      for (let a = 0; a < labels.length; a++)
        for (let b = a + 1; b < labels.length; b++) {
          const p = labels[a]!
          const q = labels[b]!
          const key = `overlap ${p.leaf.id} ${q.leaf.id}`
          if (flagged.has(key) || !area(meet(p.ink, q.ink))) continue
          flagged.add(key)
          out.push({
            check: 'label-overlap',
            level: 'warn',
            ...where(scene, f.t),
            ids: [p.leaf.id, q.leaf.id],
            message: `labels ${p.leaf.id} and ${q.leaf.id} overlap in scene ${scene.index}`,
            fix: 'move one label, or show them one after the other',
          })
        }
    }
    for (const [id, { px, t }] of smallest) {
      const leaf = scene.leaves.find((l) => l.id === id)!
      const role = (leaf.el as TextElement).role
      const need = minimumSize(role)
      if (px >= need - 0.05) continue
      out.push({
        check: 'text-size',
        level: 'warn',
        ...where(scene, t),
        ids: [id],
        message: `text ${id}${role ? ` (${role})` : ''} is ${px.toFixed(1)} px at 1080p (at least ${need} px)`,
        fix: `set it at ${Math.ceil(need / to1080)} px or more in this ${W} x ${H} frame, or cut words so it fits larger`,
      })
    }
  })

  const style = captions?.cues.length ? (captions.style?.size ?? 0.05) : undefined
  if (style !== undefined && style * 1080 < L.textCaption)
    out.push({
      check: 'text-size',
      level: 'warn',
      message: `captions are ${(style * 1080).toFixed(1)} px at 1080p (at least ${L.textCaption} px)`,
      fix: `set the caption size to ${Math.ceil((L.textCaption / 1080) * 1000) / 1000} of the short side or more`,
    })
  return out
}
