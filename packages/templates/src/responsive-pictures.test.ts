// SPDX-License-Identifier: MIT
// Pictures in website templates stay visible below desktop (docs/spec/auto-layout.md, Sizing:
// a group with no content in flow keeps its design proportions). Owner bug report, 2026-10-31.
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { estimateTextHeight } from '../../artboard/src/layout/cut'
import { resolveLayout } from '../../artboard/src/layout/resolve'
import type { CanvasElement, Template } from '../../artboard/src/types'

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
        if ((e.type === 'image' || e.type === 'media') && e.width > 0 && e.height > 0) pictures.push(e)
        if (e.type === 'group') walk(e.children)
      }
    }
    walk(page.elements)
    if (!pictures.length) continue
    for (const width of WIDTHS) {
      const { boxes } = resolveLayout(page, width, estimateTextHeight, { designWidth: t.width })
      for (const p of pictures) {
        const b = boxes.get(p.id)
        if (b && !b.hidden && (b.width < 1 || b.height < 1)) out.push(`${page.id}/${p.id} at ${width}px`)
      }
    }
  }
  return out
}

/**
 * Known, of another kind (TODO.md): a section with content in flow whose picture is an absolute
 * ground set in from the top or bottom by design px (or both sides); where the section hugs
 * a short text below desktop the insets leave the picture no room. The picture wants to be in
 * flow below desktop (a converter or template fix), not a proportion rule.
 */
const KNOWN = new Set([
  'website-a-map-before-a-viewing-g30960',
  'website-crane-cloud-sijo-stay-g30171',
  'website-fangqiu-julebu-g30918',
  'website-front-row-lagos-g30600',
  'website-hong-kong-lantern-play-g6542',
  'website-know-your-normal-g33703',
  'website-liubai-qujing-shi-g30911',
  'website-osaka-acoustic-session-workshop-g6106',
  'website-parcel-route-studio-g8073',
  'website-sora-no-yohaku-g30603',
  'website-terra-in-festa-g30150',
  'website-toh-chao-g30924',
  'website-zhuying-archery-g30168',
])

describe('responsive pictures', () => {
  it('no website picture collapses at tablet or phone widths', () => {
    const bad: string[] = []
    const known: string[] = []
    for (const f of readdirSync(DIR).filter((n) => n.startsWith('website-') && n.endsWith('.json'))) {
      const id = f.slice(0, -5)
      const t = JSON.parse(readFileSync(new URL(f, DIR), 'utf8')) as Template
      const found = collapsedPictures(t)
      if (KNOWN.has(id)) {
        if (found.length) known.push(id)
      } else for (const c of found) bad.push(`${id} ${c}`)
    }
    expect(bad, bad.slice(0, 40).join('\n')).toEqual([])
    // a fixed template leaves the list
    expect(known.sort()).toEqual([...KNOWN].sort())
  }, 300_000)
})
