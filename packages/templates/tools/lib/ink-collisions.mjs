// SPDX-License-Identifier: MIT
/**
 * Where a rendered page puts ink, and the collisions a translation brings
 * (template-semantics.md, Translations, Collisions and Films), for `translations.mjs check`.
 * Types: @import { Canvas2D } from '../translations.types'
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * Where the rendered page puts ink (run in the page): each shown text's line boxes, a
 * sixth of their height off the top and the bottom (a glyph rarely fills its line box),
 * the box of each shown shape, line, chart and table, 4 px wider all round (a stroke is
 * drawn across the edge), and the opaque parts of each shown picture; `{ id: { text, rects: [[left, top, right, bottom]…] } }`.
 */
export function inkInPage() {
  // a picture's opaque parts (alpha 50% or more), in runs of cells of a 96-column grid,
  // within the element's box and turned with it (null when its pixels cannot be read)
  const opaqueRects = (node, img) => {
    const turn = node.style.transform
    node.style.transform = 'none'
    const box = node.getBoundingClientRect()
    const ir = img.getBoundingClientRect()
    node.style.transform = turn
    const deg = Number(/rotate\((-?[\d.]+)deg\)/.exec(turn)?.[1] ?? 0)
    const cos = Math.cos((deg * Math.PI) / 180)
    const sin = Math.sin((deg * Math.PI) / 180)
    const cx = (box.left + box.right) / 2
    const cy = (box.top + box.bottom) / 2
    const turned = (l, t, r, b) => {
      const xs = []
      const ys = []
      for (const [x, y] of [
        [l, t],
        [r, t],
        [l, b],
        [r, b],
      ]) {
        xs.push(cx + (x - cx) * cos - (y - cy) * sin)
        ys.push(cy + (x - cx) * sin + (y - cy) * cos)
      }
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    }
    const cols = 96
    const rows = Math.max(1, Math.round((cols * ir.height) / ir.width))
    const canvas = document.createElement('canvas')
    canvas.width = cols
    canvas.height = rows
    const ctx = /** @type {Canvas2D} */ (canvas.getContext('2d', { willReadFrequently: true }))
    let alpha
    try {
      ctx.drawImage(img, 0, 0, cols, rows)
      alpha = ctx.getImageData(0, 0, cols, rows).data
    } catch {
      return null
    }
    const opaque = (x, y) => alpha[(y * cols + x) * 4 + 3] >= 128
    const cw = ir.width / cols
    const ch = ir.height / rows
    const out = []
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        if (!opaque(x, y)) continue
        let end = x
        while (end + 1 < cols && opaque(end + 1, y)) end++
        const l = Math.max(box.left, ir.left + x * cw)
        const t = Math.max(box.top, ir.top + y * ch)
        const r = Math.min(box.right, ir.left + (end + 1) * cw)
        const b = Math.min(box.bottom, ir.top + (y + 1) * ch)
        if (r > l && b > t) out.push(deg ? turned(l, t, r, b) : [l, t, r, b])
        x = end
      }
    return out
  }
  const out = {}
  const types = ['text', 'image', 'shape', 'line', 'chart', 'table']
  for (const node of document.querySelectorAll(types.map((t) => `[data-el-type="${t}"]`).join())) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const text = /** @type {HTMLElement} */ (node).dataset.elType === 'text'
    let rects
    if (text) {
      // the text nodes' own boxes (a range over the element would add its blocks' boxes)
      rects = []
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(n)
        for (const r of range.getClientRects())
          if (r.width > 0.5 && r.height > 0.5)
            rects.push([r.left, r.top + r.height / 6, r.right, r.bottom - r.height / 6])
      }
    } else {
      // 4 px round the box: a stroke is drawn across its edge
      const r = node.getBoundingClientRect()
      rects =
        r.width > 0.5 && r.height > 0.5 ? [[r.left - 4, r.top - 4, r.right + 4, r.bottom + 4]] : []
      const img =
        /** @type {HTMLElement} */ (node).dataset.elType === 'image' && node.querySelector('img')
      if (rects.length && img && img.complete && img.naturalWidth)
        rects = opaqueRects(node, img) ?? rects
    }
    if (rects.length) out[/** @type {HTMLElement} */ (node).dataset.elId] = { text, rects }
  }
  return out
}

/**
 * The area a text's line boxes `as` share with rectangles `bs`, line by line; an overlap
 * less than a quarter of the line deep is a near miss and does not count.
 */
const shared = (as, bs) => {
  let area = 0
  for (const [l, t, r, b] of as) {
    let line = 0
    let top = Infinity
    let bottom = -Infinity
    for (const [l2, t2, r2, b2] of bs) {
      const w = Math.min(r, r2) - Math.max(l, l2)
      const h = Math.min(b, b2) - Math.max(t, t2)
      if (w <= 0 || h <= 0) continue
      line += w * h
      top = Math.min(top, Math.max(t, t2))
      bottom = Math.max(bottom, Math.min(b, b2))
    }
    // rectangles of the other may overlap each other: never more than the line itself
    if (bottom - top >= (b - t) / 4) area += Math.min(line, (r - l) * (b - t))
  }
  return area
}
const areaOf = (rects) => rects.reduce((n, [l, t, r, b]) => n + (r - l) * (b - t), 0)
const bounds = (rects) =>
  rects.reduce(
    (a, r) => [
      Math.min(a[0], r[0]),
      Math.min(a[1], r[1]),
      Math.max(a[2], r[2]),
      Math.max(a[3], r[3]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  )

/** The least share of a text's ink newly on another element that counts as a collision. */
const MIN_COLLISION = 0.01

/**
 * Collisions a translation brings (template-semantics.md, Translations, Collisions): for
 * each of the `ids` (translated texts), the other elements its ink runs into in the
 * translated render (`ink`) beyond what it shared with them in the source's (`sourceInk`,
 * inkInPage): more than 1% of its ink area more, on the other element both where it is
 * and where it was (a text is not blamed for a neighbour that moved into it). A text set
 * on another element by design (half its ink or more on it in the source) never counts,
 * and a text counts only where its ink reaches past the source's (2 px slack). Returns
 * `{ id: [{ id, more }…] }` for the colliding texts only (`more`: the share of the text's
 * ink area newly on the other element).
 */
export function newCollisions(ink, sourceInk, ids) {
  const out = {}
  for (const id of ids) {
    const mine = ink[id]
    const was = sourceInk[id]
    if (!mine || !was) continue
    const [l, t, r, b] = bounds(mine.rects)
    const [l0, t0, r0, b0] = bounds(was.rects)
    if (l >= l0 - 2 && t >= t0 - 2 && r <= r0 + 2 && b <= b0 + 2) continue
    const area = areaOf(mine.rects)
    const area0 = areaOf(was.rects)
    const hit = []
    for (const other of Object.keys(ink)) {
      if (other === id) continue
      if (!sourceInk[other]) continue
      const then = sourceInk[other].rects
      const before = shared(was.rects, then)
      if (before >= 0.5 * area0) continue
      // where the other is now and where it was: a text is not blamed for one that moved
      // into it
      const now = Math.min(shared(mine.rects, ink[other].rects), shared(mine.rects, then))
      const more = (now - before) / area
      // a small text under a big one: a tenth of the small one's ink covered counts too
      const covered = ink[other].text ? (now - before) / areaOf(ink[other].rects) : 0
      if (more > MIN_COLLISION || covered > 0.1) hit.push({ id: other, more })
    }
    if (hit.length) out[id] = hit
  }
  return out
}

/** The categories whose pages play as films (template-semantics.md, Translations, Films). */
export const FILMS = ['video', 'mobile-video', 'social-story']
/** How often a film's run is looked at, in ms. */
const FILM_STEP = 500

/**
 * The elements a film page shows while it plays: the source played by the show's own
 * player and, every FILM_STEP ms of its automatic run and at its end, the ids of the
 * elements on screen then (a translation shows the same elements at the same moments).
 * Null for a page with click steps, which keeps the paused page's rule.
 */
export async function shownOverTime(page, template, index) {
  const { viewportOf } = await import('./browser.mjs')
  await page.setViewportSize(viewportOf(template, index))
  const info = await page.evaluate(([t, i]) => window.__playPage(t, i), [template, index])
  if (info.clicks.length) return null
  const moments = []
  for (let at = 0; at < info.auto; at += FILM_STEP) moments.push(at)
  moments.push(info.auto)
  return page.evaluate(async (list) => {
    const out = []
    for (const ms of list) {
      window.__seek(ms)
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const ids = []
      for (const node of document.querySelectorAll('[data-el-id]')) {
        const r = node.getBoundingClientRect()
        if (r.width > 0.5 && r.height > 0.5 && node.checkVisibility({ opacityProperty: true }))
          ids.push(/** @type {HTMLElement} */ (node).dataset.elId)
      }
      out.push(ids)
    }
    return out
  }, moments)
}

/**
 * A film's collisions (template-semantics.md, Translations, Films): the paused page's
 * (`paused`, newCollisions) between elements on screen together at one of the moments
 * `shown` lists (shownOverTime). Same shape as newCollisions.
 */
export function filmCollisions(paused, shown) {
  const out = {}
  for (const [id, hits] of Object.entries(paused)) {
    const together = hits.filter((hit) =>
      shown.some((ids) => ids.includes(id) && ids.includes(hit.id)),
    )
    if (together.length) out[id] = together
  }
  return out
}

/** The overlaps accepted as the design (template-semantics.md, Accepted overlaps). */
const ACCEPTED_FILE = fileURLToPath(new URL('../accepted-overlaps.json', import.meta.url))

/** @returns {{ template: string, element: string, with: string[], langs: string[], reason: string }[]} */
export const readAccepted = () => JSON.parse(readFileSync(ACCEPTED_FILE, 'utf8')).overlaps

/**
 * The pairs `[text, other]` that `accepted` lists for template `id` in the template's own text
 * (language `source`): what the text-breaks scan (tools/text-breaks.mjs) does not report.
 */
export const acceptedPairs = (accepted, id) =>
  accepted
    .filter((a) => a.template === id && a.langs.includes('source'))
    .flatMap((a) => a.with.map((other) => [a.element, other]))

/**
 * `collisions` (newCollisions) without the overlaps `accepted` lists for template `id` in
 * `lang`: a listed text keeps its collisions with every element its entry does not name.
 */
export function acceptedCollisions(collisions, accepted, id, lang) {
  const out = {}
  for (const [el, hits] of Object.entries(collisions)) {
    const ok = new Set(
      accepted
        .filter((a) => a.template === id && a.element === el && a.langs.includes(lang))
        .flatMap((a) => a.with),
    )
    const left = hits.filter((hit) => !ok.has(hit.id))
    if (left.length) out[el] = left
  }
  return out
}
