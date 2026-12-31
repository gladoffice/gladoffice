// SPDX-License-Identifier: Apache-2.0
// Text effects drawn from pictures of the text taken once (docs/spec/editors.md, Video and
// animated GIF export › Frames): a segmented effect (text rise, text pop: lines, words or
// graphemes moving each on its own clock) and tracking in (the letter spacing closing up).
// and a count up (the number of the moment). The text is captured a few times with some of
// its segments or graphemes hidden, so that each one's picture can be cut out cleanly; a
// frame then places each piece as the player would: a segment moved by its own frame
// inside its clip, a grapheme where the browser lays it out at that moment's letter
// spacing or number (measured, never captured). Pure DOM and canvas; layers.ts mounts the
// page and captures.
import type { MotionKeyframe } from '../../animation/frame'
import { frameAt } from '../../animation/frame'
import { easing } from '../../animation/easing'
import { artboardPieces } from '../../animation/pieces'
import { segmentText } from '../../animation/segment'
import { countFrame, zeroOf } from '../../animation/countup'
import type { Step } from '../../animation/timeline'
import type { Picture } from './draw'
import { motionMatrix, parseOrigin, type Mat } from './scene'

type Rect = { x: number; y: number; w: number; h: number }

/** what the layers' code lends: the page, its layer shown alone, and a capture of it */
interface GlyphHost {
  root: HTMLElement
  /** page px */
  width: number
  /** output px per page px */
  scale: number
  /** show the text's layer alone */
  show(): void
  capture(): Promise<Picture | null>
}

/** the text of one step at `local` ms into it, in page px (the layer at rest) */
export type GlyphLayout = (local: number) => Promise<Picture | null>

/** a piece of the text: its picture, the part of it to take and where that sits at rest */
interface Piece {
  picture: Picture
  /** page px, at rest */
  from: Rect
}

/**
 * Gecko puts moved text on the whole pixel below its place, Blink on the nearest one, and
 * Gecko draws scaled text crisper than a scaled picture of it (measured against the
 * player's frames, e2e/web/video-glyphs.spec.ts)
 */
const GECKO = typeof CSS !== 'undefined' && CSS.supports('-moz-appearance', 'none')

/** whether segments that scale or turn are drawn from pictures here (not in Gecko) */
export const scaledGlyphs = () => !GECKO

const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * Groups for `regions` such that no two regions in a group meet, each region's group by
 * index: captured with only its group shown, a region of the picture holds only its own ink.
 */
export function captureGroups(regions: Rect[]): number[] {
  const groups: Rect[][] = []
  return regions.map((r) => {
    let g = groups.findIndex((list) => !list.some((o) => intersects(o, r)))
    if (g < 0) g = groups.push([]) - 1
    groups[g]!.push(r)
    return g
  })
}

/** an element's rectangle in page px */
function pageRect(host: GlyphHost, r: DOMRect): Rect {
  const base = host.root.getBoundingClientRect()
  const k = base.width ? host.width / base.width : 1
  return {
    x: (r.left - base.left) * k,
    y: (r.top - base.top) * k,
    w: r.width * k,
    h: r.height * k,
  }
}

const grow = (r: Rect, top: number, right: number, bottom: number, left: number): Rect => ({
  x: r.x - left,
  y: r.y - top,
  w: r.w + left + right,
  h: r.h + top + bottom,
})

/**
 * the text captured with each group shown alone, and with none (what is not text; skipped
 * with `own` false); a node in group -1 is never shown
 */
async function captureBy(
  host: GlyphHost,
  nodes: HTMLElement[],
  group: number[],
  own = true,
): Promise<{ own: Picture | null; groups: (Picture | null)[] }> {
  host.show()
  const was = nodes.map((n) => n.style.visibility)
  const only = (g: number) =>
    nodes.forEach((n, i) => (n.style.visibility = group[i] === g ? 'visible' : 'hidden'))
  const groups: (Picture | null)[] = []
  try {
    only(-2)
    const bare = own ? await host.capture() : null
    for (let g = 0; g <= Math.max(-1, ...group); g++) {
      only(g)
      groups.push(await host.capture())
    }
    return { own: bare, groups }
  } finally {
    nodes.forEach((n, i) => (n.style.visibility = was[i]!))
  }
}

/** a picture of `own` and each piece moved by its matrix, or null when nothing shows */
async function paint(
  scale: number,
  own: Picture | null,
  /** `snap`: moved by a transform (laid out text is drawn where it is measured) */
  pieces: { piece: Piece; matrix: Mat; alpha: number; clip?: Rect; snap?: true }[],
): Promise<Picture | null> {
  // the bounds: what is not text, and each piece where it goes (inside its clip)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const add = (r: Rect) => {
    x0 = Math.min(x0, r.x)
    y0 = Math.min(y0, r.y)
    x1 = Math.max(x1, r.x + r.w)
    y1 = Math.max(y1, r.y + r.h)
  }
  if (own) add(own.rect)
  for (const p of pieces) {
    if (p.alpha <= 0) continue
    const { x, y, w, h } = p.piece.from
    const m = p.matrix
    const xs: number[] = []
    const ys: number[] = []
    for (const [u, v] of [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h],
    ] as const) {
      xs.push(m[0] * u + m[2] * v + m[4])
      ys.push(m[1] * u + m[3] * v + m[5])
    }
    let r: Rect = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      w: Math.max(...xs) - Math.min(...xs),
      h: Math.max(...ys) - Math.min(...ys),
    }
    if (p.clip) {
      const c = p.clip
      const left = Math.max(r.x, c.x)
      const top = Math.max(r.y, c.y)
      r = {
        x: left,
        y: top,
        w: Math.min(r.x + r.w, c.x + c.w) - left,
        h: Math.min(r.y + r.h, c.y + c.h) - top,
      }
      if (r.w <= 0 || r.h <= 0) continue
    }
    add(r)
  }
  if (!(x1 > x0 && y1 > y0)) return null
  x0 = Math.floor(x0 * scale) / scale
  y0 = Math.floor(y0 * scale) / scale
  const cw = Math.max(1, Math.ceil((x1 - x0) * scale))
  const ch = Math.max(1, Math.ceil((y1 - y0) * scale))
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(cw, ch)
      : Object.assign(document.createElement('canvas'), { width: cw, height: ch })
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!ctx) return null
  const toCanvas: Mat = [scale, 0, 0, scale, -x0 * scale, -y0 * scale]
  const draw = (picture: Picture, from: Rect) => {
    // the part of the picture under `from`, in the picture's own px
    const r = picture.rect
    const image = picture.image as ImageBitmap
    const k = image.width / Math.max(1e-9, r.w)
    const sx = Math.max(0, (from.x - r.x) * k)
    const sy = Math.max(0, (from.y - r.y) * k)
    const ex = Math.min(image.width, (from.x + from.w - r.x) * k)
    const ey = Math.min(image.height, (from.y + from.h - r.y) * k)
    if (ex <= sx || ey <= sy) return
    ctx.drawImage(
      image,
      sx,
      sy,
      ex - sx,
      ey - sy,
      r.x + sx / k,
      r.y + sy / k,
      (ex - sx) / k,
      (ey - sy) / k,
    )
  }
  if (own) {
    ctx.setTransform(...toCanvas)
    draw(own, own.rect)
  }
  for (const p of pieces) {
    if (p.alpha <= 0) continue
    ctx.save()
    ctx.globalAlpha = Math.min(1, p.alpha)
    if (p.clip) {
      ctx.setTransform(...toCanvas)
      ctx.beginPath()
      ctx.rect(p.clip.x, p.clip.y, p.clip.w, p.clip.h)
      ctx.clip()
    }
    const m = p.matrix
    // a piece only moved lands on whole pixels, as browsers place moved text
    const moved = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1
    const snap = (v: number) =>
      p.snap && moved ? (GECKO ? Math.floor(v + 1e-6) : Math.round(v)) : v
    ctx.setTransform(
      ...([
        scale * m[0],
        scale * m[1],
        scale * m[2],
        scale * m[3],
        snap(scale * (m[4] - x0)),
        snap(scale * (m[5] - y0)),
      ] as Mat),
    )
    draw(p.piece.picture, p.piece.from)
    ctx.restore()
  }
  // a bitmap: the worker takes it (a canvas with a context cannot be transferred)
  const image =
    'transferToImageBitmap' in canvas
      ? canvas.transferToImageBitmap()
      : await createImageBitmap(canvas)
  return { image, rect: { x: x0, y: y0, w: cw / scale, h: ch / scale } }
}

/** the pieces' keyframes, whatever the player puts on them: its animations' timing only */
const timingHost = { css: () => ({}), paused: () => true }

/**
 * A segmented step (`step.seg`) of the text `node`: its segments wrapped as the player wraps
 * them, each captured once and moved by its own frame (`segmentFrames`' timing, the
 * sampler's easing) inside its clip. Null when the player makes no segments of it.
 */
async function segmentLayout(
  host: GlyphHost,
  node: HTMLElement,
  step: Step,
): Promise<GlyphLayout | null> {
  const seg = step.seg!
  const pieces = artboardPieces(timingHost, null, segmentText)
  const anims = pieces.mount(node, { duration: step.duration, seg }, 0)
  try {
    const spans: HTMLElement[] = []
    const timing: { delay: number; duration: number }[] = []
    for (const a of anims) {
      const target = (a.effect as KeyframeEffect | null)?.target
      if (!(target instanceof HTMLElement) || target === node) continue
      const t = a.effect!.getTiming()
      spans.push(target)
      timing.push({ delay: Number(t.delay) || 0, duration: Number(t.duration) || 0 })
      a.cancel()
    }
    if (!spans.length) return null
    const clip = !!seg.c
    const boxes = spans.map((s) => pageRect(host, s.getBoundingClientRect()))
    const em = (n: HTMLElement) => parseFloat(getComputedStyle(n).fontSize) || 16
    // a clipped segment's clip is its outer box grown as pieces.ts grows it
    // (inset(-0.3em -0.5em 0 -0.5em)); an unclipped one's picture is taken with room around
    const regions = spans.map((s, i) => {
      const e = em(s)
      return clip
        ? grow(
            pageRect(host, s.parentElement!.getBoundingClientRect()),
            0.3 * e,
            0.5 * e,
            0,
            0.5 * e,
          )
        : grow(boxes[i]!, 0.5 * e, 0.5 * e, 0.5 * e, 0.5 * e)
    })
    const group = captureGroups(regions)
    const { own, groups } = await captureBy(host, spans, group)
    const cut = spans.map((_, i) => {
      const picture = groups[group[i]!]
      return picture ? { picture, from: regions[i]! } : null
    })
    const origins = spans.map((s, i) => {
      const b = boxes[i]!
      const [ox, oy] = parseOrigin(seg.o ?? '50% 50%', b.w, b.h)
      return { cx: b.x + ox, cy: b.y + oy }
    })
    const ease = easing(seg.e)
    const kf = seg.kf as MotionKeyframe[]
    return (local) =>
      paint(
        host.scale,
        own,
        cut.flatMap((piece, i) => {
          if (!piece) return []
          const { delay, duration } = timing[i]!
          const t = local - delay
          const f = frameAt(kf, duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 1, ease)
          const b = boxes[i]!
          const matrix = motionMatrix(f, {
            parent: [1, 0, 0, 1, 0, 0],
            cx: origins[i]!.cx,
            cy: origins[i]!.cy,
            w: b.w,
            h: b.h,
            box: [1, 0, 0, 1, b.x, b.y],
          })
          return [
            {
              piece,
              matrix,
              alpha: f.opacity ?? 1,
              snap: true as const,
              ...(clip ? { clip: regions[i]! } : {}),
            },
          ]
        }),
      )
  } finally {
    pieces.restore(node)
  }
}

/** the element's own text nodes, as the player's pieces find them (no list markers) */
function textNodes(node: HTMLElement): Text[] {
  const out: Text[] = []
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    let skip = false
    for (let p = n.parentElement; p && p !== node; p = p.parentElement)
      if (p.namespaceURI !== node.namespaceURI || p.hasAttribute('data-list-marker')) skip = true
    if (!skip && (n as Text).data) out.push(n as Text)
  }
  return out
}

/**
 * Tracking in (`step.sty`, letter spacing): each grapheme captured once (at a wide spacing,
 * in four groups by line and place, so none's picture holds a neighbour), then set where
 * the browser lays it out at the moment's spacing, as the player sets it (pieces.ts).
 */
async function trackLayout(
  host: GlyphHost,
  el: HTMLElement,
  step: Step,
): Promise<GlyphLayout | null> {
  const sty = step.sty!
  const node = el.firstElementChild as HTMLElement | null
  if (!node) return null
  const style = node.style.letterSpacing
  const own = getComputedStyle(node).letterSpacing
  const v = own === 'normal' || !own ? '0px' : own
  const add = sty.add || 0.3
  const spacing = (k: number) => `calc(${v} + ${k}em)`
  // each grapheme of the text, by its text node and offsets (whitespace draws nothing)
  const graphemes: { text: Text; a: number; b: number }[] = []
  for (const t of textNodes(node)) {
    let at = 0
    for (const s of segmentText(t.data, 'grapheme')) {
      if (s.w >= 0 && /\S/.test(s.s)) graphemes.push({ text: t, a: at, b: at + s.s.length })
      at += s.s.length
    }
  }
  if (!graphemes.length) return null
  const range = document.createRange()
  const rects = () =>
    graphemes.map((g) => {
      range.setStart(g.text, g.a)
      range.setEnd(g.text, g.b)
      return pageRect(host, range.getBoundingClientRect())
    })
  // wrapped for the captures only: the spans are taken out again before anything moves
  const spans: HTMLElement[] = []
  const undo: (() => void)[] = []
  try {
    node.style.letterSpacing = spacing(Math.max(0.5, add))
    for (const g of [...graphemes].reverse()) {
      const r = document.createRange()
      r.setStart(g.text, g.a)
      r.setEnd(g.text, g.b)
      const span = document.createElement('span')
      r.surroundContents(span)
      spans.unshift(span)
    }
    undo.push(() => {
      for (const s of spans) s.replaceWith(...s.childNodes)
      node.normalize()
    })
    // measured with the spans in place, as the pictures are taken: WebKit shapes each span
    // on its own, so wrapping a grapheme moves it (up to ~2 px), where Blink does not
    const wide = spans.map((span) => {
      range.selectNodeContents(span)
      return pageRect(host, range.getBoundingClientRect())
    })
    // lines by their tops; the groups alternate along a line and from line to line
    let line = -1
    let top = -Infinity
    let place = 0
    const group = wide.map((r) => {
      if (r.y > top + r.h / 2) {
        line++
        top = r.y
        place = 0
      }
      return (line % 2) * 2 + (place++ % 2)
    })
    const em = parseFloat(getComputedStyle(node).fontSize) || 16
    const regions = wide.map((r) => grow(r, 0.25 * em, 0.25 * em, 0.25 * em, 0.25 * em))
    const captured = await captureBy(host, spans, group)
    // the text nodes as they were, measured again at each moment
    undo.pop()!()
    graphemes.length = 0
    for (const t of textNodes(node)) {
      let at = 0
      for (const s of segmentText(t.data, 'grapheme')) {
        if (s.w >= 0 && /\S/.test(s.s)) graphemes.push({ text: t, a: at, b: at + s.s.length })
        at += s.s.length
      }
    }
    if (graphemes.length !== wide.length) return null
    const cut = wide.map((_, i) => {
      const picture = captured.groups[group[i]!]
      return picture ? { picture, from: regions[i]! } : null
    })
    const ease = easing(sty.e)
    const D = Math.max(1, step.duration)
    return (local) => {
      const q = 1 - ease(Math.min(1, Math.max(0, local / D)))
      node.style.letterSpacing = spacing(add * q)
      const now = rects()
      node.style.letterSpacing = style
      return paint(
        host.scale,
        captured.own,
        cut.flatMap((piece, i) =>
          piece
            ? [
                {
                  piece,
                  matrix: [1, 0, 0, 1, now[i]!.x - wide[i]!.x, now[i]!.y - wide[i]!.y] as Mat,
                  alpha: 1,
                },
              ]
            : [],
        ),
      )
    }
  } finally {
    for (const u of undo) u()
    node.style.letterSpacing = style
  }
}

/** a text node's graphemes that draw something (whitespace draws nothing), by offsets */
function inkOf(data: string): { s: string; a: number; b: number }[] {
  const out: { s: string; a: number; b: number }[] = []
  let at = 0
  for (const g of segmentText(data, 'grapheme')) {
    if (g.w >= 0 && /\S/.test(g.s)) out.push({ s: g.s, a: at, b: at + g.s.length })
    at += g.s.length
  }
  return out
}

/**
 * A count up (`step.count`, docs/spec/motion/effects.md 2.1): each grapheme of its text
 * captured once, then each digit of its script it lacks captured once from the text with
 * its number written in that digit; a frame sets each grapheme of that moment's number
 * where the browser lays the text out (measured, never captured).
 */
async function countLayout(
  host: GlyphHost,
  el: HTMLElement,
  step: Step,
): Promise<GlyphLayout | null> {
  const count = step.count!
  const text = textNodes(el).find((t) => t.data.includes(count.number))
  if (!text) return null
  const original = text.data
  const at = original.indexOf(count.number)
  const written = (n: string) =>
    original.slice(0, at) + n + original.slice(at + count.number.length)
  // the text as written, then its number in each digit some frame shows and it lacks
  const has = new Set(inkOf(original).map((g) => g.s))
  const needed = new Set(count.frames.flatMap((f) => inkOf(f).map((g) => g.s)))
  const specimens = [original]
  for (const g of needed) {
    if (has.has(g)) continue
    // a digit of a number: the number written in it; anything else: a text of the list with it
    const digits = zeroOf(g) < 0 ? count.number : count.number.replace(/\p{Nd}/gu, g)
    specimens.push(written(digits.includes(g) ? digits : count.frames.find((f) => f.includes(g))!))
  }
  const range = document.createRange()
  const rectOf = (node: Node, a: number, b: number) => {
    range.setStart(node, a)
    range.setEnd(node, b)
    return pageRect(host, range.getBoundingClientRect())
  }
  const em = parseFloat(getComputedStyle(text.parentElement ?? el).fontSize) || 16
  /** each grapheme's picture, where it sits in it, and its place there at rest */
  const glyphs = new Map<string, { piece: Piece; rect: Rect }>()
  let own: Picture | null = null
  try {
    for (const [k, specimen] of specimens.entries()) {
      // each grapheme wrapped for the capture, the text node put back after it
      const ink = inkOf(specimen)
      const parts: Node[] = []
      const spans: HTMLElement[] = []
      let from = 0
      for (const g of ink) {
        if (g.a > from) parts.push(document.createTextNode(specimen.slice(from, g.a)))
        const span = document.createElement('span')
        span.textContent = g.s
        parts.push(span)
        spans.push(span)
        from = g.b
      }
      if (from < specimen.length) parts.push(document.createTextNode(specimen.slice(from)))
      text.replaceWith(...parts)
      try {
        // a grapheme not captured yet, its first place; the others never shown
        const take = ink.map((g, i) => !glyphs.has(g.s) && ink.findIndex((o) => o.s === g.s) === i)
        // measured with the wrappers in place, as the pictures are taken (trackLayout)
        const rects = spans.map((span) => {
          range.selectNodeContents(span)
          return pageRect(host, range.getBoundingClientRect())
        })
        const regions = rects.map((r) => grow(r, 0.25 * em, 0.25 * em, 0.25 * em, 0.25 * em))
        const chosen = take.flatMap((t, i) => (t ? [i] : []))
        const groupOf = captureGroups(chosen.map((i) => regions[i]!))
        const group = take.map(() => -1)
        chosen.forEach((i, j) => (group[i] = groupOf[j]!))
        const captured = await captureBy(host, spans, group, k === 0)
        if (k === 0) own = captured.own
        for (const i of chosen) {
          const picture = captured.groups[group[i]!]
          if (picture)
            glyphs.set(ink[i]!.s, { piece: { picture, from: regions[i]! }, rect: rects[i]! })
        }
      } finally {
        parts[0]!.parentNode!.insertBefore(text, parts[0]!)
        for (const n of parts) n.parentNode?.removeChild(n)
        text.data = original
      }
    }
  } finally {
    text.data = original
  }
  return (local) => {
    // the text of the moment, laid out by the browser and measured, then as written again
    text.data = written(countFrame(count, local, step.duration))
    const now = inkOf(text.data).map((g) => ({ s: g.s, r: rectOf(text, g.a, g.b) }))
    text.data = original
    return paint(
      host.scale,
      own,
      now.flatMap(({ s, r }) => {
        const g = glyphs.get(s)
        if (!g) return []
        return [
          { piece: g.piece, matrix: [1, 0, 0, 1, r.x - g.rect.x, r.y - g.rect.y] as Mat, alpha: 1 },
        ]
      }),
    )
  }
}

/**
 * The layout of a text step (split.ts `glyphStep`) of element `el`, or null when it cannot
 * be cut into pieces (the layer is then captured as the player shows it).
 */
export async function glyphLayout(
  host: GlyphHost,
  el: HTMLElement,
  step: Step,
): Promise<GlyphLayout | null> {
  try {
    if (step.count) return await countLayout(host, el, step)
    return step.seg ? await segmentLayout(host, el, step) : await trackLayout(host, el, step)
  } catch {
    return null
  }
}
