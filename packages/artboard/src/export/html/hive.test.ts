// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, GroupElement, Page } from '../../types'
import { createDocument, createImage, createShape, createText } from '../../utils/factory'
import { arrangeHoneycomb } from '../../utils/honeycomb'
import { buildHtmlFiles } from './bundle'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** a website page: a heading over a hive of `n` cells (pictures, then shapes) */
function hiveSite(n: number, columns: number): ArtboardDocument {
  const doc = createDocument({ name: 'Site', width: 1440, height: 1200 })
  doc.kind = 'site'
  const page = doc.pages[0]! as Page
  const cells = Array.from({ length: n }, (_, i) =>
    Object.assign(
      i % 2
        ? createShape({ x: 100 + i * 10, y: 200, width: 100, height: 100, fill: '#e0a030' })
        : createImage({ src: PNG, x: 100 + i * 10, y: 200, width: 100, height: 100 }),
      { id: `c${i}` },
    ),
  )
  page.elements = [
    Object.assign(createText({ text: 'Our team', x: 120, y: 60, width: 600 }), { id: 'h' }),
    ...cells,
  ]
  const hive = arrangeHoneycomb(
    page,
    cells.map((c) => c.id),
    { columns, gap: 12, box: { x: 120, y: 160, width: 1200, height: 2000 } },
    'hive',
  )!
  hive.layout = { width: 'fixed', height: 'ratio' }
  page.autoLayout = {
    direction: 'column',
    gap: 24,
    padding: { t: 40, r: 120, b: 40, l: 120 },
    align: 'start',
    justify: 'start',
  }
  return doc
}

const html = (doc: ArtboardDocument) => buildHtmlFiles(doc, 'site').get('index.html') as string
/** the body of the first `@media (max-width:<w>px)` block holding `needle` */
const media = (out: string, w: string, needle: string) =>
  out
    .split(`@media (max-width:${w}px){`)
    .slice(1)
    .map((b) => b.split('\n}')[0]!)
    .find((b) => b.includes(needle)) ?? ''

describe('a hive in the CSS export (docs/spec/auto-layout.md, Honeycomb)', () => {
  it('a hive exports as a CSS grid with interlocking rows', () => {
    const out = html(hiveSite(7, 3))
    expect(out).toContain('gl-hive')
    expect(out).toMatch(/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
    // every second cell of a three-cell row moves half a row down
    expect(out).toMatch(/:nth-child\(3n\+2\)\{translate:0 [\d.]+%\}/)
    // no script lays it out
    expect(out).not.toMatch(/<script[^>]*>[^<]*gl-hive/)
  })

  it('a hive collapses to two columns on a tablet and one on a phone', () => {
    const out = html(hiveSite(7, 3))
    expect(media(out, '1023.98', 'gl-hive')).toMatch(/repeat\(2,minmax\(0,1fr\)\)/)
    expect(media(out, '1023.98', 'gl-hive')).toMatch(/:nth-child\(2n\+2\)\{translate:0 [\d.]+%\}/)
    const phone = media(out, '639.98', 'gl-hive')
    expect(phone).toMatch(/grid-template-columns:minmax\(0,1fr\)/)
    expect(phone).toMatch(/translate:none/)
  })

  it('a hive overrides the cells’ own margins, and keeps any other cell its size', () => {
    const doc = hiveSite(3, 3)
    const hive = doc.pages[0]!.elements.find((e) => e.id === 'hive') as GroupElement
    hive.children.push(
      Object.assign(createText({ text: 'Hi', x: 0, y: 0, width: 40, height: 20 }), { id: 'tx' }),
    )
    const out = html(doc)
    // the inline `margin: 0px` of a flow child must not win over the hive's rows
    expect(out).toMatch(/\.gl-hive>\*\{width:[\d.]+%!important;margin:0 0 -[\d.]+%!important\}/)
    expect(out).toMatch(/\.gl-hive>\[data-el-id="tx"\]\{width:[\d.]+%!important;aspect-ratio:auto/)
  })

  it('a hostile element id cannot leave the style sheet', () => {
    const doc = hiveSite(3, 3)
    const hive = doc.pages[0]!.elements.find((e) => e.id === 'hive') as GroupElement
    hive.id = 'h"]{}</style><script>alert(1)</script>'
    hive.children[1]!.id = 'c"]</style><script>alert(2)</script>'
    const out = html(doc)
    // inside a quoted attribute the id is inert; in the style sheet it is escaped
    const page = new DOMParser().parseFromString(out, 'text/html')
    expect(page.querySelector('.gl-hive')).not.toBeNull()
    expect([...page.scripts].some((s) => s.textContent?.includes('alert('))).toBe(false)
    const css = [...page.querySelectorAll('style')].map((s) => s.textContent).join('\n')
    expect(css).toContain('.gl-hive{')
    expect(css).not.toContain('<')
  })

  it("a hive's pictures keep their hexagon as a stretched mask", () => {
    const out = html(hiveSite(3, 3))
    const doc = new DOMParser().parseFromString(out, 'text/html')
    const clip = doc.querySelector<HTMLElement>('[data-el-id="c0"] [data-image-clip]')!
    expect(clip.getAttribute('style')).toMatch(/mask:/)
    expect(clip.getAttribute('style')).not.toMatch(/clip-path:\s*path\(/)
  })
})
