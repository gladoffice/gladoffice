// SPDX-License-Identifier: Apache-2.0
// The mechanical half of the HTML design review (review.mjs): render a deck in Chromium and
// measure every <section class="slide">. measureDeck(browser, file, { productName }) returns
//   texts     each slide's visible text (for factCheck),
//   findings  [{page, severity, kind, message, box?}], page 0-based, box [x, y, w, h] in slide px,
//   slides    one 1920×1080 PNG per slide,
//   lined     the 0-based slides with a line, rule, SVG stroke or chart near text.
// The checks mirror the app's critic where HTML allows: text past the slide, cut off by its box
// or running out of it, text over text, a line, rule, SVG stroke (sampled along its length, so a
// dashed path counts), dot or shape crossing or touching text whether drawn over or behind it
// (docs/spec/agent-editors.md, Design critic, crossing), leftovers and notes to the maker
// (LEFTOVER_TEXT and LEFTOVER_MARK from packages/artboard/src/agent/design-review.ts), contrast, small
// text and missing fonts are errors as in the critic (contrast under 2:1, text under 18 px);
// lower contrast, small text, web buttons on a slide, a cover whose largest text is not the
// product's name, a hollow card of a row or grid (only a heading, mostly empty, or empty while
// boxes of its size hold text; the critic's hollow-box) and an empty lower half are warnings. A
// stroke counts from 12 % opacity, as in the critic.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ROOT } from './arms.mjs'

const { LEFTOVER_MARK, LEFTOVER_TEXT } = await import(join(ROOT, 'packages/artboard/src/agent/design-review.ts'))

export const W = +(process.env.W || 1920),
  H = +(process.env.H || 1080)

/* global document, getComputedStyle, NodeFilter, SVGElement, SVGGeometryElement, scrollX, scrollY, window */

// Runs inside the page, once per slide, with the slide scrolled to the viewport's top left.
function inspectSlide({ index, W, H, productName, leftover }) {
  const slide = document.querySelectorAll('section.slide')[index]
  const out = []
  const sr = slide.getBoundingClientRect()
  const cs = (el, p) => getComputedStyle(el, p)
  const short = (s, n = 48) => {
    s = s.replace(/\s+/g, ' ').trim()
    return s.length > n ? s.slice(0, n - 1) + '…' : s
  }
  const desc = (el, pseudo) => {
    let d = el.tagName.toLowerCase()
    if (el.id) d += '#' + el.id
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/)[0]
    if (cls) d += '.' + cls
    return pseudo ? d + pseudo : d
  }
  const R = (l, t, r, b) => ({ left: l, top: t, right: r, bottom: b, width: r - l, height: b - t })
  const union = (rs) =>
    R(
      Math.min(...rs.map((r) => r.left)),
      Math.min(...rs.map((r) => r.top)),
      Math.max(...rs.map((r) => r.right)),
      Math.max(...rs.map((r) => r.bottom)),
    )
  const boxOf = (r) => [r.left - sr.left, r.top - sr.top, r.width, r.height].map(Math.round)
  const push = (severity, kind, message, rect, extra = {}) =>
    out.push({ severity, kind, message, ...(rect ? { box: boxOf(rect) } : {}), ...extra })
  // Any CSS colour to sRGB bytes and alpha, through a 1×1 canvas.
  const cctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const ccache = new Map()
  const parseColor = (c) => {
    if (!c || c === 'none') return null
    if (c === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
    if (ccache.has(c)) return ccache.get(c)
    cctx.clearRect(0, 0, 1, 1)
    cctx.fillStyle = '#000'
    cctx.fillStyle = c
    cctx.fillRect(0, 0, 1, 1)
    const d = cctx.getImageData(0, 0, 1, 1).data
    const v = d[3] ? { r: d[0], g: d[1], b: d[2], a: d[3] / 255 } : { r: 0, g: 0, b: 0, a: 0 }
    ccache.set(c, v)
    return v
  }
  const opacityChain = (el) => {
    let o = 1
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) o *= +cs(e).opacity
    return o
  }
  const isAncestor = (a, n) => a !== n && a.contains(n)
  const inter = (a, b) => {
    const l = Math.max(a.left, b.left),
      t = Math.max(a.top, b.top),
      r = Math.min(a.right, b.right),
      bt = Math.min(a.bottom, b.bottom)
    return r > l && bt > t ? R(l, t, r, bt) : null
  }
  const contains = (o, i, tol = 2) =>
    i.left >= o.left - tol &&
    i.top >= o.top - tol &&
    i.right <= o.right + tol &&
    i.bottom <= o.bottom + tol
  const blockOf = (el) => {
    while (el && el !== slide && /^(inline|contents)$/.test(cs(el).display)) el = el.parentElement
    return el
  }
  const visibleEl = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = cs(e)
      if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false
    }
    return true
  }
  const wordsOf = (s) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’.,$%-]*/gu) || []).length

  // ---- text runs ----
  const runs = []
  const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT)
  for (let n; (n = walker.nextNode());) {
    if (!n.data.trim()) continue
    const el = n.parentElement
    if (!el || el.closest('style,script,title,noscript') || !visibleEl(el)) continue
    const s = cs(el)
    const col = parseColor(s.color) || { r: 0, g: 0, b: 0, a: 1 }
    const stroke =
      parseFloat(s.webkitTextStrokeWidth) > 0 ? (parseColor(s.webkitTextStrokeColor)?.a ?? 0) : 0
    let clipText = false
    for (let e = el; e && e !== slide.parentElement; e = e.parentElement)
      if (/text/.test(cs(e).backgroundClip || cs(e).webkitBackgroundClip || '')) clipText = true
    const op = opacityChain(el)
    const alpha = Math.max(col.a, stroke, clipText ? 1 : 0) * op
    const fs = parseFloat(s.fontSize)
    if (alpha < 0.05) continue
    const range = document.createRange()
    range.selectNodeContents(n)
    const rects = [...range.getClientRects()]
      .filter((r) => r.width > 0.5 && r.height > 0.5)
      .map((r) => R(r.left, r.top, r.right, r.bottom))
    if (!rects.length) continue
    // big, faint text is a decoration (watermark numbers): left out of collisions and contrast
    const decorative = alpha < 0.3 && fs >= 72
    runs.push({
      node: n,
      el,
      block: blockOf(el),
      rects,
      text: short(n.data),
      clipText,
      fs,
      decorative,
      color: col,
      op,
    })
  }
  const solid = runs.filter((t) => !t.decorative)

  // ---- text past the slide, cut off by a clipping box, or running out of its own box ----
  for (const t of runs) {
    if (t.rects.some((r) => !contains(sr, r, 2))) {
      push(
        'error',
        'text-off-page',
        `The text '${t.text}' runs past the slide edge.`,
        union(t.rects),
      )
      continue
    }
    let reported = false
    for (let e = t.el; e && e !== slide; e = e.parentElement) {
      const s = cs(e)
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
      const b = e.getBoundingClientRect()
      const box = R(
        b.left + e.clientLeft,
        b.top + e.clientTop,
        b.left + e.clientLeft + e.clientWidth,
        b.top + e.clientTop + e.clientHeight,
      )
      const vt = t.fs * 0.35
      if (
        t.rects.some(
          (r) =>
            r.left < box.left - 2 ||
            r.right > box.right + 2 ||
            r.top < box.top - vt ||
            r.bottom > box.bottom + vt,
        )
      ) {
        push(
          'error',
          'text-clipped',
          `The text '${t.text}' is cut off by its box ${desc(e)} (it does not fit).`,
          union(t.rects),
        )
        reported = true
        break
      }
    }
    if (reported || !t.block || t.block === slide) continue
    const bb = t.block.getBoundingClientRect()
    const vt = t.fs * 0.5
    if (
      t.rects.some(
        (r) =>
          r.left < bb.left - 4 ||
          r.right > bb.right + 4 ||
          r.top < bb.top - vt ||
          r.bottom > bb.bottom + vt,
      )
    )
      push(
        'error',
        'text-outside-box',
        `The text '${t.text}' runs outside its box ${desc(t.block)} (${Math.round(bb.width)}×${Math.round(bb.height)} px).`,
        union(t.rects),
      )
  }

  // ---- text over text ----
  const inner = (r) => {
    const dy = r.height * 0.18
    return R(r.left + 2, r.top + dy, r.right - 2, r.bottom - dy)
  }
  const seenPair = new Set()
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i],
        b = solid[j]
      let hit = null
      for (const ra of a.rects) {
        for (const rb of b.rects) {
          const x = inter(inner(ra), inner(rb))
          if (x && x.width > 3 && x.height > 3) {
            hit = x
            break
          }
        }
        if (hit) break
      }
      const key = a.text + '|' + b.text
      if (!hit || seenPair.has(key)) continue
      seenPair.add(key)
      push('error', 'text-overlap', `The text '${a.text}' overlaps the text '${b.text}'.`, hit)
    }

  // ---- a line, shape or picture through or over text ----
  const drawn = []
  // a stroke this opaque reads as a line through text (r24: a 0.15 grey curve behind a title)
  const LINE_SEEN = 0.12
  const isThin = (r) => Math.min(r.width, r.height) <= 8
  const bgVisible = (s) => (parseColor(s.backgroundColor)?.a ?? 0) * (+s.opacity || 1) >= 0.2
  const hasBgImage = (s) => s.backgroundImage && s.backgroundImage !== 'none'
  const fuzzy = (s) =>
    /blur/.test(s.filter || '') || /radial-gradient/.test(s.backgroundImage || '')
  const addBorders = (el, pseudo, s, box) => {
    const sides = [
      ['Top', (w) => R(box.left, box.top, box.right, box.top + w)],
      ['Bottom', (w) => R(box.left, box.bottom - w, box.right, box.bottom)],
      ['Left', (w) => R(box.left, box.top, box.left + w, box.bottom)],
      ['Right', (w) => R(box.right - w, box.top, box.right, box.bottom)],
    ]
    for (const [side, mk] of sides) {
      const w = parseFloat(s[`border${side}Width`])
      const st = s[`border${side}Style`]
      if (!(w > 0) || st === 'none' || st === 'hidden') continue
      if ((parseColor(s[`border${side}Color`])?.a ?? 0) < 0.2) continue
      drawn.push({
        el,
        pseudo,
        rect: mk(w),
        line: true,
        what: `the ${side.toLowerCase()} border of ${desc(el, pseudo)}`,
      })
    }
  }
  for (const el of [slide, ...slide.querySelectorAll('*')]) {
    if (el.closest('style,script')) continue
    const s = cs(el)
    if (s.display === 'none' || !visibleEl(el)) continue
    const op = opacityChain(el)
    if (op < 0.25) continue
    const tag = el.tagName.toLowerCase()
    if (el !== slide) {
      const b = el.getBoundingClientRect()
      const box = R(b.left, b.top, b.right, b.bottom)
      if (box.width >= 1 && box.height >= 1) {
        if (el instanceof SVGGeometryElement) {
          // a <line> has no inside to fill, whatever its computed fill
          const fill =
            tag !== 'line' &&
            s.fill !== 'none' &&
            (parseColor(s.fill)?.a ?? 1) * +s.fillOpacity > 0.15
          const stroke =
            s.stroke !== 'none' &&
            (parseColor(s.stroke)?.a ?? 1) * +s.strokeOpacity >= LINE_SEEN &&
            parseFloat(s.strokeWidth) > 0
          if (fill || stroke)
            drawn.push({
              el,
              rect: box,
              svg: { fill, stroke },
              line: !fill || isThin(box),
              what: `the SVG ${tag} ${desc(el)}`,
            })
        } else if (/^(img|canvas|video)$/.test(tag)) {
          drawn.push({
            el,
            rect: box,
            line: isThin(box),
            what: `the ${tag === 'img' ? 'image' : tag} ${desc(el)}`,
          })
        } else if (!(el instanceof SVGElement)) {
          if (
            (bgVisible(s) || hasBgImage(s)) &&
            !(fuzzy(s) && !isThin(box)) &&
            !(hasBgImage(s) && !bgVisible(s) && !isThin(box) && !/url\(/.test(s.backgroundImage))
          )
            drawn.push({
              el,
              rect: box,
              line: isThin(box),
              what: isThin(box) ? `the line ${desc(el)}` : `the shape ${desc(el)}`,
            })
          addBorders(el, null, s, box)
        }
      }
    }
    // absolutely positioned pseudo-elements of positioned hosts, measured from their computed px
    if (el instanceof SVGElement) continue
    for (const pseudo of ['::before', '::after']) {
      const p = cs(el, pseudo)
      if (
        !p.content ||
        p.content === 'none' ||
        p.display === 'none' ||
        !/absolute|fixed/.test(p.position)
      )
        continue
      if (s.position === 'static' && p.position === 'absolute') continue
      if (+p.opacity * op < 0.25) continue
      const hb = el.getBoundingClientRect()
      const left = parseFloat(p.left),
        top = parseFloat(p.top),
        w = parseFloat(p.width),
        h = parseFloat(p.height)
      if (![left, top, w, h].every(Number.isFinite)) continue
      let tx = 0,
        ty = 0
      if (p.transform !== 'none') {
        const m = p.transform.match(/^matrix\(([^)]+)\)$/)
        const v = m && m[1].split(',').map(Number)
        if (!v || v[0] !== 1 || v[1] !== 0 || v[2] !== 0 || v[3] !== 1) continue
        tx = v[4]
        ty = v[5]
      }
      const border = p.boxSizing === 'border-box'
      const bw = border
        ? 0
        : parseFloat(p.borderLeftWidth) +
          parseFloat(p.borderRightWidth) +
          parseFloat(p.paddingLeft) +
          parseFloat(p.paddingRight)
      const bh = border
        ? 0
        : parseFloat(p.borderTopWidth) +
          parseFloat(p.borderBottomWidth) +
          parseFloat(p.paddingTop) +
          parseFloat(p.paddingBottom)
      const ox = hb.left + el.clientLeft + left + tx,
        oy = hb.top + el.clientTop + top + ty
      const box = R(ox, oy, ox + w + bw, oy + h + bh)
      if (box.width < 1 || box.height < 1) continue
      if (
        (bgVisible(p) || hasBgImage(p)) &&
        !(fuzzy(p) && !isThin(box)) &&
        !(hasBgImage(p) && !bgVisible(p) && !isThin(box))
      )
        drawn.push({
          el,
          pseudo,
          rect: box,
          line: isThin(box),
          what: isThin(box) ? `the line ${desc(el, pseudo)}` : `the shape ${desc(el, pseudo)}`,
        })
      addBorders(el, pseudo, p, box)
    }
  }
  const stackAt = (x, y) =>
    x >= 0 && y >= 0 && x < W && y < H ? document.elementsFromPoint(x, y) : []
  // the first point of a filled SVG shape inside a rect, sampled every 3 px
  const svgFillHit = (d, x) => {
    const g = d.el,
      m = g.getScreenCTM()?.inverse()
    if (!m) return null
    const svg = g.ownerSVGElement
    for (let yy = x.top + 0.5; yy < x.bottom; yy += 3)
      for (let xx = x.left + 0.5; xx < x.right; xx += 3) {
        const p = svg.createSVGPoint()
        p.x = xx
        p.y = yy
        if (g.isPointInFill(p.matrixTransform(m))) return [xx, yy]
      }
    return null
  }
  // an SVG shape's stroke on the screen: points every ~3 px along its whole length (dashes and
  // gaps alike, as a reader sees a dashed line run through) and its half width
  const strokeCache = new Map()
  const strokeOf = (g) => {
    if (strokeCache.has(g)) return strokeCache.get(g)
    let v = { pts: [], half: 1 }
    try {
      const m = g.getScreenCTM()
      const len = g.getTotalLength()
      const scale = m ? Math.hypot(m.a, m.b) : 1
      const n = Math.min(4000, Math.max(2, Math.ceil((len * scale) / 3)))
      const pts = []
      for (let k = 0; k <= n; k++) {
        const p = g.getPointAtLength((len * k) / n)
        const q = m ? p.matrixTransform(m) : p
        pts.push([q.x, q.y])
      }
      v = { pts, half: Math.max(1, (parseFloat(cs(g).strokeWidth) * scale) / 2) }
    } catch {
      // not measurable: no stroke points
    }
    strokeCache.set(g, v)
    return v
  }
  const opaqueBg = (a) => (parseColor(cs(a).backgroundColor)?.a ?? 0) > 0.9
  /**
   * Is the drawing visible at a point: undefined when the point does not hit it (a dash's gap),
   * false when an opaque box painted above it (a label's own ground) hides it there.
   */
  const shownAt = (target, [x, y]) => {
    const stack = stackAt(x, y)
    const i = stack.indexOf(target)
    if (i < 0) return undefined
    return !stack
      .slice(0, i)
      .some(
        (e) =>
          !e.contains(target) &&
          (opaqueBg(e) || /^(img|video|canvas)$/.test(e.tagName.toLowerCase())),
      )
  }
  const labels = (o, i) => {
    const x = inter(o, i)
    return (
      Math.abs((i.left + i.right) / 2 - (o.left + o.right) / 2) <= o.width / 6 &&
      Math.abs((i.top + i.bottom) / 2 - (o.top + o.bottom) / 2) <= o.height / 6 &&
      !!x &&
      x.width * x.height >= 0.5 * i.width * i.height
    )
  }
  const seen = new Set()
  for (const t of solid) {
    const block = union(t.rects)
    for (const d of drawn) {
      if (d.el === slide) continue
      const host = d.el
      const hostIsAncestor = host === t.el || isAncestor(host, t.node)
      // the text's own boxes are fine; only thin pseudo lines of a box further out (a rail) count
      if (
        hostIsAncestor &&
        !(d.pseudo && d.line && host !== t.block && t.block && host.contains(t.block))
      )
        continue
      const picture = /^(img|canvas|video)$/.test(host.tagName.toLowerCase())
      // a page-sized ground, and a shape that holds the whole text (its card, box or scrim)
      if (!d.line && (d.rect.width * d.rect.height >= 0.5 * W * H || contains(d.rect, block, 1)))
        continue
      // where it meets the text: points of its stroke, or the corner of the overlap
      let hit = null
      for (const r of t.rects) {
        const g = inner(r)
        if (d.svg?.stroke && d.line) {
          const { pts, half } = strokeOf(host)
          const at = pts.filter(
            ([x, y]) =>
              x >= g.left - half && x <= g.right + half && y >= g.top - half && y <= g.bottom + half,
          )
          if (at.length) hit = { r, pts: at }
        } else {
          const x = inter(g, d.rect)
          if (!x || x.width < 1 || x.height < 1) continue
          const p = d.svg ? svgFillHit(d, x) : [(x.left + x.right) / 2, (x.top + x.bottom) / 2]
          if (p) hit = { r, pts: [p], x }
        }
        if (hit) break
      }
      if (!hit) continue
      if (!d.line) {
        const stack = stackAt(...hit.pts[0])
        const ti = stack.indexOf(t.el),
          di = stack.indexOf(host)
        const above = ti >= 0 && di >= 0 && di < ti
        // a picture counts only over the text (behind it, it is text on a picture)
        if (picture && !above) continue
        // a highlight inside the text, behind it
        if (!above && contains(block, d.rect, 1)) continue
        // behind the text: its pill, button, bubble or card, which holds it (a quarter of its
        // size to spare) or labels it (centred on it, half its glyphs or more on it)
        if (!above && (contains(d.rect, block, 0.25 * t.fs) || labels(d.rect, block))) continue
      }
      // visible at one of its points at least; a pseudo-element's own box is not hit-tested
      if (!d.pseudo) {
        const shown = hit.pts.map((p) => shownAt(host, p))
        if (shown.every((v) => v === false) || (shown.every((v) => v !== true) && d.svg)) continue
      }
      const key = t.node.data + '|' + desc(d.el, d.pseudo)
      if (seen.has(key)) continue
      seen.add(key)
      const what = d.what[0].toUpperCase() + d.what.slice(1)
      const xs = hit.pts.map((p) => p[0]),
        ys = hit.pts.map((p) => p[1])
      const box = hit.x ?? R(Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2)
      push(
        'error',
        d.line ? 'line-crosses-text' : 'shape-covers-text',
        `${what} ${d.line ? 'crosses' : 'overlaps'} the text '${t.text}'.`,
        box,
      )
    }
  }

  // ---- leftovers and meta text ----
  const LEFT =
    /(\bgenerate:|\bprompts?\b|\bplaceholder\b|\blorem\b|\bipsum\b|\bsample\s+(?:text|image|photo|picture|copy|content|quote|name|data)\b|^\s*\(?sample\)?\s*$|\bfor layout\b|\[\s*\]|\{\{|\}\})/i
  // and the app's patterns for notes to the maker (leftoverIn, design-review.ts): TODO and
  // TBD only in capitals, on a line not set in capitals
  const MAKER = new RegExp(leftover.source, leftover.flags)
  const MARK = new RegExp(leftover.mark.source, leftover.mark.flags)
  const seenLeft = new Set()
  for (const t of runs) {
    const m =
      t.node.data.match(LEFT) ||
      t.node.data.match(MAKER) ||
      t.node.data
        .split('\n')
        .filter((l) => /\p{Ll}/u.test(l))
        .map((l) => l.match(MARK))
        .find(Boolean)
    if (!m || seenLeft.has(t.node.data)) continue
    seenLeft.add(t.node.data)
    push(
      'error',
      'leftover-text',
      `The visible text '${t.text}' contains '${m[0]}', which looks like an instruction or placeholder.`,
      union(t.rects),
    )
  }

  // ---- contrast: under 2:1 an error, under 3:1 a warning ----
  const lum = (c) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
  }
  const over = (top, a, bot) => ({
    r: top.r * a + bot.r * (1 - a),
    g: top.g * a + bot.g * (1 - a),
    b: top.b * a + bot.b * (1 - a),
  })
  const seenC = new Set()
  for (const t of solid) {
    if (t.clipText || seenC.has(t.node.data)) continue
    const s = cs(t.el)
    if (parseFloat(s.webkitTextStrokeWidth) > 0 || (s.textShadow && s.textShadow !== 'none'))
      continue
    const r = t.rects[0]
    const stack = stackAt((r.left + r.right) / 2, (r.top + r.bottom) / 2)
    const i = stack.indexOf(t.el)
    if (i < 0) continue
    // composite the layers under the text, top down; give up on pictures, gradients and SVG
    const layers = []
    let ok = true
    for (let k = i; k < stack.length; k++) {
      const e = stack[k],
        es = cs(e)
      if (
        /^(img|canvas|video|iframe)$/.test(e.tagName.toLowerCase()) ||
        e instanceof SVGGeometryElement ||
        (hasBgImage(es) && e !== document.documentElement) ||
        /blur/.test(es.backdropFilter || '')
      ) {
        ok = false
        break
      }
      const bg = parseColor(es.backgroundColor)
      if (bg && bg.a > 0) {
        const a = bg.a * opacityChain(e)
        layers.push({ c: bg, a })
        if (a > 0.99) break
      }
    }
    if (!ok) continue
    let bgc = { r: 255, g: 255, b: 255 }
    for (let k = layers.length - 1; k >= 0; k--) bgc = over(layers[k].c, layers[k].a, bgc)
    const fg = over(t.color, t.color.a * t.op, bgc)
    const L1 = lum(fg),
      L2 = lum(bgc)
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
    if (ratio >= 3) continue
    seenC.add(t.node.data)
    push(
      ratio < 2 ? 'error' : 'warn',
      'low-contrast',
      `The text '${t.text}' has contrast ${ratio.toFixed(2)}:1, below 3:1.`,
      union(t.rects),
    )
  }

  // ---- small body text: runs of 4+ words under 24 px; under 18 px an error ----
  for (const t of solid
    .filter((t) => t.fs < 23.5 && wordsOf(t.node.data) >= 4)
    .sort((a, b) => a.fs - b.fs)
    .slice(0, 3))
    push(
      t.fs < 18 ? 'error' : 'warn',
      'small-text',
      `The text '${t.text}' is ${Math.round(t.fs * 10) / 10} px, small for a slide (at least 24 px).`,
      union(t.rects),
    )

  // ---- web buttons: <button>, or a short call to action wrapped tight in a filled or outlined box ----
  const CTA =
    /^[^\p{L}\p{N}]*(join|sign\s*-?\s*up|get\s+started|learn\s+more|buy|start\s+(?:free|now|your|today)|try|subscribe|download|register|request|book\s+a|see\s+(?:pricing|plans)|reserve|apply|claim|get\s+(?:early\s+)?access|pre-?order|shop|order\s+now|contact\s+(?:us|sales))\b/iu
  const seenBtn = new Set()
  for (const el of slide.querySelectorAll('button, a, div, span, p, li')) {
    if (!visibleEl(el)) continue
    const txt = (el.innerText || '').replace(/\s+/g, ' ').trim()
    if (!txt || txt.length > 40 || wordsOf(txt) > 6 || seenBtn.has(txt)) continue
    const s = cs(el)
    const b = el.getBoundingClientRect()
    if (b.width < 20 || b.height < 12) continue
    const fsz = parseFloat(s.fontSize) || 16
    const borders = ['Top', 'Right', 'Bottom', 'Left'].every(
      (k) =>
        parseFloat(s[`border${k}Width`]) > 0 &&
        s[`border${k}Style`] !== 'none' &&
        (parseColor(s[`border${k}Color`])?.a ?? 0) >= 0.2,
    )
    const boxed = bgVisible(s) || (hasBgImage(s) && /gradient/.test(s.backgroundImage)) || borders
    const tight = b.height <= 160 && b.height <= Math.max(3.4 * fsz, fsz + 70) && b.width <= 1000
    if (!(el.tagName === 'BUTTON' || (boxed && tight && CTA.test(txt)))) continue
    seenBtn.add(txt)
    push(
      'warn',
      'web-button',
      `'${short(txt)}' is drawn as a web button (${desc(el)}); nobody can click a slide.`,
      R(b.left, b.top, b.right, b.bottom),
    )
  }

  // ---- the cover's largest text is the product's name ----
  if (index === 0 && productName) {
    const nm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
    const cand = solid.filter((t) => t.node.data.trim().length >= 2)
    if (cand.length) {
      const max = Math.max(...cand.map((t) => t.fs))
      const topText = cand
        .filter((t) => t.fs >= 0.95 * max)
        .map((t) => t.node.data)
        .join(' ')
      const pw = productName.toLowerCase().split(/\s+/).map(nm).filter(Boolean)
      // a logotype may split the name across sizes: every word at half the top size or more
      const near = cand
        .filter((t) => t.fs >= 0.5 * max)
        .map((t) => nm(t.node.data))
        .join(' ')
      const ok =
        nm(topText).includes(nm(productName)) ||
        (pw.some((w) => nm(topText).includes(w)) && pw.every((w) => near.includes(w)))
      if (!ok)
        push(
          'warn',
          'cover-name',
          `The largest text on the cover is '${short(topText)}' (${Math.round(max)} px), not the product's name '${productName}'.`,
        )
    }
  }

  // ---- hollow boxes: a card or box left with only a heading, or mostly empty space ----
  // (what a review leaves when it deletes invented facts without tidying their slots)
  const media = (e) => /^(img|canvas|video|svg)$/.test(e.tagName.toLowerCase())
  const cards = []
  for (const el of slide.querySelectorAll('*')) {
    if (el instanceof SVGElement || media(el) || !visibleEl(el) || opacityChain(el) < 0.25) continue
    const s = cs(el)
    const b = el.getBoundingClientRect()
    const box = R(b.left, b.top, b.right, b.bottom)
    // a band across the slide is a design's choice
    if (box.width < 160 || box.height < 160 || box.width >= 0.9 * W) continue
    const a = box.width * box.height
    if (a < 0.02 * W * H || a > 0.45 * W * H) continue
    const ruled = ['Top', 'Right', 'Bottom', 'Left'].every(
      (k) =>
        parseFloat(s[`border${k}Width`]) > 0 &&
        !/none|hidden/.test(s[`border${k}Style`]) &&
        (parseColor(s[`border${k}Color`])?.a ?? 0) >= LINE_SEEN,
    )
    if (bgVisible(s) || ruled) cards.push({ el, box })
  }
  for (const card of cards) {
    const { el, box } = card
    // a picture or drawing inside makes it a frame or an illustration, not a card
    if (
      [...el.querySelectorAll('img,canvas,video,svg')].some((m) => {
        const r = m.getBoundingClientRect()
        return visibleEl(m) && r.width * r.height >= 0.05 * box.width * box.height
      })
    )
      continue
    const texts = solid.filter((t) => el.contains(t.el) && t.rects.every((r) => contains(box, r)))
    const inner = cards.filter((c) => c !== card && el.contains(c.el)).map((c) => c.box)
    // a CJK character counts as half a word, as in the critic
    card.words = texts.reduce(
      (n, t) => n + wordsOf(t.node.data) + (t.node.data.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []).length / 2,
      0,
    )
    const parts = [...texts.flatMap((t) => t.rects), ...inner]
    if (!parts.length) continue
    const content = union(parts)
    const gap = Math.max(content.top - box.top, box.bottom - content.bottom) / box.height
    const ink = parts.reduce((n, r) => n + r.width * r.height, 0) / (box.width * box.height)
    card.hollow =
      !inner.length && card.words <= 6 && ink < 0.08
        ? `it holds only '${short(texts.map((t) => t.node.data).join(' '))}'`
        : // room for three lines of its largest text at least (not a chip's padding), as in the critic
          gap >= 0.45 && gap * box.height >= 3 * Math.max(0, ...texts.map((t) => t.fs))
          ? `its content ends ${Math.round((1 - gap) * 100)} % of the way down and leaves ${Math.round(gap * 100)} % of it empty`
          : ''
  }
  // only a card of a row or grid (beside a box of its size): a lone panel or band is a choice,
  // and boxes of a size stacked in one column are a list's or a form's rows (as in the critic)
  const like = (a, b) =>
    Math.abs(a.width - b.width) <= 0.15 * b.width && Math.abs(a.height - b.height) <= 0.15 * b.height
  const beside = (a, b) =>
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 0.5 * Math.min(a.height, b.height) &&
    Math.min(a.right, b.right) <= Math.max(a.left, b.left)
  for (const card of cards) {
    if (card.words === undefined) continue
    const row = cards.filter((c) => c !== card && c.words !== undefined && like(card.box, c.box))
    if (!row.some((c) => beside(card.box, c.box))) continue
    if (!card.hollow && !card.words && row.some((c) => c.words))
      card.hollow = 'it is empty while boxes of its size hold text'
    // alike slots or swatches, each with its label, are the design: a lone heading needs a fuller neighbour
    if (/^it holds only/.test(card.hollow) && !row.some((c) => c.words >= card.words + 4)) continue
    if (!card.hollow || cards.some((c) => c !== card && c.hollow && c.el.contains(card.el))) continue
    push(
      'warn',
      'hollow-box',
      `The box ${desc(card.el)} (${Math.round(card.box.width)}×${Math.round(card.box.height)} px) is hollow: ${card.hollow}. Shrink or remove it, let the remaining items share the space, or enlarge its real facts.`,
      card.box,
    )
  }

  // ---- empty lower half ----
  let bottom = 0
  for (const t of solid)
    for (const r of t.rects) bottom = Math.max(bottom, Math.min(r.bottom, sr.bottom) - sr.top)
  for (const d of drawn) {
    if (d.el === slide || (d.svg && d.line)) continue
    if (
      /^(img|canvas|video)$/.test(d.el.tagName.toLowerCase()) ||
      (!d.line && d.rect.width * d.rect.height < 0.4 * W * H && !d.pseudo)
    ) {
      const r = inter(d.rect, sr)
      if (r) bottom = Math.max(bottom, r.bottom - sr.top)
    }
  }
  for (const s of slide.querySelectorAll('svg')) {
    const b = inter(s.getBoundingClientRect(), sr)
    if (b && b.width * b.height < 0.6 * W * H && b.width > 40)
      bottom = Math.max(bottom, b.bottom - sr.top)
  }
  if (bottom < 0.55 * H)
    push(
      'warn',
      'empty-lower-half',
      `All content ends ${Math.round(bottom)} px from the top (${Math.round((bottom / H) * 100)} % of the height); the lower half is empty.`,
    )

  // a line, rule, SVG stroke or chart within a fifth of the height of a text: where a crossing
  // hides at contact-sheet size, so the review looks at the slide at full size
  const reach = 0.2 * H
  const near = (a, b) =>
    Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom) <= reach
  const lined = drawn.some(
    (d) => d.el !== slide && d.line && solid.some((t) => t.rects.some((r) => near(r, d.rect))),
  )
  return { findings: out, text: slide.innerText, lined }
}

// Runs inside the page once: the families of visible text that did not load.
function inspectFonts() {
  const generic =
    /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-\w+|emoji|math|fangsong|-apple-system|blinkmacsystemfont|inherit|initial)$/i
  const ctx = document.createElement('canvas').getContext('2d')
  const probe = 'mmmmmmmmmmlli WQ@#0123'
  const width = (f) => {
    ctx.font = `40px ${f}`
    return ctx.measureText(probe).width
  }
  const faces = new Map()
  for (const f of document.fonts) {
    const k = f.family.replace(/^["']|["']$/g, '').toLowerCase()
    faces.set(k, [...(faces.get(k) || []), f.status])
  }
  const available = (fam) =>
    generic.test(fam) ||
    (faces.has(fam.toLowerCase())
      ? faces.get(fam.toLowerCase()).includes('loaded')
      : ['monospace', 'serif', 'sans-serif'].some((g) => width(`"${fam}", ${g}`) !== width(g)))
  const used = new Map()
  document.querySelectorAll('section.slide').forEach((slide, page) => {
    const w = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode());) {
      if (!n.data.trim() || !n.parentElement || n.parentElement.closest('style,script')) continue
      const ff = getComputedStyle(n.parentElement).fontFamily
      if (!used.has(ff))
        used.set(ff, { page, text: n.data.replace(/\s+/g, ' ').trim().slice(0, 40) })
    }
  })
  const out = []
  const reported = new Set()
  for (const [ff, where] of used) {
    const first = ff
      .split(',')[0]
      .trim()
      .replace(/^["']|["']$/g, '')
    if (available(first) || reported.has(first)) continue
    reported.add(first)
    out.push({
      page: where.page,
      severity: 'warn',
      kind: 'font-missing',
      message: `The font '${first}' (used by '${where.text}') did not load; the text renders in a fallback.`,
    })
  }
  return out
}

/** The product's name: the first quoted name in the brief ('Harbor Notes'). */
export const productNameOf = (brief) => {
  const m = brief.match(/'([^']{2,40})'|"([^"]{2,40})"/)
  return m ? m[1] || m[2] : null
}

/** Render and measure a deck file (module comment). */
export async function measureDeck(browser, file, { productName = null } = {}) {
  const page = await browser.newPage({ viewport: { width: W, height: H } })
  try {
    await page
      .goto(pathToFileURL(file).href, { waitUntil: 'networkidle', timeout: 60000 })
      .catch(() => {})
    await page.evaluate(() => document.fonts.ready)
    // hit-testing must see decorations too; animations are frozen at their end state
    await page.addStyleTag({
      content:
        '*,*::before,*::after{pointer-events:auto!important;animation-duration:0s!important;animation-delay:0s!important;transition:none!important;scroll-behavior:auto!important}',
    })
    await page.waitForTimeout(500)
    const sizes = await page.evaluate(() =>
      [...document.querySelectorAll('section.slide')].map((s) => {
        const r = s.getBoundingClientRect()
        return { w: Math.round(r.width), h: Math.round(r.height) }
      }),
    )
    const findings = []
    sizes.forEach((s, page) => {
      if (Math.abs(s.w - W) > 1 || Math.abs(s.h - H) > 1)
        findings.push({
          page,
          severity: 'error',
          kind: 'slide-size',
          message: `The slide is ${s.w}×${s.h} px, not ${W}×${H}.`,
        })
    })
    findings.push(...(await page.evaluate(inspectFonts)))
    const texts = [],
      slides = [],
      lined = []
    for (let i = 0; i < sizes.length; i++) {
      const at = await page.evaluate((i) => {
        const s = document.querySelectorAll('section.slide')[i]
        window.scrollTo(0, 0)
        const r = s.getBoundingClientRect()
        window.scrollTo(r.left, r.top)
        const q = s.getBoundingClientRect()
        return { x: q.left + scrollX, y: q.top + scrollY }
      }, i)
      await page.waitForTimeout(30)
      const r = await page.evaluate(inspectSlide, {
        index: i,
        W,
        H,
        productName,
        leftover: {
          source: LEFTOVER_TEXT.source,
          flags: LEFTOVER_TEXT.flags,
          mark: { source: LEFTOVER_MARK.source, flags: LEFTOVER_MARK.flags },
        },
      })
      findings.push(...r.findings.map((f) => ({ page: i, ...f })))
      texts.push(r.text)
      if (r.lined) lined.push(i)
      slides.push(
        await page.screenshot({
          fullPage: true,
          clip: { x: Math.max(0, at.x), y: Math.max(0, at.y), width: W, height: H },
        }),
      )
    }
    findings.sort((a, b) => a.page - b.page)
    return { texts, findings, slides, lined }
  } finally {
    await page.close()
  }
}
