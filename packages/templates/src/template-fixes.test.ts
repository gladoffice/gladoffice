// SPDX-License-Identifier: MIT
// Local fixes to single templates (docs/spec/README.md, owner decisions of 2026-10-25)
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

type El = {
  id: string
  x: number
  y: number
  width: number
  height: number
  rotation?: number
  children?: El[]
}
type Box = { left: number; top: number; right: number; bottom: number }

/** Page-space bounding box of every element on a page, rotation included. */
function boxes(elements: El[], ox = 0, oy = 0, out = new Map<string, Box>()) {
  for (const e of elements) {
    const x = ox + e.x
    const y = oy + e.y
    const r = ((e.rotation ?? 0) * Math.PI) / 180
    const hw = (Math.abs(Math.cos(r)) * e.width + Math.abs(Math.sin(r)) * e.height) / 2
    const hh = (Math.abs(Math.sin(r)) * e.width + Math.abs(Math.cos(r)) * e.height) / 2
    const cx = x + e.width / 2
    const cy = y + e.height / 2
    out.set(e.id, { left: cx - hw, top: cy - hh, right: cx + hw, bottom: cy + hh })
    if (e.children) boxes(e.children, x, y, out)
  }
  return out
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('template fixes', () => {
  it('g1238: the rotated studio photo clears the studio kicker and heading', () => {
    const url = new URL('../templates/website-hangul-shape-class-g1238.json', import.meta.url)
    const t = JSON.parse(readFileSync(url, 'utf8')) as { pages: { elements: El[] }[] }
    const b = boxes(t.pages[0]!.elements)
    for (const art of ['studio-img', 'studio-img-bottom-binding']) {
      for (const text of ['studio-eyebrow', 'studio-title']) {
        expect(overlaps(b.get(art)!, b.get(text)!), `${art} covers ${text}`).toBe(false)
      }
    }
  })

  it('gig-poster: the old screen-print id maps to risograph, and only posters keep gig-poster', () => {
    const map = JSON.parse(
      readFileSync(new URL('../../stylepick/data/template-id-map.json', import.meta.url), 'utf8'),
    ) as Record<string, { kind: string; to?: string }>
    expect(map['screen-print']).toEqual({ kind: 'alias', to: 'risograph' })
    const dir = new URL('../templates/', import.meta.url)
    const offenders: string[] = []
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.json')) continue
      const text = readFileSync(new URL(f, dir), 'utf8')
      if (!text.includes('"gig-poster"')) continue
      const t = JSON.parse(text) as { category: string; styles?: string[] }
      if (t.styles?.includes('gig-poster') && t.category !== 'poster') offenders.push(f)
    }
    expect(offenders).toEqual([])
  })
})
