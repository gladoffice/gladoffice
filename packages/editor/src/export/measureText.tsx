import { renderToStaticMarkup } from 'react-dom/server'
import { ElementNode } from '../components/canvas/renderers'
import type { TextElement } from '../types'
import type { TextLine } from './svg'

/**
 * Lines of a text element exactly as the browser wraps them: the element is rendered
 * off-screen with the canvas renderer, then every character's box is read back.
 * Characters on the same row form a line; a horizontal jump (list marker → item) starts
 * a new segment. Positions are in the element's own pixels, y on the baseline.
 * Fonts must already be loaded (`document.fonts.ready`).
 */
export function measureTextLines(el: TextElement): TextLine[] {
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none;z-index:-1'
  host.innerHTML = renderToStaticMarkup(
    <ElementNode
      el={{ ...el, x: 0, y: 0, rotation: 0, opacity: 1, animation: undefined, link: undefined }}
    />,
  )
  document.body.appendChild(host)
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

    type Row = { top: number; segs: { x: number; right: number; text: string; node: Text }[] }
    const rows: Row[] = []
    let ascent: number | null = null
    for (const node of texts) {
      const s = node.data
      for (let i = 0; i < s.length; ) {
        const len = (s.codePointAt(i) ?? 0) > 0xffff ? 2 : 1
        const ch = s.slice(i, i + len)
        const r = ch === '\n' ? null : charRect(node, i, len)
        i += len
        if (!r || (r.width === 0 && r.height === 0)) continue
        if (ascent === null) ascent = baseline - r.top
        let row = rows[rows.length - 1]
        if (!row || r.top > row.top + r.height * 0.5) {
          row = { top: r.top, segs: [] }
          rows.push(row)
        }
        let seg = row.segs[row.segs.length - 1]
        if (
          !seg ||
          r.left - seg.right > el.fontSize * 0.6 ||
          (seg.node !== node && r.left - seg.right > 1)
        ) {
          seg = { x: r.left, right: r.right, text: '', node }
          row.segs.push(seg)
        }
        seg.text += ch
        seg.right = Math.max(seg.right, r.right)
      }
    }
    return rows.map((row) => ({
      y: row.top - origin.top + (ascent ?? el.fontSize * 0.8),
      segments: row.segs
        .map((s) => ({ x: s.x - origin.left, text: s.text.replace(/\s+$/, '') }))
        .filter((s) => s.text),
    }))
  } finally {
    host.remove()
  }
}
