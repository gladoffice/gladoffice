// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { flushSync, mount, unmount } from 'svelte'
import { shownCase } from '@gladoffice/platform/text-case'
import ElementNode from '../components/canvas/ElementNode.svelte'
import type { TextElement, TextRunStyle } from '../types'
import type { TextLine } from './svg'

/** one character's box as the browser laid it out; `source` = which text node it came from */
export interface Glyph {
  ch: string
  left: number
  right: number
  top: number
  height: number
  source: number
  /** the run style the glyph is drawn in (`data-run` of its span; absent = the base) */
  run?: string
  /** distance from the glyph box top to the baseline (known per run font) */
  ascent?: number
}

/**
 * Glyphs (in text order) → rows → segments. A row starts when the glyph's baseline drops
 * below the current one; a segment breaks on a horizontal jump (either direction, so
 * right-to-left text — whose glyphs move leftwards — stays one segment), a new text node
 * with a gap, or another run style. A segment's `left` is its leftmost glyph, where the
 * drawn text must start.
 */
export function groupGlyphs(
  glyphs: Glyph[],
  fontSize: number,
): {
  top: number
  baseline: number
  segs: { left: number; right: number; text: string; run?: string }[]
}[] {
  type Seg = { left: number; right: number; text: string; source: number; run?: string }
  const rows: { top: number; baseline: number; segs: Seg[] }[] = []
  for (const g of glyphs) {
    const baseline = g.top + (g.ascent ?? 0)
    let row = rows[rows.length - 1]
    if (!row || baseline > row.baseline + g.height * 0.5) {
      row = { top: g.top, baseline, segs: [] }
      rows.push(row)
    }
    const seg = row.segs[row.segs.length - 1]
    const gap = seg ? Math.max(g.left - seg.right, seg.left - g.right) : 0
    if (!seg || gap > fontSize * 0.6 || (seg.source !== g.source && gap > 1) || seg.run !== g.run) {
      row.segs.push({ left: g.left, right: g.right, text: g.ch, source: g.source, run: g.run })
    } else {
      seg.text += g.ch
      seg.left = Math.min(seg.left, g.left)
      seg.right = Math.max(seg.right, g.right)
    }
  }
  return rows.map((r) => ({
    top: r.top,
    baseline: r.baseline,
    segs: r.segs.map(({ left, right, text, run }) => ({ left, right, text, run })),
  }))
}

/**
 * Lines of a text element exactly as the browser wraps them: the element is rendered
 * off-screen with the canvas renderer, then every character's box is read back.
 * Characters on the same row form a line; a horizontal jump (list marker → item) or a new
 * run style starts a new segment, which carries the run's overrides. Positions are in the
 * element's own pixels, y on the baseline. Fonts must already be loaded
 * (`document.fonts.ready`).
 */
export function measureTextLines(el: TextElement): TextLine[] {
  const host = document.createElement('div')
  host.className = 'gladoffice-artboard'
  // the spacing between scripts is the page's, not the interface's (packages/ui/src/tokens.css)
  host.dataset.artboardPage = ''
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

    // the run each text node draws in, and that run font's ascent (box top → baseline)
    const runOf = (node: Text) =>
      node.parentElement?.closest<HTMLElement>('[data-run]')?.dataset.run ?? undefined
    const textBox = (box.querySelector('[data-el-type] > div') ?? box) as HTMLElement
    const ascents = new Map<string | undefined, number | undefined>()
    const ascentOf = (node: Text): number | undefined => {
      const run = runOf(node)
      if (ascents.has(run)) return ascents.get(run)
      // a zero-size inline-block sits on the baseline; measured apart from the real lines
      const sample = document.createElement('div')
      const span = document.createElement('span')
      const runSpan = node.parentElement?.closest<HTMLElement>('[data-run]')
      if (runSpan) span.style.cssText = runSpan.style.cssText
      const probe = document.createElement('span')
      probe.style.cssText = 'display:inline-block;width:0;height:0'
      span.append('x', probe)
      sample.append(span)
      textBox.append(sample)
      range.selectNodeContents(span.firstChild!)
      const top = range.getBoundingClientRect().top
      const value = probe.getBoundingClientRect().bottom - top
      sample.remove()
      const ascent = Number.isFinite(value) && value > 0 ? value : undefined
      ascents.set(run, ascent)
      return ascent
    }

    const glyphs: Glyph[] = []
    texts.forEach((node, source) => {
      const s = node.data
      const shown = shownCase(node)
      const run = runOf(node)
      const ascent = ascentOf(node) ?? el.fontSize * 0.8
      for (let i = 0; i < s.length;) {
        const len = (s.codePointAt(i) ?? 0) > 0xffff ? 2 : 1
        const ch = s.slice(i, i + len)
        const drawn = shown?.[i] ?? ch
        const r = ch === '\n' ? null : charRect(node, i, len)
        i += len
        if (!r || (r.width === 0 && r.height === 0)) continue
        glyphs.push({
          ch: drawn,
          left: r.left,
          right: r.right,
          top: r.top,
          height: r.height,
          source,
          run,
          ascent,
        })
      }
    })
    const rows = groupGlyphs(glyphs, el.fontSize)
    const lines: TextLine[] = rows.map((row) => ({
      y: row.baseline - origin.top,
      segments: row.segs
        .map((s) => ({
          x: s.left - origin.left,
          text: s.text.replace(/\s+$/, ''),
          ...(s.run ? { style: parseRun(s.run) } : {}),
        }))
        .filter((s) => s.text),
    }))
    for (const img of box.querySelectorAll<HTMLImageElement>('[data-list-marker] img')) {
      const { left, bottom, width, height } = img.getBoundingClientRect()
      lines.push({
        y: bottom - origin.top,
        segments: [{ x: left - origin.left, text: '', image: img.src, width, height }],
      })
    }
    return lines
  } finally {
    void unmount(app)
    host.remove()
  }
}

function parseRun(data: string): TextRunStyle {
  try {
    return JSON.parse(data) as TextRunStyle
  } catch {
    return {}
  }
}
