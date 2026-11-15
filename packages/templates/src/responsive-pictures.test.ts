// SPDX-License-Identifier: MIT
// Pictures in website templates stay visible below desktop (docs/spec/auto-layout.md, Sizing:
// a group with no content in flow keeps its design proportions; Converter: set-in pictures).
// Owner bug report, 2026-10-31.
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { estimateTextHeight } from '@gladoffice/artboard/layout/cut'
import { resolveLayout } from '@gladoffice/artboard/layout/resolve'
import type { CanvasElement, Template } from '@gladoffice/artboard/types'

const DIR = new URL('../templates/', import.meta.url)
const WIDTHS = [672, 390]

/** the pictures of a page that resolve to no area at a tablet or phone width */
function collapsedPictures(t: Template): string[] {
  const out: string[] = []
  for (const page of t.pages) {
    if (!page.autoLayout) continue
    const pictures: CanvasElement[] = []
    const walk = (els: CanvasElement[]) => {
      for (const e of els) {
        if ((e.type === 'image' || e.type === 'media') && e.width > 0 && e.height > 0)
          pictures.push(e)
        if (e.type === 'group') walk(e.children)
      }
    }
    walk(page.elements)
    if (!pictures.length) continue
    for (const width of WIDTHS) {
      const { boxes } = resolveLayout(page, width, estimateTextHeight, { designWidth: t.width })
      for (const p of pictures) {
        const b = boxes.get(p.id)
        if (b && !b.hidden && (b.width < 1 || b.height < 1))
          out.push(`${page.id}/${p.id} at ${width}px`)
      }
    }
  }
  return out
}

describe('responsive pictures', () => {
  it('no website picture collapses at tablet or phone widths', () => {
    const bad: string[] = []
    for (const f of readdirSync(DIR).filter(
      (n) => n.startsWith('website-') && n.endsWith('.json'),
    )) {
      const id = f.slice(0, -5)
      const t = JSON.parse(readFileSync(new URL(f, DIR), 'utf8')) as Template
      for (const c of collapsedPictures(t)) bad.push(`${id} ${c}`)
    }
    expect(bad, bad.slice(0, 40).join('\n')).toEqual([])
  }, 300_000)
})
