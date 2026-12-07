// SPDX-License-Identifier: MIT
/**
 * What the text-breaks scan looks for on a drawn page (tools/text-breaks.mjs reports it,
 * tools/text-fix.mjs repairs it): run in the page after window.__renderPage.
 */
import { join } from 'node:path'
import { TEMPLATES_ROOT } from './browser.mjs'

export const CORE = join(TEMPLATES_ROOT, 'scripts', 'text-breaks-core.mjs')

/**
 * Run in the page after a page is drawn: each text's facts, judged by the core module
 * (imported into the page), and only the findings come back.
 * @param {{ core: string, autoIds: string[], overlaps: boolean, gap?: number, accepted?: string[][] }} arg
 */
export async function findInPage({ core, autoIds, overlaps, gap, accepted }) {
  const { boxProblems, overlapProblems } = await import(core)
  const root = /** @type {HTMLElement} */ (document.getElementById('artboard-page'))
  const pageBox = root.getBoundingClientRect()
  const ink = window.__inkBoxes()
  const auto = new Set(autoIds)
  const range = document.createRange()
  // the distinct lines (by top) of a list of rectangles
  const lineTops = (/** @type {DOMRect[]} */ rects) => {
    const tops = /** @type {number[]} */ ([])
    for (const r of rects)
      if (r.width > 0 && r.height > 0 && !tops.some((t) => Math.abs(t - r.top) < 0.5 * r.height))
        tops.push(r.top)
    return tops.length
  }
  const found = []
  const texts = []
  const facts = new Map()
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (
    root.querySelectorAll('[data-el-type="text"]')
  )) {
    const id = /** @type {string} */ (node.dataset.elId)
    const inner = /** @type {HTMLElement | null} */ (node.firstElementChild)
    const text = node.textContent ?? ''
    if (!inner || !text.trim()) continue
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    // opacity and turn of the text and everything it sits in
    let opacity = 1
    let turn = 0
    for (let n = /** @type {HTMLElement | null} */ (node); n && n !== root.parentElement;) {
      const cs = getComputedStyle(n)
      opacity *= Number(cs.opacity)
      if (cs.transform !== 'none') {
        const m = new DOMMatrix(cs.transform)
        turn += (Math.atan2(m.b, m.a) * 180) / Math.PI
      }
      n = n.parentElement
    }
    // the line breaks inside an unspaced run of characters
    const breaks = []
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    for (
      let t = /** @type {Text | null} */ (walker.nextNode());
      t;
      t = /** @type {Text | null} */ (walker.nextNode())
    ) {
      if (t.data.length < 2) continue
      range.selectNodeContents(t)
      if (lineTops([...range.getClientRects()]) < 2) continue
      for (const m of t.data.matchAll(/\S+/g)) {
        const token = m[0]
        const start = /** @type {number} */ (m.index)
        if (token.length < 2) continue
        range.setStart(t, start)
        range.setEnd(t, start + token.length)
        if (lineTops([...range.getClientRects()]) < 2) continue
        let at = start
        let prev = null
        for (const ch of Array.from(token)) {
          range.setStart(t, at)
          range.setEnd(t, at + ch.length)
          const r = range.getBoundingClientRect()
          if (prev && r.height > 0 && r.top > prev.top + 0.5 * r.height)
            breaks.push({ before: prev.ch, after: ch, token })
          if (r.height > 0) prev = { ch, top: r.top }
          at += ch.length
        }
      }
    }
    const box = ink[id]?.box ?? [0, 0, 0, 0]
    const lines = ink[id]?.lines ?? []
    facts.set(id, { text, box })
    for (const p of boxProblems({
      breaks,
      contentH: inner.scrollHeight,
      boxH: node.clientHeight,
      // the ink of the lines past the box edges (page px)
      inkBelow: lines.length ? Math.max(...lines.map((l) => l[1])) - (box[1] + box[3]) : undefined,
      inkAbove: lines.length ? box[1] - Math.min(...lines.map((l) => l[0])) : undefined,
      scrollW: inner.scrollWidth,
      clientW: node.clientWidth,
      auto: auto.has(id),
      wraps: !/^(pre|nowrap)$/.test(getComputedStyle(inner).whiteSpace),
    }))
      found.push({ id, ...p })
    texts.push({ id, text, opacity, turn, lines })
  }
  if (overlaps) found.push(...overlapProblems(texts, gap ?? null, accepted ?? []))
  return {
    texts: texts.length,
    found: found.map((p) => ({
      ...p,
      text: (facts.get(p.id)?.text ?? '').slice(0, 80),
      box: (facts.get(p.id)?.box ?? []).map(Math.round),
    })),
    page: [pageBox.width, pageBox.height],
  }
}

/**
 * the ids of the texts whose box grows with their text (the harness's own rule), or that a
 * layout hugs: the layout engine sizes such a box to the line boxes of its text, so ink of a
 * font that sets tighter than its lines runs past it and nothing clips it
 */
export function autoHeightIds(elements, ids = []) {
  for (const el of elements) {
    if (el.type === 'text' && (el.autoHeight !== false || el.layout?.height === 'hug'))
      ids.push(el.id)
    if (el.type === 'group') autoHeightIds(el.children, ids)
  }
  return ids
}
