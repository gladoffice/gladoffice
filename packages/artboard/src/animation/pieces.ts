// SPDX-License-Identifier: Apache-2.0
// The runtime pieces of the effects one element node cannot play alone (docs/spec/motion.md,
// 9.9): text segments and character strips, an element's parts, generated overlays,
// material mask sprites and computed-style moves. The player mounts them for a step and
// puts the element back as it was when the step ends.
import type { MotionKeyframe } from './frame'
import { artboardLens, type LensPlan, type LensRuntime } from './lens'
import { materialMask } from './material'
import { anyMask } from './material-sig'
import { segmentText } from './segment'
import { artboardShader, type ShaderPlan, type ShaderRuntime } from './shader'
import type { LivingPlan, LivingRuntime } from '@gladoffice/living-photo'
import { liveLivingRuntime } from './living-runtime'

/** one segment's own keyframes over the whole effect, and a character strip over it */
export interface SegmentCell {
  /** keyframes of the segment (o: share of the effect) and their easing */
  k?: MotionKeyframe[]
  e?: string
  /** the strip's characters, one a line, and its keyframes (`yp` moves it) */
  x?: string
  xk?: MotionKeyframe[]
  xe?: string
}

export interface SegmentPlan {
  /** 'line', 'word', 'grapheme' (the element's text) or 'parts' (its parts) */
  by: string
  /** how many segments the compiled text has (the sampler's count; play time counts again) */
  n?: number
  /** keyframes of each segment and their easing */
  kf?: MotionKeyframe[]
  e?: string
  /** ms between segments; a segment's run in ms, else at least `m` of the effect */
  st?: number
  d?: number
  m?: number
  /** each segment rises inside a clip of its own line box (text-rise) */
  c?: true
  /** the segments stay inline and hold: only their look changes, and the text is laid out again */
  i?: true
  /** transform origin of each segment */
  o?: string
  /** explicit keyframes per segment (strips) instead of `kf` */
  per?: SegmentCell[]
  /** a caret follows the typed segments (typewriter) */
  caret?: true
  /**
   * a glowing dot rides just after the last segment shown (text stream, 9.37): its colour,
   * size in px, the share of the effect each segment shows from, and the shares it fades
   * out between
   */
  dot?: { c: string; s: number; t: number[]; end: number; out: number }
  /** parts laid in courses: bands by their bottom edges, lowest first (build-up, 9.12) */
  co?: true
  /**
   * texts shown in turn before the element's own (word swap, 9.35), each laid out as the
   * element's text in its place: its keyframes per segment (by `by`; the last for the rest)
   */
  sw?: { x: string; k: MotionKeyframe[][] }[]
}

/** a generated mask: the material pattern, its size, frames and the progress of each */
export interface MaskPlan {
  p: string
  s: number
  w: number
  h: number
  n: number
  ps: number[]
  q: Record<string, string | number | boolean>
  /** the side a wipe comes from when the mask cannot play */
  from: string
}

/**
 * A generated child: its CSS and CSS keyframes (`out`: placed beside the element, in its
 * parent, so the element's own fade leaves it be)
 */
export interface OverlayPlan {
  st: string
  kf: Record<string, string | number | undefined>[]
  out?: true
}

/**
 * a computed style animated to its own value: letter spacing from wider, backdrop filter
 * from none, a text's axes from `from` (batch 4, `axes`: `k` lists [offset, how far from
 * `from` to its own] keyframes)
 */
export interface StylePlan {
  p: 'letterSpacing' | 'backdropFilter' | 'axes'
  add?: number
  e?: string
  from?: { w?: number; s?: number; v?: Record<string, number> }
  k?: [number, number][]
}

/** the step fields the pieces read */
export interface PieceStep {
  duration: number
  seg?: SegmentPlan
  mask?: MaskPlan
  ov?: OverlayPlan[]
  sty?: StylePlan
  // batch 4 (docs/spec/motion.md, 9.14)
  gl?: ShaderPlan
  lens?: LensPlan
  /** Living Photo (docs/spec/living-photo.md, 3) */
  lp?: LivingPlan
  kind?: string
  reps?: number
}

export type Pieces = {
  /** cuts a text as a step does: the spans of each segment, in order */
  wrap(
    el: HTMLElement,
    by: string,
    clip: boolean,
    undos: (() => void)[],
    inline?: boolean,
  ): HTMLElement[][]
  /** what a step needs beyond the element's own animation, `local` ms into the step */
  mount(el: HTMLElement, s: PieceStep, local: number): Animation[]
  /** put an element back as it was */
  restore(el: HTMLElement): void
  restoreAll(): void
}

/** what the player lends the pieces: its keyframe CSS and whether it is paused */
export interface PiecesHost {
  css(f: MotionKeyframe, ease: string): Keyframe
  paused(): boolean
}

/**
 * The pieces for one player.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body (the mask engine, the segmenter and
 * batch 4's shader and lens runtimes and the Living Photo runtime come in as arguments).
 */
export function artboardPieces(
  host: PiecesHost,
  mask: typeof materialMask | null,
  segment: typeof segmentText,
  gl?: ShaderRuntime | null,
  lens?: LensRuntime | null,
  lp?: LivingRuntime | null,
): Pieces {
  const undo = new Map<HTMLElement, (() => void)[]>()
  const sprites = new Map<string, string | null>()
  const DRAWN = /^(path|g|circle|ellipse|rect|line|polyline|polygon|text|image|use)$/

  /** a mask sprite: one frame of the pattern per step, side by side */
  function sprite(m: MaskPlan): string | null {
    const key = [m.p, m.s, m.w, m.h, m.ps.join(), JSON.stringify(m.q)].join('|')
    if (sprites.has(key)) return sprites.get(key) as string | null
    let url: string | null = null
    try {
      const ok =
        mask &&
        typeof CSS !== 'undefined' &&
        CSS.supports &&
        CSS.supports('mask-image', 'linear-gradient(#000,#000)')
      const canvas = ok ? document.createElement('canvas') : null
      const g = canvas && canvas.getContext('2d')
      if (canvas && g && mask) {
        canvas.width = m.w * m.n
        canvas.height = m.h
        const map = mask(m.p, m.s, m.w, m.h, m.q)
        const img = g.createImageData(canvas.width, m.h)
        for (let k = 0; k < m.n; k++)
          for (let y = 0; y < m.h; y++)
            for (let x = 0; x < m.w; x++) {
              const a = ((m.ps[k] as number) * 1.08 - (map[y * m.w + x] as number)) / 0.08
              img.data[(y * canvas.width + k * m.w + x) * 4 + 3] =
                a <= 0 ? 0 : a >= 1 ? 255 : a * 255
            }
        g.putImageData(img, 0, 0)
        url = canvas.toDataURL()
      }
    } catch {
      url = null
    }
    sprites.set(key, url)
    return url
  }

  /** the element's own text nodes (not list markers, strips or SVG text) */
  function textNodes(el: HTMLElement): Text[] {
    const out: Text[] = []
    const walker = document.createTreeWalker(el, 4)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      let skip = false
      for (let p = n.parentElement; p && p !== el; p = p.parentElement)
        if (p.namespaceURI !== el.namespaceURI || p.hasAttribute('data-list-marker')) skip = true
      if (!skip && (n as Text).data) out.push(n as Text)
    }
    return out
  }

  /**
   * The browser orders a line's boxes as signs without a direction, so in text with a word
   * that reads right to left each word stands between two marks of its own direction, a
   * number between those of the word before it. `dir`: how the word's box reads, for its
   * punctuation; `of`: the first word of a number in pieces (10:30), which stay together.
   */
  function wordTurns(segs: { s: string; w: number }[], texts: Text[]) {
    const words: { s: string; mark: string; dir: string; of: number; num?: boolean }[] = []
    // the letters: Arabic-Indic digits stand as numbers do
    const RTL = /(?=\p{L})[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u
    let gap = '\n'
    for (const { s, w } of segs) {
      if (w < 0) gap += s
      else if (words[w]) words[w]!.s += s
      else words.push({ s: gap + s, mark: '', dir: '', of: w })
      if (w >= 0) gap = ''
    }
    const base = (t: Text) => getComputedStyle(t.parentElement as HTMLElement).direction
    if (!words.some((w) => RTL.test(w.s)) && !texts.some((t) => base(t) === 'rtl')) return []
    words.forEach((w, i) => {
      const before = /\n/.test(w.s) ? undefined : words[i - 1]
      w.mark = RTL.test(w.s) ? '\u200f' : /\p{L}/u.test(w.s) ? '\u200e' : ''
      if (before && w.mark && before.mark === w.mark && !before.num)
        before.dir = w.mark === '\u200f' ? 'rtl' : 'ltr'
      if (w.mark || !/\p{N}/u.test(w.s)) return
      w.mark = (before && before.mark) || ''
      w.num = true
      if (before && before.num && !/^\s/.test(w.s)) w.of = before.of
    })
    return words
  }

  /**
   * wrap the text in segment spans; the spans of each animated segment, in order: one a style
   * the segment has. `inline`: they stay in their line, each with the space after it (an
   * underline runs on)
   */
  function wrap(
    el: HTMLElement,
    by: string,
    clip: boolean,
    undos: (() => void)[],
    inline?: boolean,
  ) {
    /**
     * where the style changes inside a joined Arabic word its two boxes keep their letters'
     * forms (alef, dal, reh, waw and their like do not join the next letter)
     */
    const joiner = (at: number) =>
      /[\u0626\u0628\u062a-\u062e\u0633-\u0647\u0649\u064a\u0678-\u0687\u069a-\u06bf\u06c1\u06cc][\u064b-\u0655]*\0[\u0620-\u06d3]/.test(
        joined.slice(0, at) + '\0' + joined.slice(at),
      )
        ? '\u200d'
        : ''
    const texts = textNodes(el)
    // paragraphs drawn as blocks have no line break between them: one parts their words
    const block = (t: Text) => t.parentElement && t.parentElement.closest('[data-para-index]')
    const starts: number[] = []
    let joined = ''
    texts.forEach((t, k) => {
      if (k && block(t) !== block(texts[k - 1]!)) joined += '\n'
      starts.push(joined.length)
      joined += t.data
    })
    const segs = segment(joined, by)
    const units: HTMLElement[][] = []
    const turns = wordTurns(segs, texts)
    let at = 0
    const ranges = segs.map((s) => {
      // a space that begins a run goes with the letter before it
      if (s.w >= 0) units.push([])
      return { a: at, b: (at += s.s.length), w: s.w, unit: units[units.length - 1] }
    })
    texts.forEach((t, k) => {
      // the space between the page's own boxes is no text
      if (inline && t.parentNode === el && !/\S/.test(t.data)) return
      const base = starts[k]!
      const end = base + t.data.length
      const made: ChildNode[] = []
      let word: HTMLElement | null = null
      let wordOf = -2
      for (const r of ranges) {
        if (r.b <= base || r.a >= end) continue
        const piece = t.data.slice(Math.max(r.a, base) - base, Math.min(r.b, end) - base)
        if (r.w < 0 && (!inline || made.length)) {
          if (inline) made[made.length - 1]!.textContent += piece
          else made.push(document.createTextNode(piece))
          word = null
          continue
        }
        const span = document.createElement('span')
        span.textContent = (r.a < base ? joiner(base) : '') + piece + (r.b > end ? joiner(end) : '')
        r.unit?.push(span)
        if (inline) {
          made.push(span)
          continue
        }
        span.style.display = 'inline-block'
        let outer = span
        if (clip) {
          outer = document.createElement('span')
          outer.style.display = 'inline-block'
          outer.style.clipPath = 'inset(-0.3em -0.5em 0 -0.5em)'
          outer.appendChild(span)
        }
        const turn = turns[r.w]
        const own = turn && (turn.mark || turn.num)
        if (by === 'grapheme' || own) {
          const of = turn ? turn.of : r.w
          if (!word || wordOf !== of) {
            // a line breaks between words, never inside one or between one and its marks
            word = document.createElement('span')
            word.style.whiteSpace = 'nowrap'
            made.push(word)
            wordOf = of
            if (own) {
              const box = document.createElement('span')
              if (turn.num) box.style.cssText = 'unicode-bidi:isolate;direction:ltr'
              word.append(turn.mark, box, turn.mark)
              word = box
            }
          }
          if (own && by !== 'grapheme') {
            outer.style.whiteSpace = 'pre-wrap'
            outer.style.direction = turn.dir
          }
          word.appendChild(outer)
        } else made.push(outer)
      }
      swap(t, made, undos)
    })
    return units
  }

  /** puts `made` in a text's place, until it is undone */
  function swap(t: Text, made: ChildNode[], undos: (() => void)[]) {
    t.replaceWith(...made)
    undos.push(() => {
      made[0]!.before(t)
      for (const n of made) n.remove()
    })
  }

  /** the element's parts: a group's children, else an inline SVG's drawn children */
  function parts(el: HTMLElement): Element[] {
    const kids = [...el.querySelectorAll('[data-el-id]')].filter(
      (n) => n.parentElement?.closest('[data-el-id]') === el,
    )
    if (kids.length) return kids
    let root: Element | null = el.querySelector('svg')
    const drawn = (r: Element) => [...r.children].filter((c) => DRAWN.test(c.localName))
    while (root && drawn(root).length === 1 && drawn(root)[0]!.localName === 'g')
      root = drawn(root)[0]!
    return root ? drawn(root) : []
  }

  function restore(el: HTMLElement) {
    const list = undo.get(el)
    if (!list) return
    undo.delete(el)
    for (let i = list.length - 1; i >= 0; i--) list[i]!()
  }

  function mount(el: HTMLElement, s: PieceStep, local: number): Animation[] {
    // letters that only change their look go inside what is there
    const nested = s.seg && s.seg.i
    if (!nested) restore(el)
    const out: Animation[] = []
    const undos = undo.get(el) || []
    undo.set(el, undos)
    const D = Math.max(1, s.duration)
    const play = (
      node: Element,
      frames: Keyframe[],
      duration: number,
      delay: number,
      iterations?: number,
    ) => {
      if (typeof (node as HTMLElement).animate !== 'function') return
      const o: KeyframeAnimationOptions = {
        duration: Math.max(1, duration),
        delay: delay - local,
        fill: 'both',
        iterations: iterations || 1,
      }
      let a: Animation
      try {
        a = (node as HTMLElement).animate(frames, o)
      } catch {
        // a browser without CSS linear() easing (a spring's or stepped time): linear
        a = (node as HTMLElement).animate(
          frames.map((f) => ({ ...f, easing: 'linear' })),
          o,
        )
      }
      if (host.paused()) a.pause()
      out.push(a)
    }
    const frames = (list: MotionKeyframe[], e?: string) =>
      list.map((f) => host.css(f, e || 'linear'))
    const style = (node: HTMLElement | SVGElement, prop: string, value: string) => {
      const was = node.style.getPropertyValue(prop)
      node.style.setProperty(prop, value)
      undos.push(() => {
        if (was) node.style.setProperty(prop, was)
        else node.style.removeProperty(prop)
      })
    }

    if (s.mask) {
      const url = sprite(s.mask)
      if (url) {
        style(el, 'mask-image', 'url("' + url + '")')
        style(el, 'mask-size', s.mask.n * 100 + '% 100%')
        style(el, 'mask-repeat', 'no-repeat')
        style(el, 'mask-position', '0% 0%')
      } else {
        // no mask here: a wipe from the same side, with the same timing
        const hide: Record<string, string> = {
          left: '0 100% 0 0',
          right: '0 0 0 100%',
          top: '0 0 100% 0',
          bottom: '100% 0 0 0',
        }
        play(
          el,
          [
            { clipPath: 'inset(' + (hide[s.mask.from] || hide.left) + ')' },
            { clipPath: 'inset(0 0 0 0)' },
          ],
          D,
          0,
        )
      }
    }

    if (s.sty) {
      const p = s.sty.p
      const read = (n: Element | null) =>
        n ? (getComputedStyle(n) as unknown as Record<string, string>)[p] || '' : ''
      let node = (p === 'backdropFilter' ? el : el.firstElementChild) as HTMLElement | null
      // a backdrop filter: the element's own, else its first part that has one
      if (p === 'backdropFilter' && (!read(node) || read(node) === 'none'))
        node =
          [...el.querySelectorAll<HTMLElement>('*')]
            .slice(0, 40)
            .find((n) => read(n) && read(n) !== 'none') || null
      const own = read(node)
      if (node && p === 'letterSpacing') {
        const v = own === 'normal' || !own ? '0px' : own
        play(
          node,
          [
            {
              letterSpacing: 'calc(' + v + ' + ' + (s.sty.add || 0.3) + 'em)',
              easing: s.sty.e || 'linear',
            },
            { letterSpacing: v },
          ],
          D,
          0,
        )
      } else if (node && p === 'axes') {
        // weight, width and axes from `from` to the text's own (batch 4, axis-morph): the
        // keyframes come from the variable-axis module, which a page with them carries
        if (lens)
          play(node, lens.axes(node, s.sty), D, 0, s.kind === 'loop' ? s.reps || Infinity : 1)
      } else if (node && own && own !== 'none')
        play(
          node,
          [
            {
              backdropFilter: own.replace(/blur\([^)]*\)/g, 'blur(0px)'),
              easing: s.sty.e || 'linear',
            },
            { backdropFilter: own },
          ],
          D,
          0,
        )
    }

    // batch 4: a shader background's canvas, an axis lens drifting (docs/spec/motion.md, 9.14)
    for (const m of [
      s.gl && gl ? gl.mount(el, s.gl, local, host.paused()) : null,
      s.lens && lens ? lens.mount(el, s.lens, local, host.paused()) : null,
      // a living picture's live canvas, in its crop box (docs/spec/living-photo.md, 3.2)
      s.lp && lp
        ? lp.mount(
            (el.querySelector('[data-living]') as HTMLElement | null) || el,
            s.lp,
            local,
            host.paused(),
          )
        : null,
    ])
      if (m) {
        out.push(...m.a)
        undos.push(m.u)
      }

    for (const o of s.ov || []) {
      const div = document.createElement('div')
      div.setAttribute('aria-hidden', 'true')
      div.style.cssText = 'position:absolute;pointer-events:none;' + o.st
      if (o.out && el.parentNode) el.parentNode.insertBefore(div, el.nextSibling)
      else el.appendChild(div)
      undos.push(() => div.remove())
      play(div, o.kf as Keyframe[], D, 0)
    }

    const seg = s.seg
    if (seg) {
      const by = seg.by
      // word swap (9.35): copies of the text's block, each holding one word, laid over it
      const copies: { node: HTMLElement; k: MotionKeyframe[][] }[] = []
      if (seg.sw) {
        const first = textNodes(el).find((t) => /\S/.test(t.data))
        let base: Node | null = first || null
        while (base && base.parentNode !== el) base = base.parentNode
        for (const w of seg.sw) {
          let c: HTMLElement
          if (base && base.nodeType === 1) {
            const b = base as HTMLElement
            c = b.cloneNode(true) as HTMLElement
            const texts = textNodes(c)
            const at = texts.findIndex((t) => /\S/.test(t.data))
            texts.forEach((t, i) => (t.data = i === at ? w.x : ''))
            c.querySelectorAll('[id],[data-el-id],[data-para-index]').forEach((n) => {
              n.removeAttribute('id')
              n.removeAttribute('data-el-id')
              n.removeAttribute('data-para-index')
            })
            c.style.position = 'absolute'
            c.style.left = b.offsetLeft + 'px'
            c.style.top = b.offsetTop + 'px'
            c.style.width = b.offsetWidth + 'px'
            c.style.height = b.offsetHeight + 'px'
            c.style.margin = '0'
          } else {
            c = document.createElement('div')
            c.textContent = w.x
            c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%'
          }
          c.style.pointerEvents = 'none'
          c.setAttribute('aria-hidden', 'true')
          copies.push({ node: c, k: w.k })
        }
      }
      let units: Element[][] =
        by === 'parts'
          ? parts(el).map((p) => [p])
          : wrap(el, by === 'line' ? 'word' : by, !!seg.c, undos, nested)
      if (by === 'line' && units.length) {
        // the words of each line rise together: lines found once, before anything moves
        const lines: Element[][] = []
        let top = -1e9
        for (const u of units) {
          const r = (u[0] as HTMLElement).getBoundingClientRect()
          if (r.top > top + r.height / 2 || !lines.length) {
            lines.push([])
            top = r.top
          }
          lines[lines.length - 1]!.push(...u)
        }
        units = lines
      }
      if (seg.co && units.length) {
        // courses: the parts by their bottom edges, lowest first, measured once (9.12)
        const placed = units.map((u) => ({ u, r: (u[0] as HTMLElement).getBoundingClientRect() }))
        const gap = Math.min(...placed.map((p) => p.r.height)) / 2
        placed.sort((a, b) => b.r.bottom - a.r.bottom)
        const bands: Element[][] = []
        let low = Infinity
        for (const p of placed) {
          if (!bands.length || low - p.r.bottom > gap) {
            bands.push([])
            low = p.r.bottom
          }
          bands[bands.length - 1]!.push(...p.u)
        }
        units = bands
      }
      if (by === 'parts')
        for (const u of units)
          if (u[0] instanceof SVGElement) {
            style(u[0], 'transform-box', 'fill-box')
            style(u[0], 'transform-origin', 'center')
          }
      const n = units.length
      if (!n) play(el, [{ opacity: 0 }, { opacity: 1 }], D, 0)
      // the copies go in once the text is wrapped, each wrapped and moved on its own
      for (const c of copies) {
        el.appendChild(c.node)
        undos.push(() => c.node.remove())
        wrap(c.node, by, !!seg.c, []).forEach((u, i) => {
          const k = c.k[i] || c.k[c.k.length - 1]
          if (k) for (const node of u) play(node, frames(k), D, 0)
        })
      }
      /** where a rider (the caret, the dot) sits at a segment's start or end, in the box */
      const place = () => {
        const box = el.getBoundingClientRect()
        const k = box.width ? el.offsetWidth / box.width : 1
        const rtl = getComputedStyle(el).direction === 'rtl'
        return {
          k,
          rtl,
          at: (r: DOMRect, end: boolean, dx: number, dy: number) =>
            'translate(' +
            (((end !== rtl ? r.right : r.left) - box.left) * k + (rtl ? -dx : dx)) +
            'px,' +
            ((r.top - box.top) * k + dy) +
            'px)',
        }
      }
      const rect = (u: Element[]) => (u[0] as HTMLElement).getBoundingClientRect()
      if (seg.dot && n) {
        // the stream's dot: hidden until the first segment shows, then just after the last
        // one shown, fading once the text is in
        const d = seg.dot
        const p = place()
        const dot = document.createElement('span')
        dot.setAttribute('aria-hidden', 'true')
        const line = rect(units[0]!).height * p.k
        const look: [string, string][] = [
          ['position', 'absolute'],
          ['left', '0'],
          ['top', '0'],
          ['pointer-events', 'none'],
          ['border-radius', '50%'],
          ['width', d.s + 'px'],
          ['height', d.s + 'px'],
          ['background', d.c],
          ['box-shadow', '0 0 ' + d.s * 1.5 + 'px ' + d.c],
        ]
        for (const [k, v] of look) dot.style.setProperty(k, v)
        el.appendChild(dot)
        undos.push(() => dot.remove())
        const moves: Keyframe[] = units.map((u, i) => ({
          offset: Math.min(1, d.t[i] ?? 0),
          transform: p.at(rect(u), true, d.s * 0.5, (line - d.s) / 2),
          easing: 'steps(1,end)',
        }))
        const first = Math.min(1, d.t[0] ?? 0)
        const last = Math.min(1, d.t[n - 1] ?? 0)
        if (first > 0) moves.unshift({ ...moves[0]!, offset: 0 })
        if (last < 1) moves.push({ ...moves[moves.length - 1]!, offset: 1 })
        play(dot, moves, D, 0)
        const t0 = first
        play(
          dot,
          [
            { offset: 0, opacity: 0, easing: 'steps(1,end)' },
            ...(t0 > 0 ? [{ offset: t0, opacity: 1 }] : []),
            { offset: Math.max(t0, Math.min(1, d.end)), opacity: 1 },
            { offset: Math.max(t0, Math.min(1, d.out)), opacity: 0 },
            ...(d.out < 1 ? [{ offset: 1, opacity: 0 }] : []),
          ],
          D,
          0,
        )
      }
      if (seg.per)
        units.forEach((u, i) => {
          const cell = seg.per![i]
          if (!cell) return
          for (const node of u as HTMLElement[]) {
            if (cell.k) play(node, frames(cell.k, cell.e), D, 0)
            if (cell.x === undefined) continue
            // a strip of characters over the grapheme, which keeps its place meanwhile; it
            // draws in the text's colour, not the see-through fill it would inherit (9.26)
            const strip = document.createElement('span')
            const c = getComputedStyle(node).color
            strip.setAttribute('aria-hidden', 'true')
            strip.textContent = cell.x
            strip.style.cssText =
              'position:absolute;left:0;top:0;width:100%;white-space:pre;text-align:center;color:' +
              c +
              ';-webkit-text-fill-color:' +
              c
            style(node, 'position', 'relative')
            style(node, 'clip-path', 'inset(0 -0.2em)')
            style(node, 'color', 'transparent')
            style(node, '-webkit-text-fill-color', 'transparent')
            node.appendChild(strip)
            undos.push(() => strip.remove())
            if (cell.xk) play(strip, frames(cell.xk, cell.xe), D, 0)
          }
        })
      else if (seg.kf && n) {
        const st0 = seg.st || 0
        let d = seg.d || Math.max(D * (seg.m || 0.5), D - st0 * (n - 1))
        d = Math.min(d, D)
        const st = n > 1 ? Math.min(st0, (D - d) / (n - 1)) : 0
        if (!seg.d && n > 1) d = D - st * (n - 1)
        const kf = frames(seg.kf, seg.e)
        units.forEach((u, i) => {
          for (const node of u) {
            if (seg.o) style(node as HTMLElement, 'transform-origin', seg.o)
            play(node, kf, d, i * st)
          }
        })
        if (seg.caret) {
          // a 2 px caret after the last typed grapheme, blinking at 1 Hz
          const p = place()
          const caret = document.createElement('span')
          caret.setAttribute('aria-hidden', 'true')
          const first = rect(units[0]!)
          caret.style.cssText =
            'position:absolute;left:0;top:0;width:2px;background:currentColor;height:' +
            first.height * p.k +
            'px'
          el.appendChild(caret)
          undos.push(() => caret.remove())
          const moves: Keyframe[] = [
            { offset: 0, transform: p.at(first, false, 0, 0), easing: 'steps(1,end)' },
          ]
          units.forEach((u, i) =>
            moves.push({
              offset: Math.min(1, (i * st + d) / D),
              transform: p.at(rect(u), true, 0, 0),
              easing: 'steps(1,end)',
            }),
          )
          play(caret, moves, D, 0)
          play(
            caret,
            [
              { opacity: 1 },
              { opacity: 1, offset: 0.5 },
              { opacity: 0, offset: 0.5 },
              { opacity: 0 },
            ],
            1000,
            0,
            4,
          )
        }
      }
    }
    return out
  }

  return {
    wrap,
    mount,
    restore,
    restoreAll() {
      undo.forEach((_, el) => restore(el))
    },
  }
}

/** the pieces' source, embedded in exported HTML */
export const PIECES_SOURCE = artboardPieces.toString()

/** the pieces the app's players use (present mode, the Animate panel's preview) */
export const livePieces = (host: PiecesHost): Pieces =>
  artboardPieces(host, anyMask, segmentText, liveShader(), liveLens(), liveLivingRuntime())

let shader: ShaderRuntime | null = null
let lens: LensRuntime | null = null
/** one shader runtime and one lens for the app's players */
const liveShader = () => (shader ??= artboardShader())
const liveLens = () => (lens ??= artboardLens(segmentText))

/**
 * The steps of a timeline that need the pieces, and whether any needs the mask engine, the
 * shader runtime (`gl`) or the lens
 */
export function piecesNeeded(steps: readonly PieceStep[]): {
  pieces: boolean
  mask: boolean
  /** the mask patterns played (the signature masks travel only with theirs, 9.17) */
  masks: string[]
  gl: boolean
  lens: boolean
  /** a living picture (docs/spec/living-photo.md, 5) */
  lp: boolean
} {
  return {
    pieces: steps.some((s) => s.seg || s.mask || s.ov || s.sty || s.gl || s.lens || s.lp),
    mask: steps.some((s) => s.mask),
    masks: [...new Set(steps.flatMap((s) => (s.mask ? [s.mask.p] : [])))],
    gl: steps.some((s) => s.gl),
    lp: steps.some((s) => s.lp),
    // the axis morph's keyframes come from the lens module too
    lens: steps.some((s) => s.lens || s.sty?.p === 'axes'),
  }
}
