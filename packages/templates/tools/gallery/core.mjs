// SPDX-License-Identifier: MIT
// Pure steps of the TheGallery import (docs/spec/template-semantics.md, Imported website
// templates): ids, SVG geometry to shapes, clipping, restacking sections into pages and
// the content-cleaning replacements. The browser side lives in gallery.mjs.

/** `website-<site>-tg<NN>`: NN is the site's 1-based place in the frozen list */
export function galleryId(site, sites) {
  const i = sites.indexOf(site)
  if (i < 0) throw new Error(`"${site}" is not in tools/gallery/sites.json`)
  return `website-${site}-tg${String(i + 1).padStart(2, '0')}`
}

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y
const ARITY = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }

/**
 * SVG path data → absolute segments using only M, L, C, Q and Z
 * (`['M', x, y]`, `['C', x1, y1, x2, y2, x, y]` …); arcs become cubic curves.
 */
export function parsePath(d) {
  const out = []
  let i = 0
  let cmd = ''
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  let lastC = null // the last cubic's second control point, for S
  let lastQ = null // the last quadratic's control point, for T
  const num = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++
    NUMBER.lastIndex = i
    const m = NUMBER.exec(d)
    if (!m) throw new Error(`bad path data at ${i}: ${d.slice(i, i + 20)}`)
    i = NUMBER.lastIndex
    return Number(m[0])
  }
  const more = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++
    return i < d.length && !/[A-Za-z]/.test(d[i])
  }
  while (i < d.length) {
    while (i < d.length && /[\s,]/.test(d[i])) i++
    if (i >= d.length) break
    if (/[A-Za-z]/.test(d[i])) cmd = d[i++]
    else if (!cmd) throw new Error(`path data must start with a command: ${d.slice(0, 20)}`)
    const C = cmd.toUpperCase()
    const rel = cmd !== C
    if (!(C in ARITY)) throw new Error(`unknown path command ${cmd}`)
    do {
      const a = Array.from({ length: ARITY[C] }, num)
      const ox = rel ? cx : 0
      const oy = rel ? cy : 0
      let nextC = null
      let nextQ = null
      if (C === 'M') {
        cx = a[0] + ox
        cy = a[1] + oy
        sx = cx
        sy = cy
        out.push(['M', cx, cy])
        cmd = rel ? 'l' : 'L' // later pairs are line-tos
      } else if (C === 'L' || C === 'H' || C === 'V') {
        if (C === 'L') {
          cx = a[0] + ox
          cy = a[1] + oy
        } else if (C === 'H') cx = a[0] + ox
        else cy = a[0] + oy
        out.push(['L', cx, cy])
      } else if (C === 'C' || C === 'S') {
        const [x1, y1] =
          C === 'C' ? [a[0] + ox, a[1] + oy] : lastC ? [2 * cx - lastC[0], 2 * cy - lastC[1]] : [cx, cy]
        const b = C === 'C' ? a.slice(2) : a
        const x2 = b[0] + ox
        const y2 = b[1] + oy
        cx = b[2] + ox
        cy = b[3] + oy
        out.push(['C', x1, y1, x2, y2, cx, cy])
        nextC = [x2, y2]
      } else if (C === 'Q' || C === 'T') {
        const [x1, y1] =
          C === 'Q' ? [a[0] + ox, a[1] + oy] : lastQ ? [2 * cx - lastQ[0], 2 * cy - lastQ[1]] : [cx, cy]
        const b = C === 'Q' ? a.slice(2) : a
        cx = b[0] + ox
        cy = b[1] + oy
        out.push(['Q', x1, y1, cx, cy])
        nextQ = [x1, y1]
      } else if (C === 'A') {
        const x = a[5] + ox
        const y = a[6] + oy
        for (const c of arcToCubics(cx, cy, a[0], a[1], a[2], a[3], a[4], x, y)) out.push(c)
        cx = x
        cy = y
      } else if (C === 'Z') {
        out.push(['Z'])
        cx = sx
        cy = sy
      }
      lastC = nextC
      lastQ = nextQ
    } while (C !== 'Z' && more())
  }
  return out
}

/** an elliptical arc (SVG endpoint form) as cubic Bézier segments */
function arcToCubics(x1, y1, rx, ry, angle, large, sweep, x2, y2) {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [['L', x2, y2]]
  const phi = (angle * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const sign = Number(large) === Number(sweep) ? -1 : 1
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
  const k = sign * Math.sqrt(Math.max(0, num / den))
  const cxp = (k * rx * y1p) / ry
  const cyp = (-k * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const ang = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    return a
  }
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!Number(sweep) && dt > 0) dt -= 2 * Math.PI
  if (Number(sweep) && dt < 0) dt += 2 * Math.PI
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)))
  const step = dt / n
  const alpha = (4 / 3) * Math.tan(step / 4)
  const point = (t) => {
    const ex = rx * Math.cos(t)
    const ey = ry * Math.sin(t)
    return [cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]
  }
  const deriv = (t) => {
    const ex = -rx * Math.sin(t)
    const ey = ry * Math.cos(t)
    return [cos * ex - sin * ey, sin * ex + cos * ey]
  }
  const out = []
  for (let j = 0; j < n; j++) {
    const a0 = t1 + j * step
    const a1 = a0 + step
    const p0 = point(a0)
    const p1 = point(a1)
    const d0 = deriv(a0)
    const d1 = deriv(a1)
    out.push([
      'C',
      p0[0] + alpha * d0[0],
      p0[1] + alpha * d0[1],
      p1[0] - alpha * d1[0],
      p1[1] - alpha * d1[1],
      j === n - 1 ? x2 : p1[0],
      j === n - 1 ? y2 : p1[1],
    ])
  }
  return out
}

/** apply an affine matrix [a b c d e f] (SVG's) to every point of the segments */
export function transformSegments(segs, [a, b, c, d, e, f]) {
  return segs.map((s) => {
    if (s[0] === 'Z') return s
    const out = [s[0]]
    for (let i = 1; i < s.length; i += 2) {
      const x = s[i]
      const y = s[i + 1]
      out.push(a * x + c * y + e, b * x + d * y + f)
    }
    return out
  })
}

/** the tight box of the segments (curves sampled) */
export function segmentsBox(segs) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const add = (x, y) => {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  let px = 0
  let py = 0
  for (const s of segs) {
    if (s[0] === 'Z') continue
    if (s[0] === 'C' || s[0] === 'Q') {
      const pts = s[0] === 'C' ? [px, py, ...s.slice(1)] : [px, py, ...s.slice(1)]
      for (let k = 1; k <= 16; k++) {
        const t = k / 16
        const [x, y] =
          s[0] === 'C'
            ? cubicAt(pts, t)
            : [
                (1 - t) ** 2 * pts[0] + 2 * (1 - t) * t * pts[2] + t * t * pts[4],
                (1 - t) ** 2 * pts[1] + 2 * (1 - t) * t * pts[3] + t * t * pts[5],
              ]
        add(x, y)
      }
    } else add(s[1], s[2])
    px = s[s.length - 2]
    py = s[s.length - 1]
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

function cubicAt(p, t) {
  const u = 1 - t
  return [
    u * u * u * p[0] + 3 * u * u * t * p[2] + 3 * u * t * t * p[4] + t * t * t * p[6],
    u * u * u * p[1] + 3 * u * u * t * p[3] + 3 * u * t * t * p[5] + t * t * t * p[7],
  ]
}

const r2 = (n) => Math.round(n * 100) / 100
const fmt = (n) => String(r2(n) === 0 ? 0 : r2(n))

/** segments → path data, each number rounded to 2 decimals */
export function segmentsToPath(segs) {
  return segs
    .map((s) => (s[0] === 'Z' ? 'Z' : `${s[0]}${s.slice(1).map(fmt).join(' ')}`))
    .join(' ')
}

/**
 * A path in some SVG user space, with its matrix to page pixels, as a shape: its box in
 * page pixels and its path in the shape's own 0-100 box. A box thinner than `min` px
 * (a straight horizontal or vertical line) is widened to `min` around the line.
 */
export function pathToShape(d, matrix, { min = 2 } = {}) {
  const segs = transformSegments(typeof d === 'string' ? parsePath(d) : d, matrix)
  return segmentsToShape(segs, { min })
}

export function segmentsToShape(segs, { min = 2 } = {}) {
  const box = segmentsBox(segs)
  if (box.width < min) {
    box.x -= (min - box.width) / 2
    box.width = min
  }
  if (box.height < min) {
    box.y -= (min - box.height) / 2
    box.height = min
  }
  const norm = segs.map((s) => {
    if (s[0] === 'Z') return s
    const out = [s[0]]
    for (let i = 1; i < s.length; i += 2)
      out.push(((s[i] - box.x) / box.width) * 100, ((s[i + 1] - box.y) / box.height) * 100)
    return out
  })
  return {
    x: r2(box.x),
    y: r2(box.y),
    width: r2(box.width),
    height: r2(box.height),
    path: segmentsToPath(norm),
  }
}

/** the scale a matrix applies to lengths (for stroke widths) */
export function matrixScale([a, b, c, d]) {
  return Math.sqrt(Math.abs(a * d - b * c))
}

/** straight polylines of the segments (null when a subpath has a curve) */
export function polylines(segs) {
  const lines = []
  let cur = null
  for (const s of segs) {
    if (s[0] === 'M') {
      cur = [[s[1], s[2]]]
      lines.push(cur)
    } else if (s[0] === 'L') cur.push([s[1], s[2]])
    else if (s[0] === 'Z') {
      if (cur?.length) cur.push([...cur[0]])
    } else return null
  }
  return lines
}

/** is the polygon (a list of points) convex? */
export function isConvex(poly) {
  let sign = 0
  const n = poly.length
  for (let i = 0; i < n; i++) {
    const [ax, ay] = poly[i]
    const [bx, by] = poly[(i + 1) % n]
    const [cx, cy] = poly[(i + 2) % n]
    const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx)
    if (Math.abs(z) < 1e-9) continue
    if (sign === 0) sign = Math.sign(z)
    else if (Math.sign(z) !== sign) return false
  }
  return true
}

/**
 * Clip line segments ([[x0,y0],[x1,y1]] each) to a convex polygon (Cyrus-Beck); the parts
 * inside, in order; segments wholly outside disappear.
 */
export function clipToConvex(segments, poly) {
  // orientation: make the inside the left of each edge
  let area = 0
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]
    const [bx, by] = poly[(i + 1) % poly.length]
    area += ax * by - bx * ay
  }
  const P = area < 0 ? [...poly].reverse() : poly
  const out = []
  for (const [[x0, y0], [x1, y1]] of segments) {
    let tIn = 0
    let tOut = 1
    const dx = x1 - x0
    const dy = y1 - y0
    let gone = false
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i]
      const [bx, by] = P[(i + 1) % P.length]
      // inward normal of edge a→b for a counter-clockwise polygon (y down: left side)
      const nx = -(by - ay)
      const ny = bx - ax
      const num = nx * (x0 - ax) + ny * (y0 - ay)
      const den = nx * dx + ny * dy
      if (Math.abs(den) < 1e-12) {
        if (num < 0) {
          gone = true
          break
        }
        continue
      }
      const t = -num / den
      if (den > 0) tIn = Math.max(tIn, t)
      else tOut = Math.min(tOut, t)
      if (tIn > tOut) {
        gone = true
        break
      }
    }
    if (gone || tOut - tIn < 1e-9) continue
    out.push([
      [r2(x0 + dx * tIn), r2(y0 + dy * tIn)],
      [r2(x0 + dx * tOut), r2(y0 + dy * tOut)],
    ])
  }
  return out
}

/** the content kind of a section, guessed from its key (roles.ts sections) */
export function sectionKind(key, { first, header, footer } = {}) {
  if (header) return 'nav'
  if (footer) return 'footer'
  if (first) return 'hero'
  const k = key.toLowerCase()
  const rules = [
    [/contact|kontakt|visit|address/, 'contact'],
    [/team|studio|people|crew|roster|about/, 'team'],
    [/price|pricing|tarif/, 'pricing'],
    [/faq|question/, 'faq'],
    [/gallery|work|ouvrage|project|fiche|portfolio/, 'gallery'],
    [/quote|testimon|manifest/, 'testimonial'],
    [/cta|join|book|order/, 'cta'],
  ]
  return rules.find(([re]) => re.test(k))?.[1] ?? 'features'
}

/**
 * Restack a draft's sections into the plan's pages. Draft: `{ width, sections: [{ key, y,
 * height }], elements: [{ section, el }] }` with elements in page pixels. Plan: `{ header,
 * footer, crop: { key: [from, to] }, heights: { key: px }, pages: [{ id, name, role,
 * sections }] }`. Each page gets its sections one after the other as `role: section`
 * groups (children relative to the group), the footer after them and the header on top
 * at y 0 (it overlays the first section, as a fixed or absolute header does).
 */
export function restack(draft, plan) {
  const byKey = new Map(draft.sections.map((s) => [s.key, s]))
  // a section in the flow reaches down to the next one, so the gaps between them stay
  const flow = draft.sections
    .filter((s) => !s.fixed && s.key !== plan.header)
    .sort((p, q) => p.y - q.y)
  const span = new Map(
    flow.map((s, i) => [s.key, i + 1 < flow.length ? Math.max(s.height, flow[i + 1].y - s.y) : s.height]),
  )
  const firstKey = plan.pages[0]?.sections[0]
  const group = (key, y, opts = {}) => {
    const sec = byKey.get(key)
    if (!sec) throw new Error(`plan names section "${key}", which the draft does not have`)
    const [from, to] = plan.crop?.[key] ?? [0, span.get(key) ?? sec.height]
    const height = plan.heights?.[key] ?? to - from
    const children = draft.elements
      .filter((e) => e.section === key)
      .map((e) => ({ ...structuredClone(e.el), y: r2(e.el.y - sec.y - from) }))
      .filter((c) => c.y + c.height / 2 >= 0 && c.y + c.height / 2 <= to - from)
    return {
      id: key,
      type: 'group',
      role: 'section',
      section: sectionKind(key, { ...opts, first: key === firstKey }),
      x: 0,
      y,
      width: draft.width,
      height,
      rotation: 0,
      opacity: 1,
      children,
    }
  }
  return plan.pages.map((p) => {
    const elements = []
    let y = 0
    for (const key of p.sections) {
      const g = group(key, y)
      elements.push(g)
      y += g.height
    }
    if (plan.footer) {
      const g = group(plan.footer, y, { footer: true })
      elements.push(g)
      y += g.height
    }
    if (plan.header) elements.push(group(plan.header, 0, { header: true }))
    return { id: p.id, name: p.name, role: p.role, height: Math.ceil(y), elements }
  })
}

/**
 * The site's `#anchor` links on each page's top-level groups → page links (plan `links`:
 * anchor → page id). A section that is not at the top of its page is linked in the page
 * (`{ page, element }`); the footer's anchor goes to the footer of the page the link is on.
 * An anchor the plan does not map loses its link.
 */
export function mapLinks(pages, plan) {
  for (const page of pages)
    for (const g of page.elements)
      for (const el of g.children ?? []) {
        const href = el.link?.url
        if (!href?.startsWith('#')) continue
        const key = href.slice(1)
        const target = plan.links?.[key]
        const to = key === plan.footer ? page : pages.find((p) => p.id === target)
        if (!target || !to) {
          delete el.link
          continue
        }
        const top = to.elements[0]?.id
        el.link = key !== top && to.elements.some((s) => s.id === key) ? { page: to.id, element: key } : { page: to.id }
      }
}

/** every text element of a page list, groups included */
export function* texts(elements) {
  for (const el of elements) {
    if (el.type === 'text') yield el
    else if (el.type === 'group') yield* texts(el.children)
  }
}

/**
 * Apply the plan's content cleaning (`[{ from, to }]`: exact strings, or a RegExp for text
 * that changes between extractions) to every text and run of a template; returns the
 * `from`s that matched nothing.
 */
export function applyReplacements(t, replacements) {
  const used = new Set()
  const swap = (s) => {
    let out = s
    for (const { from, to } of replacements) {
      // a RegExp for text that changes from one extraction to the next (a live clock)
      const re = from instanceof RegExp ? new RegExp(from.source, from.flags.replace('g', '') + 'g') : null
      if (re ? re.test(out) : out.includes(from)) {
        out = re ? out.replace(re, to) : out.split(from).join(to)
        used.add(from)
      }
    }
    return out
  }
  for (const page of t.pages)
    for (const el of texts(page.elements)) {
      if (el.paragraphs) {
        for (const p of el.paragraphs) for (const r of p.runs) r.text = swap(r.text)
        el.text = el.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
        // a replacement across two runs is applied to the plain text too
        const plain = swap(el.text)
        if (plain !== el.text) {
          el.text = plain
          delete el.paragraphs
        }
      } else el.text = swap(el.text)
    }
  return replacements.map((r) => r.from).filter((f) => !used.has(f)).map(String)
}
