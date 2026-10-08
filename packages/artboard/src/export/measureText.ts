// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import { flushSync, mount, unmount } from 'svelte'
import ElementNode from '../components/canvas/ElementNode.svelte'
import type { TextElement } from '../types'
import type { TextLine } from './svg'

/** one character's box as the browser laid it out; `source` = which text node it came from */
export interface Glyph {
  ch: string
  left: number
  right: number
  top: number
  height: number
  source: number
}

/**
 * Glyphs (in text order) → rows → segments. A row starts when the glyph drops below the
 * current one; a segment breaks on a horizontal jump (either direction, so right-to-left
 * text — whose glyphs move leftwards — stays one segment) or a new text node with a gap.
 * A segment's `left` is its leftmost glyph, where the drawn text must start.
 */
export function groupGlyphs(
  glyphs: Glyph[],
  fontSize: number,
): { top: number; segs: { left: number; right: number; text: string }[] }[] {
  type Seg = { left: number; right: number; text: string; source: number }
  const rows: { top: number; segs: Seg[] }[] = []
  for (const g of glyphs) {
    let row = rows[rows.length - 1]
    if (!row || g.top > row.top + g.height * 0.5) {
      row = { top: g.top, segs: [] }
      rows.push(row)
    }
    const seg = row.segs[row.segs.length - 1]
    const gap = seg ? Math.max(g.left - seg.right, seg.left - g.right) : 0
    if (!seg || gap > fontSize * 0.6 || (seg.source !== g.source && gap > 1)) {
      row.segs.push({ left: g.left, right: g.right, text: g.ch, source: g.source })
    } else {
      seg.text += g.ch
      seg.left = Math.min(seg.left, g.left)
      seg.right = Math.max(seg.right, g.right)
    }
  }
  return rows.map((r) => ({
    top: r.top,
    segs: r.segs.map(({ left, right, text }) => ({ left, right, text })),
  }))
}

/**
 * Lines of a text element exactly as the browser wraps them: the element is rendered
 * off-screen with the canvas renderer, then every character's box is read back.
 * Characters on the same row form a line; a horizontal jump (list marker → item) starts
 * a new segment. Positions are in the element's own pixels, y on the baseline.
 * Fonts must already be loaded (`document.fonts.ready`).
 */
export function measureTextLines(el: TextElement): TextLine[] {
  const host = document.createElement('div')
  host.className = 'gladoffice-artboard'
  host.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none;z-index:-1'
  document.body.appendChild(host)
  const app = mount(ElementNode, {
    target: host,
    props: {
      el: { ...el, x: 0, y: 0, rotation: 0, opacity: 1, animation: undefined, link: undefined },
    },
  })
  flushSync()
  try {
    const box = host.firstElementChild as HTMLElement
    const origin = box.getBoundingClientRect()
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    const texts: Text[] = []
    while (walker.nextNode()) texts.push(walker.currentNode as Text)
    if (!texts.length) return []

    const range = document.createRange()
    const charRect = (node: Text, i: number, len: number) => {
      range.setStart(node, i)
      range.setEnd(node, i + len)
      const rects = range.getClientRects()
      return rects.length ? rects[rects.length - 1] : null
    }

    // ascent: a zero-size inline-block sits on the baseline of the first line
    const probe = document.createElement('span')
    probe.style.cssText = 'display:inline-block;width:0;height:0'
    texts[0].parentNode?.insertBefore(probe, texts[0])
    const baseline = probe.getBoundingClientRect().bottom
    probe.remove()

    const glyphs: Glyph[] = []
    texts.forEach((node, source) => {
      const s = node.data
      for (let i = 0; i < s.length;) {
        const len = (s.codePointAt(i) ?? 0) > 0xffff ? 2 : 1
        const ch = s.slice(i, i + len)
        const r = ch === '\n' ? null : charRect(node, i, len)
        i += len
        if (!r || (r.width === 0 && r.height === 0)) continue
        glyphs.push({ ch, left: r.left, right: r.right, top: r.top, height: r.height, source })
      }
    })
    const rows = groupGlyphs(glyphs, el.fontSize)
    const ascent = glyphs.length ? baseline - glyphs[0].top : null
    return rows.map((row) => ({
      y: row.top - origin.top + (ascent ?? el.fontSize * 0.8),
      segments: row.segs
        .map((s) => ({ x: s.left - origin.left, text: s.text.replace(/\s+$/, '') }))
        .filter((s) => s.text),
    }))
  } finally {
    void unmount(app)
    host.remove()
  }
}
