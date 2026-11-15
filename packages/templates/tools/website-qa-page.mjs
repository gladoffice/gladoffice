// SPDX-License-Identifier: MIT
/**
 * What the website template QA scan measures inside an exported page (docs/spec/quality.md,
 * Website template QA scan). Each export is a self-contained function for `page.evaluate`:
 * it may only use its own arguments and the page's globals.
 */
/* global TIMELINE -- the exported page's animation timeline, when it has one */

/**
 * Scrolls through the page so scroll-triggered entrances start, jumps them to their end and
 * pauses the loops, so screenshots of the page are stable.
 */
export async function settle() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const H = () => document.documentElement.scrollHeight
  for (let y = 0; y < H(); y += innerHeight * 0.7) {
    scrollTo(0, y)
    await wait(60)
  }
  scrollTo(0, H())
  await wait(300)
  scrollTo(0, 0)
  await document.fonts?.ready
  // entrances end (2.5 s at most, then jump to their end); loops stop where they are;
  // hovers wait, idle
  const finite = (a) => Number.isFinite(a.effect?.getComputedTiming().endTime)
  const t0 = performance.now()
  while (
    performance.now() - t0 < 2500 &&
    document.getAnimations().some((a) => a.playState === 'running' && finite(a))
  )
    await wait(100)
  for (const a of document.getAnimations())
    if (a.playState === 'running')
      try {
        if (finite(a)) a.finish()
        else a.pause()
      } catch {
        a.pause()
      }
  await wait(50)
}

/** hides every text (`on`), or only the texts of target `t` (`website-qa-page.mjs` `hoverTargets`) */
export function hideText([on, t]) {
  let s = document.getElementById('qa-hide-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'qa-hide-style'
    s.textContent =
      'html.qa-hide *,.qa-hide,.qa-hide *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important;caret-color:transparent!important}'
    document.head.appendChild(s)
  }
  if (t === undefined || t === null) document.documentElement.classList.toggle('qa-hide', on)
  else
    for (const n of document.querySelectorAll(`[data-qa-label~="${t}"]`))
      n.classList.toggle('qa-hide', on)
}

/** hides (`on`) or shows again every fixed and sticky box: what the page scrolls under them */
export function hidePinned(on) {
  let s = document.getElementById('qa-pin-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'qa-pin-style'
    s.textContent = '.qa-pin-hide{visibility:hidden!important}'
    document.head.appendChild(s)
  }
  for (const n of document.body.querySelectorAll('*')) {
    const p = getComputedStyle(n).position
    if (p === 'fixed' || p === 'sticky') n.classList.toggle('qa-pin-hide', on)
  }
}

/**
 * The page's layout: viewport and scroll width, and for every element (`data-el-id`, the
 * export's clones left out) whether it is drawn, its box in page px, why it is not drawn,
 * what clips or covers it; for texts their line boxes (`ink`), font size and weight and
 * computed colour; and the page's tap targets.
 */
export function layoutOf() {
  const sx = scrollX
  const sy = scrollY
  const vw = innerWidth
  const de = document.documentElement
  const page = (r) => ({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height })
  const alpha = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c)
    if (!m) return c === 'transparent' ? 0 : 1
    const p = m[1].split(/[\s,/]+/).filter(Boolean)
    return p.length > 3 ? parseFloat(p[3]) * (p[3].endsWith('%') ? 0.01 : 1) : 1
  }
  const toHex = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c)
    if (!m) return null
    const p = m[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .slice(0, 3)
      .map(Number)
    return '#' + p.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
  }
  const clones = '.al-cta-bar,.al-acc,.al-menu'
  const textNodes = (el) => {
    const out = []
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode())
      if (/** @type {Text} */ (n).data.trim()) out.push(n)
    return out
  }
  const lineBoxes = (nodes) => {
    const out = []
    for (const n of nodes) {
      const r = document.createRange()
      r.selectNodeContents(n)
      for (const b of r.getClientRects())
        if (b.width > 0.5 && b.height > 0.5 && out.length < 80) out.push(page(b))
    }
    return out
  }
  /** the colour a text is drawn in, and whether that colour alone draws it (`plain`) */
  const colourOf = (n) => {
    const cs = getComputedStyle(n)
    let op = 1
    for (let a = n; a && a !== de; a = a.parentElement) {
      const s = getComputedStyle(a)
      op *= parseFloat(s.opacity)
      if (s.mixBlendMode !== 'normal' || s.filter !== 'none') op = -1
      if (op < 0) break
    }
    const fill = cs.webkitTextFillColor
    const plain =
      op > 0.99 &&
      alpha(cs.color) > 0.99 &&
      cs.backgroundClip !== 'text' &&
      cs.webkitBackgroundClip !== 'text' &&
      (!fill || fill === cs.color)
    return { hex: toHex(cs.color), plain }
  }
  const cut = (a, b) => {
    const x = Math.max(a.x, b.x)
    const y = Math.max(a.y, b.y)
    return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y }
  }
  /** the box an element's clipping ancestors leave it (scroll containers count as open) */
  const clipOf = (el) => {
    let box = { x: -1e9, y: -1e9, w: 2e9, h: 2e9 }
    // what is drawn on screen: swipe rows clip too
    let paint = box
    let by = null
    let scroller = false
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n)
      // a swipe row: what runs past it is a swipe away; what clips the row clips it too,
      // but only top and bottom
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') scroller = true
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible' && cs.clipPath === 'none')
        continue
      const r = page(n.getBoundingClientRect())
      paint = cut(paint, r)
      if (scroller) Object.assign(r, { x: -1e9, w: 2e9 })
      const nb = cut(box, r)
      if (nb.w < box.w || nb.h < box.h)
        by =
          n.getAttribute('data-el-id') ??
          n.className?.toString().split(' ')[0] ??
          n.tagName.toLowerCase()
      box = nb
    }
    return { box, by, scroller, paint }
  }
  const shownShare = (rs, clip, swipe) => {
    let a = 0
    let s = 0
    const [l, rr] = swipe ? [-1e9, 1e9] : [sx, sx + vw]
    for (const r of rs) {
      a += r.w * r.h
      const w = Math.min(r.x + r.w, clip.x + clip.w, rr) - Math.max(r.x, clip.x, l)
      const h = Math.min(r.y + r.h, clip.y + clip.h) - Math.max(r.y, clip.y)
      if (w > 0 && h > 0) s += w * h
    }
    return a ? s / a : 0
  }
  const whyHidden = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n)
      const name =
        n.getAttribute('data-el-id') ??
        n.className?.toString().split(' ')[0] ??
        n.tagName.toLowerCase()
      if (cs.display === 'none') return `display none on ${name}`
      if (cs.visibility === 'hidden') return `visibility hidden on ${name}`
      if (parseFloat(cs.opacity) < 0.05) return `opacity ${cs.opacity} on ${name}`
      if (cs.contentVisibility === 'hidden') return `content-visibility hidden on ${name}`
    }
    return 'not drawn'
  }
  /** inside a fixed or sticky box: it moves with the window, not with the page */
  const pinned = (n) => {
    for (let a = n; a && a !== document.body; a = a.parentElement) {
      const p = getComputedStyle(a).position
      if (p === 'fixed' || p === 'sticky') return true
    }
    return false
  }
  // the glyphs' ink: a line box spans the font's ascent and descent, the letters less (a
  // display numeral's line box runs past a tight box its digits fit in)
  const measure = /** @type {CanvasRenderingContext2D} */ (
    document.createElement('canvas').getContext('2d')
  )
  const glyphBoxes = (nodes) => {
    const out = []
    for (const n of nodes) {
      const cs = getComputedStyle(/** @type {Element} */ (n.parentElement))
      const r = document.createRange()
      r.selectNodeContents(n)
      const rects = [...r.getClientRects()].filter((b) => b.width > 0.5 && b.height > 0.5)
      measure.font = cs.font || `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      const t = cs.textTransform === 'uppercase' ? n.data.toUpperCase() : n.data
      const m = measure.measureText(t.trim())
      const fa = m.fontBoundingBoxAscent
      const fd = m.fontBoundingBoxDescent
      const ok = cs.writingMode.startsWith('horizontal') && Number.isFinite(fa) && fa + fd > 0
      for (const b of rects) {
        if (out.length >= 80) break
        const box = page(b)
        // a line box of the measured font: its baseline is the ascent below its top
        if (ok && Math.abs(b.height - (fa + fd)) <= 0.25 * b.height) {
          const base = box.y + fa
          const y = base - m.actualBoundingBoxAscent
          box.h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
          box.y = y
        }
        out.push(box)
      }
    }
    return out
  }
  /**
   * @typedef {{ x: number, y: number, w: number, h: number }} Box
   * @typedef {Box & { id: string | null, type: string | null, vis: boolean, link: boolean,
   *   pinned?: boolean, why?: string, inScroller?: boolean, text?: string, ink?: Box[],
   *   fontSize?: number, weight?: number, colour?: { hex: string | null, plain: boolean },
   *   inkShown?: number, drawn?: number, clippedBy?: string | null, covered?: number,
   *   coveredBy?: string | null }} ElementRecord
   */
  /** @type {ElementRecord[]} */
  const els = []
  /** @type {Element[]} */
  const nodes = []
  for (const el of document.querySelectorAll('[data-el-id]')) {
    if (el.closest(clones)) continue
    const type = el.getAttribute('data-el-type')
    const vis = el.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
      contentVisibilityAuto: true,
    })
    /** @type {ElementRecord} */
    const rec = {
      id: el.getAttribute('data-el-id'),
      type,
      ...page(el.getBoundingClientRect()),
      vis,
      link: el.matches('a[href]') || !!el.closest('a[href]'),
    }
    if (pinned(el)) rec.pinned = true
    if (!vis) rec.why = whyHidden(el)
    const clip = clipOf(el)
    if (clip.scroller) rec.inScroller = true
    if (type === 'text') {
      const tn = textNodes(el)
      rec.text = tn
        .map((n) => /** @type {Text} */ (n).data)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)
      rec.ink = lineBoxes(tn)
      let fs = 1e9
      let wt = 400
      for (const n of tn) {
        const cs = getComputedStyle(/** @type {Element} */ (n.parentElement))
        if (parseFloat(cs.fontSize) < fs) {
          fs = parseFloat(cs.fontSize)
          wt = parseFloat(cs.fontWeight)
        }
      }
      rec.fontSize = fs < 1e9 ? fs : 0
      rec.weight = wt
      if (tn[0]) rec.colour = colourOf(tn[0].parentElement)
      if (rec.ink.length) {
        rec.inkShown = Math.round(shownShare(rec.ink, clip.box, clip.scroller) * 100) / 100
        // on screen as the page opens (a swipe row's later cards are not)
        rec.drawn = Math.round(shownShare(rec.ink, clip.paint, false) * 100) / 100
        // clipped: its letters' ink runs past a clipping box by more than 3 px
        const b = glyphBoxes(tn).reduce(
          (a, r) => [
            Math.min(a[0], r.x),
            Math.min(a[1], r.y),
            Math.max(a[2], r.x + r.w),
            Math.max(a[3], r.y + r.h),
          ],
          [1e9, 1e9, -1e9, -1e9],
        )
        const c = clip.box
        if (b[0] < c.x - 3 || b[1] < c.y - 3 || b[2] > c.x + c.w + 3 || b[3] > c.y + c.h + 3)
          rec.clippedBy = clip.by
      } else if (rec.text) rec.inkShown = 0
    } else if (vis)
      rec.inkShown = Math.round(shownShare([rec], clip.box, clip.scroller) * 100) / 100
    if (!vis || rec.inkShown === 0) rec.clippedBy ??= clip.by
    els.push(rec)
    nodes.push(el)
  }
  // covered: what is drawn on top of a text's letters or a picture (not counting things fixed
  // to the viewport, which cover everything once). An element in a fixed or sticky box is
  // checked where it is drawn now, without scrolling: its page position holds at this scroll
  // only.
  const paints = (n) => {
    if (n.matches('img,svg,video,canvas,picture') || n.closest('svg')) return true
    const cs = getComputedStyle(n)
    if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false
    if (alpha(cs.backgroundColor) > 0.1 || cs.backgroundImage !== 'none') return true
    for (const c of n.childNodes) if (c.nodeType === 3 && c.data.trim()) return true
    return false
  }
  const vh = innerHeight
  for (let i = 0; i < els.length; i++) {
    const e = els[i]
    // a swipe row's cards are clipped by the row, not covered
    if (!e.vis || (e.type !== 'text' && e.type !== 'image') || e.w < 2 || e.h < 2 || e.inScroller)
      continue
    const el = nodes[i]
    const pts =
      e.type === 'text'
        ? (e.ink ?? []).slice(0, 4).map((r) => [r.x + r.w / 2, r.y + r.h / 2])
        : [
            [e.x + e.w / 2, e.y + e.h / 2],
            [e.x + e.w * 0.25, e.y + e.h * 0.25],
            [e.x + e.w * 0.75, e.y + e.h * 0.75],
          ]
    let hit = 0
    let n = 0
    let by = null
    for (const [px, py] of pts) {
      if (px < 0 || px > vw) continue
      if (e.pinned) scrollTo(sx, sy)
      else scrollTo(0, Math.max(0, py - vh / 2))
      const x = px - scrollX
      const y = py - scrollY
      if (y < 0 || y > vh) continue
      n++
      for (const h of document.elementsFromPoint(x, y)) {
        if (h === el || el.contains(h) || h.contains(el)) break
        if (h.closest(clones) || !paints(h) || (!e.pinned && pinned(h))) continue
        hit++
        by =
          h.getAttribute('data-el-id') ??
          h.closest('[data-el-id]')?.getAttribute('data-el-id') ??
          h.tagName.toLowerCase()
        break
      }
    }
    if (n && hit) {
      e.covered = Math.round((hit / n) * 100) / 100
      e.coveredBy = by
    }
  }
  scrollTo(sx, sy)
  // tap targets: links and buttons; a link inside a line of other text is exempt (WCAG 2.5.8)
  const targets = []
  for (const t of document.querySelectorAll('a[href],button,summary,[role=button]')) {
    if (t.closest('.al-acc')) continue
    const vis = t.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    const r = page(t.getBoundingClientRect())
    // a hit area wider than the box (the export's phone `::after`, flow.ts) counts as the target
    const hit = getComputedStyle(t, '::after')
    if (hit.content !== 'none' && hit.position === 'absolute' && hit.pointerEvents !== 'none') {
      r.w = Math.max(r.w, parseFloat(hit.width) || 0)
      r.h = Math.max(r.h, parseFloat(hit.height) || 0)
    }
    const inline = [...(t.parentElement?.childNodes ?? [])].some(
      (c) => c !== t && c.nodeType === 3 && /** @type {Text} */ (c).data.trim(),
    )
    targets.push({
      id:
        t.getAttribute('data-el-id') ??
        t.closest('[data-el-id]')?.getAttribute('data-el-id') ??
        t.tagName.toLowerCase(),
      vis,
      inline,
      ...r,
      text:
        (t.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) ||
        t.getAttribute('aria-label') ||
        '',
    })
  }
  // the fixed and sticky boxes, outermost, where they are drawn at this scroll
  const pins = []
  for (const n of document.body.querySelectorAll('*')) {
    const p = getComputedStyle(n).position
    if ((p !== 'fixed' && p !== 'sticky') || pinned(n.parentElement)) continue
    const r = page(n.getBoundingClientRect())
    if (r.w >= 2 && r.h >= 2) pins.push(r)
  }
  return {
    vw,
    pins,
    dir: getComputedStyle(document.querySelector('.al-page') ?? document.body).direction,
    sw: Math.max(de.scrollWidth, document.body.scrollWidth),
    height: Math.max(de.scrollHeight, document.body.scrollHeight),
    els,
    targets,
  }
}

/**
 * The links and buttons to hover, each tagged `data-qa-t` and its texts `data-qa-label`:
 * its own texts, or for a shape with a link the texts drawn on it. Returns their facts and a
 * point to hover that is on the target itself (a shape's edge, not its label).
 */
export function hoverTargets() {
  const out = []
  const toHex = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c)
    if (!m) return null
    const p = m[1].split(/[\s,/]+/).filter(Boolean)
    return (
      '#' +
      p
        .slice(0, 3)
        .map((v) => Math.round(Number(v)).toString(16).padStart(2, '0'))
        .join('')
    )
  }
  const texts = [...document.querySelectorAll('[data-el-type="text"]')].filter(
    (t) => !t.closest('.al-cta-bar,.al-acc'),
  )
  let i = 0
  for (const t of document.querySelectorAll('a[href],button,summary,[role=button]')) {
    if (t.closest('.al-acc')) continue
    if (!t.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const r = t.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) continue
    let labels =
      t.matches('[data-el-type="text"]') || t.querySelector('[data-el-type="text"]') ? [t] : []
    if (!labels.length && (t.textContent ?? '').trim()) labels = [t]
    if (!labels.length) {
      // the texts drawn on this shape: most of their box inside it
      labels = texts.filter((x) => {
        if (t.contains(x)) return false
        const b = x.getBoundingClientRect()
        const w = Math.min(b.right, r.right) - Math.max(b.left, r.left)
        const h = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top)
        return w > 0 && h > 0 && w * h > 0.6 * b.width * b.height
      })
      // its label is a link of its own: hovered as that link
      if (labels.some((l) => l.matches('a[href]') || l.closest('a[href]'))) continue
    }
    const tn = labels[0]
      ? [...labels[0].querySelectorAll('*'), labels[0]].find((n) =>
          [...n.childNodes].some((c) => c.nodeType === 3 && /** @type {Text} */ (c).data.trim()),
        )
      : null
    const cs = tn ? getComputedStyle(tn) : null
    t.setAttribute('data-qa-t', String(i))
    for (const l of labels)
      l.setAttribute('data-qa-label', `${l.getAttribute('data-qa-label') ?? ''} ${i}`.trim())
    const text =
      labels
        .map((l) => l.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40) ||
      t.getAttribute('aria-label') ||
      ''
    out.push({
      i,
      id:
        t.getAttribute('data-el-id') ??
        t.closest('[data-el-id]')?.getAttribute('data-el-id') ??
        t.tagName.toLowerCase(),
      text,
      labelled: labels.length > 0 && labels[0] !== t,
      fontSize: cs ? parseFloat(cs.fontSize) : 0,
      weight: cs ? parseFloat(cs.fontWeight) : 400,
      // the same link in either scheme (its colours aside)
      same: [
        t.tagName,
        t.getAttribute('href') ?? '',
        text,
        Math.round(r.width),
        Math.round(r.height),
      ].join('|'),
      sig: [
        t.tagName,
        t.getAttribute('href') ?? '',
        text,
        Math.round(r.width),
        Math.round(r.height),
        cs?.color,
        cs?.fontSize,
        getComputedStyle(t).backgroundColor,
      ].join('|'),
      colour: cs ? toHex(cs.color) : null,
    })
    i++
  }
  return out
}

/**
 * Target `i` brought to the middle of the viewport: the box to screenshot (the target and its
 * texts, viewport px), its texts' line boxes relative to that box, the point to hover, and a
 * snapshot of the styles a hover changes.
 */
export function targetBox(i) {
  const t = /** @type {HTMLElement} */ (document.querySelector(`[data-qa-t="${i}"]`))
  t.scrollIntoView({ block: 'center', inline: 'nearest' })
  const labels = [...document.querySelectorAll(`[data-qa-label~="${i}"]`)]
  const rects = [t.getBoundingClientRect(), ...labels.map((l) => l.getBoundingClientRect())]
  const pad = 12
  const x0 = Math.max(0, Math.min(...rects.map((r) => r.left)) - pad)
  const y0 = Math.max(0, Math.min(...rects.map((r) => r.top)) - pad)
  const x1 = Math.min(innerWidth, Math.max(...rects.map((r) => r.right)) + pad)
  const y1 = Math.min(innerHeight, Math.max(...rects.map((r) => r.bottom)) + pad)
  const lines = []
  // a target wholly outside the window (a menu link moved off screen) has nothing to shoot
  if (x1 - x0 < 1 || y1 - y0 < 1) return { clip: null, lines, point: null }
  for (const l of labels) {
    const w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!(/** @type {Text} */ (n).data.trim())) continue
      const r = document.createRange()
      r.selectNodeContents(n)
      for (const b of r.getClientRects())
        if (b.width > 0.5 && b.height > 0.5)
          lines.push({ x: b.left - x0, y: b.top - y0, w: b.width, h: b.height })
    }
  }
  // a point on the target and not on its label (a shape's edge), else its middle
  const tr = rects[0]
  const on = (x, y) => {
    const h = document.elementFromPoint(x, y)
    return h && (h === t || t.contains(h))
  }
  const cands = [
    [tr.left + tr.width / 2, tr.top + tr.height / 2],
    [tr.left + 4, tr.top + tr.height / 2],
    [tr.right - 4, tr.top + tr.height / 2],
    [tr.left + tr.width / 2, tr.top + 4],
    [tr.left + 4, tr.top + 4],
  ]
  const point = cands.find(([x, y]) => on(x, y)) ?? cands[0]
  return {
    clip: { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) },
    lines,
    point,
  }
}

/** the styles a hover or focus changes, on the target and on its texts */
export function styleOf(i) {
  const t = /** @type {HTMLElement} */ (document.querySelector(`[data-qa-t="${i}"]`))
  const labels = [...document.querySelectorAll(`[data-qa-label~="${i}"]`)].filter((l) => l !== t)
  const snap = (n) => {
    const cs = getComputedStyle(n)
    const part = (name) => {
      const p = n.querySelector(`[data-motion-part="${name}"]`)
      if (!p) return ''
      const s = getComputedStyle(p)
      return [s.clipPath, s.opacity, s.backgroundSize, s.backgroundPosition, s.transform].join(' ')
    }
    const txt = [...n.querySelectorAll('*'), n].find((c) =>
      [...c.childNodes].some((x) => x.nodeType === 3 && x.data.trim()),
    )
    const tcs = txt ? getComputedStyle(txt) : cs
    return {
      color: tcs.color,
      backgroundColor: cs.backgroundColor,
      backgroundImage: cs.backgroundImage.slice(0, 120),
      textDecorationLine: tcs.textDecorationLine,
      borderBottom: cs.borderBottomWidth + ' ' + cs.borderBottomColor,
      transform: cs.transform,
      translate: cs.translate,
      scale: cs.scale,
      rotate: cs.rotate,
      boxShadow: cs.boxShadow,
      filter: cs.filter,
      outline:
        cs.outlineStyle === 'none'
          ? 'none'
          : `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
      fillPart: part('hover-fill'),
      markPart: part('mark'),
    }
  }
  const txt = labels[0] ?? t
  const tn = [...txt.querySelectorAll('*'), txt].find((c) =>
    [...c.childNodes].some((x) => x.nodeType === 3 && /** @type {Text} */ (x).data.trim()),
  )
  const m = tn ? /rgba?\(([^)]+)\)/.exec(getComputedStyle(tn).color) : null
  const p = m ? m[1].split(/[\s,/]+/).filter(Boolean) : null
  return {
    snaps: [t, ...labels].map(snap),
    colour: p
      ? '#' +
        p
          .slice(0, 3)
          .map((v) => Math.round(Number(v)).toString(16).padStart(2, '0'))
          .join('')
      : null,
    rect: (() => {
      const r = t.getBoundingClientRect()
      return { x: r.left, y: r.top, w: r.width, h: r.height }
    })(),
  }
}

/**
 * In the hover or focus state of target `i`: what is drawn over its texts' letters
 * (`elementsFromPoint`, things the target's own texts sit in left out), and the texts outside
 * the target its box newly runs into (`before` its box at rest).
 */
export function stateCheck([i, before]) {
  const t = /** @type {HTMLElement} */ (document.querySelector(`[data-qa-t="${i}"]`))
  const labels = [...document.querySelectorAll(`[data-qa-label~="${i}"]`)]
  const alpha = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c)
    if (!m) return c === 'transparent' ? 0 : 1
    const p = m[1].split(/[\s,/]+/).filter(Boolean)
    return p.length > 3 ? parseFloat(p[3]) : 1
  }
  const paints = (n) => {
    if (n.matches('img,svg,video,canvas,picture') || n.closest('svg')) return true
    const cs = getComputedStyle(n)
    if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false
    return alpha(cs.backgroundColor) > 0.1 || cs.backgroundImage !== 'none'
  }
  let cover = null
  let pts = 0
  let hits = 0
  for (const l of labels) {
    const w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!(/** @type {Text} */ (n).data.trim())) continue
      const r = document.createRange()
      r.selectNodeContents(n)
      for (const b of [...r.getClientRects()].slice(0, 3)) {
        const own = /** @type {Element} */ (n.parentElement)
        for (const fx of [0.25, 0.5, 0.75]) {
          pts++
          for (const h of document.elementsFromPoint(b.left + b.width * fx, b.top + b.height / 2)) {
            if (h === own || own.contains(h) || h.contains(own)) break
            if (!paints(h)) continue
            hits++
            cover = h.getAttribute('data-motion-part')
              ? `${h.closest('[data-el-id]')?.getAttribute('data-el-id')} part ${h.getAttribute('data-motion-part')}`
              : (h.getAttribute('data-el-id') ??
                h.closest('[data-el-id]')?.getAttribute('data-el-id') ??
                h.tagName.toLowerCase())
            break
          }
        }
      }
    }
  }
  const r = t.getBoundingClientRect()
  const hit = (a, b) =>
    Math.min(a.x + a.w, b.right) - Math.max(a.x, b.left) > 1 &&
    Math.min(a.y + a.h, b.bottom) - Math.max(a.y, b.top) > 1
  const now = { x: r.left, y: r.top, w: r.width, h: r.height }
  const bumps = []
  for (const x of document.querySelectorAll('[data-el-type="text"]')) {
    if (
      labels.includes(x) ||
      t.contains(x) ||
      x.contains(t) ||
      x.closest('.al-cta-bar,.al-acc,.al-menu')
    )
      continue
    if (!x.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const b = x.getBoundingClientRect()
    if (hit(now, b) && !hit(before, b)) bumps.push(x.getAttribute('data-el-id'))
  }
  return { cover: pts && hits / pts > 0.3 ? cover : null, bumps: bumps.slice(0, 5) }
}

/** a viewport point on no link or button, where the pointer rests between hovers */
export function restPoint() {
  const cands = []
  for (let y = 0.5; y < 1; y += 0.1)
    for (let x = 0.02; x < 1; x += 0.24)
      cands.push([Math.round(innerWidth * x), Math.round(innerHeight * y)])
  for (const [x, y] of cands) {
    const h = document.elementFromPoint(x, y)
    if (h && !h.closest('a[href],button,summary,[role=button],[data-qa-t]')) return [x, y]
  }
  return [1, innerHeight - 1]
}

/**
 * The page's structure findings (docs/spec/quality.md, Website template QA scan, Structure):
 * `svg-simple-shape`, `link-smaller-than-button`, `hover-off-link`, `nested-interactive`. The
 * page's links are marked `data-qa-l` for `linkState`; their count is returned.
 */
export function structureOf() {
  const out = []
  const LINK = 'a[href],[data-href]'
  const box = (n) => {
    const r = n.getBoundingClientRect()
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }
  }
  const area = (b) => Math.max(0, b.w) * Math.max(0, b.h)
  const overlap = (a, b) =>
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const idOf = (n) => n.closest('[data-el-id]')?.getAttribute('data-el-id') ?? null
  const shown = (n) => {
    const r = n.getBoundingClientRect()
    return r.width > 1 && r.height > 1 && n.checkVisibility({ visibilityProperty: true })
  }
  const nodesOf = (id) =>
    [...document.querySelectorAll('[data-el-id]')].filter(
      (n) => n.getAttribute('data-el-id') === id,
    )
  const T = (typeof TIMELINE === 'object' && TIMELINE) || {}
  const steps = [
    ...(T.auto || []),
    ...(T.clicks || []).flat(),
    ...(T.loops || []),
    ...(T.hover || []),
    ...(T.scroll || []),
    ...(T.scrub || []),
  ]
  // what an effect draws on (a stroke drawn on, an outline morphing) keeps its SVG
  const drawing = new Set(
    steps
      .filter((s) => s.gl || (s.parts || []).some((p) => p.part !== 'hover-fill'))
      .map((s) => s.id),
  )

  // an SVG that draws only what CSS draws
  const simple = (s) => {
    const tag = s.tagName.toLowerCase()
    if (tag === 'rect' || tag === 'circle' || tag === 'ellipse' || tag === 'line') return tag
    if (tag !== 'path') return null
    const letters = (s.getAttribute('d') || '').replace(/[^a-z]/gi, '').toUpperCase()
    if (/^M[HVZ]{1,4}$/.test(letters) && letters.length >= 4) return 'rect'
    const nums = (s.getAttribute('d') || '').match(/-?[\d.]+(?:e-?\d+)?/gi)?.map(Number) ?? []
    // a level or upright line (a slanted one needs SVG)
    if (
      /^M(H|V)$/.test(letters) ||
      (letters === 'ML' && (nums[0] === nums[2] || nums[1] === nums[3]))
    )
      return 'line'
    if (letters === 'MHQVQHQVQZ') return 'rounded-rect'
    if (letters === 'MHAHAZ' || letters === 'MAVAZ') return 'pill'
    // arcs of one radius only (a crescent's two radii need SVG)
    const arcs = [...(s.getAttribute('d') || '').matchAll(/A\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/gi)].map(
      (m) => `${m[1]},${m[2]}`,
    )
    if (/^MA{1,2}Z$/.test(letters) && new Set(arcs).size === 1) return 'circle'
    return null
  }
  const seenSvg = new Set()
  for (const svg of document.querySelectorAll('[data-el-id] svg')) {
    const id = idOf(svg)
    if (!id || drawing.has(id) || seenSvg.has(id) || svg.closest('[data-motion-part],.gc-scheme'))
      continue
    if (svg.querySelector('image,marker,mask,pattern,[data-drawn],[data-bevel]')) continue
    const drawn = [
      ...svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon'),
    ].filter((n) => !n.closest('defs,mask,clipPath,pattern,marker,filter'))
    if (drawn.length !== 1) continue
    const s = drawn[0]
    const dash = s.getAttribute('stroke-dasharray')
    if ((dash && dash !== 'none') || getComputedStyle(s).strokeDasharray !== 'none') continue
    const kind = simple(s)
    if (!kind || !shown(svg)) continue
    seenSvg.add(id)
    out.push({ kind: 'svg-simple-shape', id, shape: kind, box: box(svg) })
  }

  // links
  // element links, and links on a run of text (`a[data-run]` inside a text)
  const links = [...document.querySelectorAll(LINK)].filter(
    (l) =>
      (l.getAttribute('data-el-id') || l.hasAttribute('data-run')) &&
      !l.closest('.al-cta-bar,.al-menu,.al-acc') &&
      shown(l),
  )
  const paints = (n) => {
    const c = getComputedStyle(n)
    return (
      !/rgba?\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor) ||
      c.backgroundImage !== 'none' ||
      c.boxShadow !== 'none' ||
      !!n.querySelector(':scope > div > svg, :scope > svg')
    )
  }
  /** the links in `n`, itself included */
  const linksIn = (n) => [...(n.matches(LINK) ? [n] : []), ...n.querySelectorAll(LINK)]
  /** where the links in `n` lead */
  const places = (n) => new Set(linksIn(n).map((a) => a.href ?? a.getAttribute('data-href')))
  /** the width of the page (an app screen's artboard, else the window) */
  const pageW = (n) =>
    n.closest('[data-artboard-page]')?.getBoundingClientRect().width || innerWidth
  links.forEach((l, i) => {
    l.setAttribute('data-qa-l', String(i))
    if (!l.getAttribute('data-el-id')) return
    const id = l.getAttribute('data-el-id')
    const lb = box(l)
    const cx = lb.x + lb.w / 2
    const cy = lb.y + lb.h / 2
    const inside = (b) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h
    // the button drawn around it: its parent element painted, or a shape covering that parent
    const p = l.parentElement?.closest('[data-el-id]')
    if (!p) return
    const pb = box(p)
    let v = null
    if (paints(p) && !p.matches('[data-artboard-page]')) v = pb
    else
      for (const s of p.querySelectorAll('[data-el-id]')) {
        if (s === l || s.contains(l) || l.contains(s) || !paints(s) || !shown(s)) continue
        const sb = box(s)
        if (inside(sb) && area(sb) >= 0.8 * area(pb)) {
          v = sb
          break
        }
      }
    // a button's size, not a section's or a card's; a bar holding other links (a tab bar, a
    // header) or as wide as the page is no link's button
    const bar =
      linksIn(p).some((o) => o !== l && !l.contains(o) && !o.contains(l)) || v?.w >= 0.9 * pageW(p)
    if (v && !bar && inside(v) && v.h <= 140 && v.w <= 720 && area(lb) < 0.6 * area(v))
      out.push({
        kind: 'link-smaller-than-button',
        id,
        share: Math.round((area(lb) / area(v)) * 100) / 100,
        box: v,
      })
  })

  // hover effects listen on the link and move nothing outside it
  const seenHover = new Set()
  for (const s of T.hover || []) {
    const moved = [
      ...nodesOf(s.id),
      ...document.querySelectorAll(`[data-for="${CSS.escape(s.id)}"]`),
    ].filter((m) => !m.closest('.al-cta-bar,.al-menu,.al-acc'))
    for (const bid of s.on || [s.id])
      for (const n of nodesOf(bid)) {
        if (n.closest('.al-cta-bar,.al-menu,.al-acc') || !shown(n)) continue
        const link = n.closest(LINK) ?? n.closest('[data-gl-card]')?.querySelector('.gl-stretch')
        let why = null
        if (link) {
          // a card's stretched link answers for the whole card
          const scope = /** @type {Element} */ (
            link.classList.contains('gl-stretch') ? link.closest('[data-gl-card]') : link
          )
          // a row or card moved as a whole by its one link's hover is fine, and so is a part
          // of a frame with one destination whose hover the export moved onto that link
          const frame = (m) => {
            let a = m.parentElement
            while (a && !a.contains(link)) a = a.parentElement
            return a && a !== document.body && !a.matches('[data-artboard-page]') ? a : null
          }
          const own = (m) =>
            (m.contains(link) && places(m).size === 1) ||
            (link.getAttribute('data-el-id') !== s.id &&
              places(frame(m) ?? document.body).size === 1)
          // a press (pointer down only) may press the box holding its link (a row, a button)
          const press = s.effect === 'tap-press'
          if (moved.some((m) => !scope.contains(m) && !own(m) && !(press && m.contains(link))))
            why = 'moves-outside-link'
        } else {
          const nb = box(n)
          const near = links.find((l) => {
            const lb = box(l)
            const o = overlap(nb, lb)
            return n.contains(l) || o >= 0.5 * area(nb) || o >= 0.5 * area(lb)
          })
          if (near) why = 'not-on-link'
        }
        const key = `${s.id}|${bid}|${why}`
        if (why && !seenHover.has(key)) {
          seenHover.add(key)
          out.push({
            kind: 'hover-off-link',
            id: s.id,
            on: bid,
            effect: s.effect,
            why,
            box: box(n),
          })
        }
      }
  }

  // a section's ground picture that fades with the scroll with nothing painted behind it
  const painted = (n) => {
    const c = getComputedStyle(n)
    return (
      !/rgba?\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor) || c.backgroundImage !== 'none'
    )
  }
  const fadeIds = new Set(
    [...(T.scroll || []), ...(T.scrub || [])]
      .filter((s) => (s.kf || []).some((f) => f.opacity !== undefined && f.opacity < 1))
      .map((s) => s.id),
  )
  for (const id of fadeIds)
    for (const n of nodesOf(id)) {
      if (n.getAttribute('data-el-type') !== 'image' || !shown(n)) continue
      const p = n.parentElement?.closest('[data-el-id]')
      if (!p) continue
      const nb = box(n)
      const pb = box(p)
      // a section's ground: as wide as the window, nearly
      if (overlap(nb, pb) < 0.95 * area(pb) || pb.w < 0.9 * innerWidth) continue
      // a ground drawn behind it in the same section (a shape covering the section) is enough
      const before = []
      for (let x = n.previousElementSibling; x; x = x.previousElementSibling) before.push(x)
      const grounded = before.some((x) => {
        const xb = box(x)
        return (
          overlap(xb, pb) >= 0.95 * area(pb) &&
          (painted(x) ||
            [...x.querySelectorAll('*')].some((d) => d.tagName === 'svg' || painted(d)))
        )
      })
      if (grounded) continue
      let a = /** @type {Element | null} */ (p)
      while (a && a !== document.body && !painted(a)) a = a.parentElement
      if (
        !a ||
        a === document.body ||
        a.matches('.artboard-frame,.artboard-scale,[data-artboard-page]') ||
        a === document.documentElement
      )
        out.push({ kind: 'fade-reveals-page', id, box: pb })
    }

  // buttons: the label centred in its button; a button with no link yet (counted, not a problem)
  const textBox = (t) => {
    const r = document.createRange()
    r.selectNodeContents(t)
    const rs = [...r.getClientRects()].filter((q) => q.width > 0 && q.height > 0)
    if (!rs.length) return null
    const x = Math.min(...rs.map((q) => q.left))
    const y = Math.min(...rs.map((q) => q.top))
    return {
      x: x + scrollX,
      y: y + scrollY,
      w: Math.max(...rs.map((q) => q.right)) - x,
      h: Math.max(...rs.map((q) => q.bottom)) - y,
    }
  }
  for (const b of document.querySelectorAll('a[href][data-el-id],button[data-el-id]')) {
    if (b.closest('.al-cta-bar,.al-menu,.al-acc') || !shown(b)) continue
    const id = b.getAttribute('data-el-id')
    if (b.tagName === 'BUTTON')
      out.push({
        kind: 'button-without-link',
        id,
        text: b.textContent.trim().slice(0, 60),
        box: box(b),
      })
    const bb = box(b)
    if (bb.h > 160 || !paints(b)) continue
    const texts = [...b.querySelectorAll('[data-el-type="text"]')].filter(shown)
    if (texts.length !== 1) continue
    const tb = textBox(texts[0])
    if (!tb) continue
    const dy = tb.y + tb.h / 2 - (bb.y + bb.h / 2)
    const centred =
      getComputedStyle(texts[0].querySelector('[style*="text-align"]') ?? texts[0]).textAlign ===
      'center'
    const dx = centred ? tb.x + tb.w / 2 - (bb.x + bb.w / 2) : 0
    if (Math.abs(dy) > 3 || Math.abs(dx) > 3)
      out.push({
        kind: 'button-label-off-centre',
        id,
        dy: Math.round(dy),
        dx: Math.round(dx),
        box: bb,
      })
  }

  // a card (a frame of a picture and texts, a card's size) whose links all lead to one place
  // that answers on less than 60 % of it
  // a button: a link painted, holding its painted plate, or set alone on a button-sized plate
  const button = (a) => {
    if (paints(a)) return true
    const ab = box(a)
    const plate = (n) => {
      const nb = box(n)
      return (
        paints(n) &&
        nb.h <= 140 &&
        nb.w <= 720 &&
        overlap(nb, ab) >= 0.8 * Math.min(area(nb), area(ab))
      )
    }
    if ([...a.querySelectorAll('[data-el-id]')].some(plate)) return true
    const p = a.parentElement?.closest('[data-el-id]')
    return !!p && plate(p) && linksIn(p).length === 1
  }
  const pictured = (g) =>
    [...g.querySelectorAll('[data-el-type="image"]')].some((p) => shown(p) && box(p).h >= 80)
  /** a frame of a card's size with a picture and texts whose text links all lead to one place */
  const card = (c) => {
    if (c.closest(LINK) || c.closest('.al-cta-bar,.al-menu,.al-acc') || !shown(c)) return null
    const cb = box(c)
    if (cb.w > 720 || cb.h > 900 || cb.w < 80 || cb.h < 80) return null
    if (!pictured(c) || !c.querySelector('[data-el-type="text"]')) return null
    // buttons left out: a section with only a call to action is no card
    const dest = [...c.querySelectorAll('a[href]')].filter(
      (a) => !a.hasAttribute('data-run') && shown(a) && !button(a),
    )
    if (!dest.length || new Set(dest.map((a) => a.href)).size !== 1) return null
    // a frame holding several cards (each with its picture and link) is a collection
    if (c.querySelector('[data-gl-card]')) return null
    const both = (g) => pictured(g) && !!g.querySelector('a[href]')
    const groups = [...c.querySelectorAll('[data-el-type="group"]')].filter(both)
    const least = groups.filter((g) => !groups.some((o) => o !== g && g.contains(o)))
    if (least.length > 1) return null
    return dest
  }
  for (const c of document.querySelectorAll('[data-el-type="group"]')) {
    const dest = card(c)
    if (!dest) continue
    // only the outermost such frame
    const outer = c.parentElement?.closest('[data-el-type="group"]')
    if (outer && card(outer)) continue
    const cb = box(c)
    c.scrollIntoView({ block: 'center' })
    const href = dest[0].href
    let hit = 0
    let all = 0
    const r = c.getBoundingClientRect()
    for (let i = 0; i < 10; i++)
      for (let j = 0; j < 10; j++) {
        const x = r.left + ((i + 0.5) * r.width) / 10
        const y = r.top + ((j + 0.5) * r.height) / 10
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
        all++
        const a = document.elementFromPoint(x, y)?.closest('a[href]')
        if (a && /** @type {HTMLAnchorElement} */ (a).href === href) hit++
      }
    if (all && hit / all < 0.6)
      out.push({
        kind: 'card-partly-linked',
        id: idOf(c),
        share: Math.round((hit / all) * 100) / 100,
        box: cb,
      })
  }
  scrollTo(0, 0)

  // interactive elements inside interactive elements
  const INTERACTIVE =
    'a[href],button,[role=link],[role=button],summary,[tabindex]:not([tabindex="-1"])'
  for (const n of document.querySelectorAll(INTERACTIVE)) {
    const outer = n.parentElement?.closest(INTERACTIVE)
    if (!outer || (outer.tagName === 'SUMMARY' && n.tagName === 'DETAILS')) continue
    out.push({
      kind: 'nested-interactive',
      id: idOf(n),
      outer: idOf(outer) ?? outer.tagName.toLowerCase(),
      box: box(n),
    })
  }
  return { findings: out, links: links.length }
}

/**
 * Link `i` (`data-qa-l`, from `structureOf`): with `on`, brought into view and the point to
 * hover returned; always a snapshot of what a hover may change on it, inside it, on its
 * pseudo-elements and on the parts its hover effects move.
 */
export function linkState([i, on]) {
  const l = document.querySelector(`[data-qa-l="${i}"]`)
  if (!l) return null
  if (on) l.scrollIntoView({ block: 'center', inline: 'nearest' })
  const P = [
    'color',
    'background-color',
    'background-image',
    'background-size',
    'text-decoration-line',
    'text-decoration-thickness',
    'text-underline-offset',
    'box-shadow',
    'outline-style',
    'transform',
    'translate',
    'scale',
    'rotate',
    'filter',
    'opacity',
    'border-color',
    'clip-path',
    'font-weight',
  ]
  const id =
    l.getAttribute('data-el-id') ?? `${l.closest('[data-el-id]')?.getAttribute('data-el-id')}@run`
  const T = (typeof TIMELINE === 'object' && TIMELINE) || {}
  const parts = [...document.querySelectorAll('[data-for]')].filter((p) =>
    (T.hover || []).some(
      (s) => p.getAttribute('data-for') === s.id && (s.on || [s.id]).includes(id),
    ),
  )
  // what a hover listening on this link plays on (a card or row around it, a ground)
  const listened = new Set(
    (T.hover || []).filter((s) => s.id !== id && (s.on || []).includes(id)).map((s) => s.id),
  )
  const targets = [...document.querySelectorAll('[data-el-id]')].filter(
    (n) => listened.has(/** @type {string} */ (n.getAttribute('data-el-id'))) && !l.contains(n),
  )
  const snap = []
  for (const n of [l, ...l.querySelectorAll('*'), ...parts, ...targets]) {
    for (const pseudo of n === l ? [null, '::before', '::after'] : [null]) {
      const c = getComputedStyle(n, pseudo)
      snap.push(P.map((p) => c.getPropertyValue(p)).join('|'))
    }
  }
  const r = l.getBoundingClientRect()
  return { snap, point: [r.left + r.width / 2, r.top + Math.min(r.height / 2, 20)], id }
}

/**
 * Every element's box, transform and opacity (and the motion parts'), page px, for
 * `idle-motion`; the animations still running without end, the elements a bounded animation
 * still moves (`busy`), and each picture's own box (`picture-box-moves`).
 */
export function motionSample() {
  const out = {}
  const r2 = (n) => Math.round(n * 2) / 2
  for (const n of document.querySelectorAll('[data-el-id],[data-motion-part]')) {
    const id =
      n.getAttribute('data-el-id') ??
      `${n.closest('[data-el-id]')?.getAttribute('data-el-id')}:${n.getAttribute('data-motion-part')}`
    if (out[id]) continue
    const b = n.getBoundingClientRect()
    const c = getComputedStyle(n)
    out[id] = [
      r2(b.left + scrollX),
      r2(b.top + scrollY),
      r2(b.width),
      r2(b.height),
      c.transform,
      c.translate,
      c.rotate,
      c.scale,
      Math.round(parseFloat(c.opacity) * 100),
      c.clipPath,
    ].join('|')
  }
  // what a bounded animation still moves (a long single pass is not idle motion)
  const busy = document
    .getAnimations()
    .filter(
      (a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime),
    )
    .map(
      (a) =>
        /** @type {KeyframeEffect | null} */ (a.effect)?.target
          ?.closest?.('[data-el-id]')
          ?.getAttribute('data-el-id') ?? '?',
    )
  const boxes = {}
  for (const n of document.querySelectorAll('[data-el-type="image"]')) {
    const id = n.getAttribute('data-el-id')
    if (boxes[id] !== undefined) continue
    const b = n.getBoundingClientRect()
    boxes[id] = [
      Math.round(b.left),
      Math.round(b.top + scrollY),
      Math.round(b.width),
      Math.round(b.height),
    ].join('|')
  }
  const endless = document
    .getAnimations()
    .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
    .map(
      (a) =>
        /** @type {KeyframeEffect | null} */ (a.effect)?.target
          ?.closest?.('[data-el-id]')
          ?.getAttribute('data-el-id') ?? '?',
    )
  return { els: out, endless, busy, boxes }
}

/** the collapsed-nav menu buttons drawn now: their index among every menu button */
export function menuToggles() {
  const all = Array.from(
    document.querySelectorAll('details.al-menu>summary,details.r-menu>summary'),
  )
  return all
    .map((s, i) => {
      const r = s.getBoundingClientRect()
      const cs = getComputedStyle(s)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' ? i : -1
    })
    .filter((i) => i >= 0)
}

/**
 * Menu button `i` (`menuToggles`), opened: the window, the panel's box and whether it scrolls,
 * and each link's box, text colour, the colour under it (the first ancestor with a ground at
 * least half opaque, else the page's) and whether a tap on its middle reaches it.
 */
export function menuPanel(i) {
  const s = document.querySelectorAll('details.al-menu>summary,details.r-menu>summary')[i]
  const d = s?.parentElement
  if (!d) return null
  const parse = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c)
    if (!m) return null
    const p = m[1].split(/[\s,/]+/).filter(Boolean)
    const a = p.length > 3 ? parseFloat(p[3]) * (p[3].endsWith('%') ? 0.01 : 1) : 1
    return {
      hex:
        '#' +
        p
          .slice(0, 3)
          .map((v) => Math.round(Number(v)).toString(16).padStart(2, '0'))
          .join(''),
      a,
    }
  }
  const groundOf = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor)
      if (c && c.a >= 0.5) return c.hex
    }
    return parse(getComputedStyle(document.body).backgroundColor)?.hex ?? '#ffffff'
  }
  const nav = d.querySelector('nav')
  const box = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })
  const panel = nav ? box(nav.getBoundingClientRect()) : null
  const de = document.documentElement
  const links = Array.from(d.querySelectorAll('nav a')).map((a) => {
    const r = a.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + Math.min(r.height / 2, 20)
    const hit =
      cx >= 0 && cy >= 0 && cx < de.clientWidth && cy < innerHeight
        ? document.elementFromPoint(cx, cy)
        : null
    return {
      text: (a.textContent ?? '').trim().slice(0, 60),
      box: box(r),
      fg: parse(getComputedStyle(a).color)?.hex ?? null,
      bg: groundOf(a),
      reached: !!hit && (hit === a || a.contains(hit)),
      offscreenY: cy >= innerHeight,
    }
  })
  return {
    vw: de.clientWidth,
    vh: innerHeight,
    panel,
    scrolls: !!nav && nav.scrollHeight > nav.clientHeight + 1,
    id: d.closest('[data-el-id]')?.getAttribute('data-el-id') ?? null,
    links,
  }
}

/**
 * Per top-level section of an auto-layout page, its content blocks' boxes in page px (texts,
 * pictures, links and buttons that are drawn; a picture as large as its section is its
 * ground and left out) and the font size of each text, for `gapFindings`.
 */
export function sectionBlocks() {
  const root = document.querySelector('.al-page') ?? document.querySelector('[data-artboard-page]')
  if (!root) return []
  const sy = scrollY
  const sections = Array.from(
    root.querySelectorAll(':scope>[data-el-id],:scope>.al-pin>[data-el-id]'),
  )
  const drawn = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return null
    for (let n = el; n && n !== root; n = n.parentElement) {
      const cs = getComputedStyle(n)
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05)
        return null
    }
    return r
  }
  return sections.map((sec) => {
    const sr = sec.getBoundingClientRect()
    const blocks = []
    for (const el of sec.querySelectorAll(
      '[data-el-type="text"],[data-el-type="image"],[data-el-type="media"],a,button',
    )) {
      if (el.closest('.al-menu,.al-acc,.al-cta-bar')) continue
      // a text inside a link or button counts once, as the control
      if (
        el.matches('[data-el-type="text"]') &&
        el.parentElement?.closest('a,button') &&
        sec.contains(el.parentElement.closest('a,button'))
      )
        continue
      const r = drawn(el)
      if (!r) continue
      const type = el.matches('a,button') ? 'control' : el.getAttribute('data-el-type')
      if (
        type !== 'text' &&
        type !== 'control' &&
        r.width >= sr.width * 0.9 &&
        r.height >= sr.height * 0.6
      )
        continue
      blocks.push({
        id: el.getAttribute('data-el-id'),
        type,
        y: r.top + sy,
        h: r.height,
        fontSize:
          type === 'text'
            ? parseFloat(getComputedStyle(el.querySelector('[style*="font-size"]') ?? el).fontSize)
            : 0,
      })
    }
    return { id: sec.getAttribute('data-el-id'), y: sr.top + sy, h: sr.height, blocks }
  })
}
