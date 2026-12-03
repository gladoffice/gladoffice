// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, GroupElement, Page } from '../../types'
import { createDocument, createImage, createShape, createText } from '../../utils/factory'
import { setOverride } from '../../layout/breakpoints'
import { arrangeHoneycomb, HEX_RATIO } from '../../utils/honeycomb'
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

/** the hive export's own rules: every one names `.gl-hive` */
const hiveCssOf = (out: string) =>
  out
    .split('\n')
    .filter((l) => l.includes('gl-hive') && !l.includes('<'))
    .join('\n')

/**
 * The desktop boxes the CSS gives hive `g`, in design px (jsdom lays nothing out): the grid's
 * width, a track (a column pitch), a picture or shape cell's width, and the room under the
 * grid. Percentage padding resolves against the group's box, the grid's containing block.
 */
function desktopBoxes(out: string, g: GroupElement) {
  const css = out.slice(out.indexOf(`[data-el-id="${g.id}"]{height:auto`)).split('@media')[0]!
  const pct = (re: RegExp) => Number(css.match(re)?.[1] ?? Number.NaN) / 100
  const span = css.match(/\.gl-hive\{width:([\d.-]+)%!important/)
  const grid = (span ? Number(span[1]) / 100 : 1) * g.width
  const track = pct(/grid-template-columns:repeat\(\d+,([\d.]+)%\)/) * grid
  const tile = pct(/\.gl-hive>\*\{width:([\d.]+)%/) * track
  const below = pct(/padding-bottom:([\d.]+)%?[;}]/) * g.width
  return { grid, track, tile, below }
}

describe('a hive in the CSS export (docs/spec/auto-layout.md, Honeycomb)', () => {
  it('a hive exports as a CSS grid with interlocking rows', () => {
    const doc = hiveSite(7, 3)
    const out = html(doc)
    expect(out).toContain('gl-hive')
    // three tracks a column pitch wide: the cells' editor pitch and size
    const g = doc.pages[0]!.elements.find((e) => e.id === 'hive') as GroupElement
    const [c0, c1] = g.children
    const boxes = desktopBoxes(out, g)
    expect(out).toMatch(/grid-template-columns:repeat\(3,[\d.]+%\)/)
    expect(boxes.track).toBeCloseTo(c1!.x - c0!.x, 1)
    expect(boxes.tile).toBeCloseTo(c0!.width, 1)
    // the last row (the seventh cell) has no lower cell: no half row below it
    expect(boxes.below).toBe(0)
    // each cell has its own slot; every second cell of a row moves half a row down
    expect(out).toMatch(/\[data-el-id="c0"\]\{grid-area:1\/1;translate:none\}/)
    expect(out).toMatch(/\[data-el-id="c1"\]\{grid-area:1\/2;translate:0 [\d.]+%\}/)
    expect(out).toMatch(/\[data-el-id="c4"\]\{grid-area:2\/2;translate:0 [\d.]+%\}/)
    // no script lays it out
    expect(out).not.toMatch(/<script[^>]*>[^<]*gl-hive/)
  })

  it('a hive collapses to two columns on a tablet and one on a phone', () => {
    const out = html(hiveSite(7, 3))
    expect(media(out, '1023.98', 'gl-hive')).toMatch(/repeat\(2,[\d.]+%\)/)
    const tablet = media(out, '1023.98', 'gl-hive')
    expect(tablet).toMatch(/\[data-el-id="c2"\]\{grid-area:2\/1;translate:none\}/)
    expect(tablet).toMatch(/\[data-el-id="c3"\]\{grid-area:2\/2;translate:0 [\d.]+%\}/)
    const phone = media(out, '639.98', 'gl-hive')
    expect(phone).toMatch(/grid-template-columns:minmax\(0,1fr\)/)
    expect(phone).toMatch(/grid-area:auto;translate:none/)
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

  it('a hidden cell keeps its place in the hive', () => {
    const doc = hiveSite(6, 3)
    const hive = doc.pages[0]!.elements.find((e) => e.id === 'hive') as GroupElement
    hive.children[0]!.hidden = true
    const out = html(doc)
    const page = new DOMParser().parseFromString(out, 'text/html')
    const grid = page.querySelector('.gl-hive')!
    expect(grid).not.toBeNull()
    // the visible cells keep their own slots; the hidden one has no node and no rule
    expect(grid.children[0]!.getAttribute('data-el-id')).toBe('c1')
    expect(out).toMatch(/\[data-el-id="c1"\]\{grid-area:1\/2;/)
    expect(out).not.toMatch(/\[data-el-id="c0"\]\{grid-area/)
  })

  it('a hive inside a hive lays out as a grid too', () => {
    const doc = hiveSite(3, 3)
    const page = doc.pages[0]! as Page
    const more = [0, 1].map((i) =>
      Object.assign(createShape({ x: 600 + i * 200, y: 900, width: 100, height: 100 }), {
        id: `o${i}`,
      }),
    )
    page.elements.push(...more)
    arrangeHoneycomb(page, ['hive', 'o0', 'o1'], { columns: 3, gap: 12 }, 'outer')
    const out = new DOMParser().parseFromString(html(doc), 'text/html')
    expect(out.querySelectorAll('.gl-hive')).toHaveLength(2)
  })

  it('a hive of labels takes its cell size from their pitch, and staggers them by margin', () => {
    const doc = createDocument({ name: 'Site', width: 1440, height: 800 })
    doc.kind = 'site'
    const page = doc.pages[0]! as Page
    page.elements = [0, 1, 2].map((i) =>
      Object.assign(createText({ text: 'Hi', x: i * 30, y: 0, width: 20, height: 20 }), {
        id: `t${i}`,
      }),
    )
    const box = { x: 0, y: 0, width: 500 }
    arrangeHoneycomb(page, ['t0', 't1', 't2'], { columns: 3, gap: 0, box }, 'hive')!.layout = {
      width: 'fixed',
      height: 'ratio',
    }
    page.autoLayout = {
      direction: 'column',
      gap: 24,
      padding: { t: 40, r: 120, b: 40, l: 120 },
      align: 'start',
      justify: 'start',
    }
    const out = html(doc)
    const rule = (id: string) =>
      out.match(
        new RegExp(`\\[data-el-id="${id}"\\]\\{width:([\\d.]+)%!important;[^}]*margin:([\\d.-]+)%`),
      )!
    // cells are 200 px (500 px across three columns), a track 150 px: a label 20/150 of it
    expect(Number(rule('t0')[1])).toBeCloseTo((20 / 150) * 100, 2)
    // the second label sits half a row lower by its top margin, never by a translate of
    // its own height
    const top = (90 / 150) * 100
    expect(Number(rule('t0')[2])).toBeCloseTo(top, 2)
    expect(Number(rule('t1')[2])).toBeCloseTo(top + ((HEX_RATIO * 200) / 2 / 150) * 100, 2)
    expect(out).toMatch(/\[data-el-id="t1"\]\{[^}]*translate:none!important/)
    // the grid spans the whole hive (500 px), wider than the labels' own box, and starts at
    // its first cell (90 px left of and above the first label)
    const g = page.elements[0] as GroupElement
    const grid = out.match(
      /\.gl-hive\{width:([\d.-]+)%!important;margin:([\d.-]+)% 0 0 ([\d.-]+)%!important\}/,
    )!
    expect(g.width).toBeLessThan(400)
    expect(Number(grid[1])).toBeCloseTo((500 / g.width) * 100, 2)
    expect(Number(grid[2])).toBeCloseTo((-90 / g.width) * 100, 2)
    expect(Number(grid[3])).toBeCloseTo((-90 / g.width) * 100, 2)
    // the boxes that gives: 150 px tracks, 20 px labels, half a 200 px cell's row below
    const boxes = desktopBoxes(out, g)
    expect(boxes.grid).toBeCloseTo(500, 1)
    expect(boxes.track).toBeCloseTo(150, 1)
    expect((Number(rule('t0')[1]) / 100) * boxes.track).toBeCloseTo(20, 1)
    expect(boxes.below).toBeCloseTo((HEX_RATIO * 200) / 2, 1)
    // below desktop the hive fits its box again
    expect(media(out, '1023.98', 'gl-hive')).toMatch(
      /\.gl-hive\{width:100%!important;margin:0!important\}/,
    )
  })

  it('a drawn path in a hive keeps its own size', () => {
    const doc = hiveSite(3, 3)
    const hive = doc.pages[0]!.elements.find((e) => e.id === 'hive') as GroupElement
    hive.children.push(
      Object.assign(createShape({ x: 0, y: 0, width: 90, height: 20 }), {
        id: 'pth',
        path: 'M0 0L90 20',
      }),
    )
    const out = html(doc)
    // its width a share of its track, its height kept by its designed 90:20 ratio
    expect(out).toMatch(
      /\.gl-hive>\[data-el-id="pth"\]\{width:[\d.]+%!important;aspect-ratio:90\/20;/,
    )
  })

  it('a cell hidden on desktop and shown on a tablet keeps its slot on desktop', () => {
    const doc = hiveSite(6, 3)
    const hive = doc.pages[0]!.elements.find((e) => e.id === 'hive') as GroupElement
    hive.children[0] = setOverride({ ...hive.children[0]!, hidden: true }, 'tablet', {
      hidden: false,
    })
    const out = html(doc)
    const page = new DOMParser().parseFromString(out, 'text/html')
    // the node is there for the tablet; on desktop the flow hides it and the next cell keeps
    // its own slot, so nothing moves into the empty one
    expect(page.querySelector('.gl-hive')!.children[0]!.getAttribute('data-el-id')).toBe('c0')
    expect(out).toMatch(/\[data-el-id="c1"\]\{grid-area:1\/2;translate:0 [\d.]+%\}/)
    // the hive never sets a cell's display or visibility: the flow's hide rules stay
    // in charge (an entrance's hidden state, a status bar, a hidden hive's links)
    expect(hiveCssOf(out)).not.toMatch(/visibility|display:(?!grid)/)
  })

  it("an app's hive follows the app's breakpoints, its columns kept below the tablet range", () => {
    const doc = hiveSite(6, 3)
    doc.kind = 'app'
    const hive = doc.pages[0]!.elements.find((e) => e.id === 'hive') as GroupElement
    hive.children[1] = setOverride(hive.children[1]!, 'tablet', { hidden: true })
    const files = buildHtmlFiles(doc, 'app')
    const out = [...files.entries()].find(([k]) => k.endsWith('.html'))![1] as string
    const css = hiveCssOf(out)
    // two columns in the app's tablet range, nothing for a site's phone widths
    const tablet = out
      .split('@media (min-width:600px) and (max-width:1023.98px){')
      .slice(1)
      .map((b) => b.split('\n}')[0]!)
      .join('\n')
    expect(tablet).toMatch(/grid-template-columns:repeat\(2,[\d.]+%\)/)
    // a cell hidden on a tablet leaves its slot: the next cell keeps its own
    expect(tablet).toMatch(/\[data-el-id="c2"\]\{grid-area:2\/1;translate:none\}/)
    expect(media(out, '639.98', 'gl-hive')).toBe('')
    expect(css).not.toMatch(/visibility|display:(?!grid)/)
  })

  it("a hive's permanently hidden cells get no rules", () => {
    const doc = hiveSite(6, 3)
    const hive = doc.pages[0]!.elements.find((e) => e.id === 'hive') as GroupElement
    for (const c of hive.children.slice(1)) c.hidden = true
    const css = hiveCssOf(html(doc))
    expect(css).toContain('[data-el-id="c0"]')
    for (const c of hive.children.slice(1)) expect(css).not.toContain(`[data-el-id="${c.id}"]`)
  })

  it('a hive whose last row has one cell reserves no half row below it', () => {
    const doc = createDocument({ name: 'Site', width: 1440, height: 800 })
    doc.kind = 'site'
    const page = doc.pages[0]! as Page
    page.elements = ['a', 'b', 'c'].map((id, i) =>
      Object.assign(createShape({ x: i * 120, y: 0, width: 100, height: 100 }), { id }),
    )
    const box = { x: 0, y: 0, width: 175 + 13.4 * HEX_RATIO }
    const g = arrangeHoneycomb(page, ['a', 'b', 'c'], { columns: 2, gap: 13.4, box }, 'hive')!
    g.layout = { width: 'fixed', height: 'ratio' }
    page.autoLayout = {
      direction: 'column',
      gap: 24,
      padding: { t: 40, r: 120, b: 40, l: 120 },
      align: 'start',
      justify: 'start',
    }
    const out = html(doc)
    const boxes = desktopBoxes(out, g)
    // rows: a tile and its bottom margin (the row pitch); the last row only its tile
    const margin = Number(
      /\.gl-hive>\*\{width:[\d.]+%!important;margin:0 0 ([\d.-]+)%/.exec(out)![1],
    )
    const pitch = boxes.tile + (margin / 100) * boxes.track
    expect(out).toMatch(
      /\[data-el-id="c"\]\{grid-area:2\/1;translate:none;margin-bottom:0!important\}/,
    )
    expect(boxes.below).toBe(0)
    expect(pitch + boxes.tile + boxes.below).toBeCloseTo(g.height, 1)
  })

  it('a link in a hive hidden on a tablet stays hidden there', () => {
    const doc = hiveSite(3, 3)
    const page = doc.pages[0]! as Page
    const inner = page.elements.find((e) => e.id === 'hive') as GroupElement
    inner.children[1] = setOverride(
      { ...inner.children[1]!, hidden: true, link: { url: 'https://example.com' } } as never,
      'tablet',
      { hidden: false },
    )
    const more = [0, 1].map((i) =>
      Object.assign(createShape({ x: 600 + i * 200, y: 900, width: 100, height: 100 }), {
        id: `o${i}`,
      }),
    )
    page.elements.push(...more)
    const outer = arrangeHoneycomb(page, ['hive', 'o0', 'o1'], { columns: 3, gap: 12 }, 'outer')!
    outer.children[0] = setOverride(outer.children[0]!, 'tablet', { hidden: true })
    const out = html(doc)
    // on a tablet the flow hides the inner hive, link and all (display:none takes the
    // subtree), and no hive rule shows anything again
    const tablet = out
      .split('@media (max-width:1023.98px){')
      .slice(1)
      .map((b) => b.split('\n}')[0]!)
      .join('\n')
    expect(tablet).toMatch(/(^|[\s,}])\[data-el-id="hive"\]\{[^}]*display:none/)
    expect(hiveCssOf(out)).not.toMatch(/visibility|display:(?!grid)/)
  })

  it('a short hive keeps its pitch and cell size in the export', () => {
    const doc = createDocument({ name: 'Site', width: 1440, height: 800 })
    doc.kind = 'site'
    const page = doc.pages[0]! as Page
    page.elements = ['a', 'b', 'c'].map((id, i) =>
      Object.assign(createShape({ x: i * 40, y: 0, width: 30, height: 30 }), { id }),
    )
    const box = { x: 0, y: 0, width: 100, height: 15 }
    const g = arrangeHoneycomb(page, ['a', 'b', 'c'], { columns: 2, gap: 10, box }, 'hive')!
    g.layout = { width: 'fixed', height: 'ratio' }
    page.autoLayout = {
      direction: 'column',
      gap: 24,
      padding: { t: 40, r: 120, b: 40, l: 120 },
      align: 'start',
      justify: 'start',
    }
    const [a, b] = g.children
    const boxes = desktopBoxes(html(doc), g)
    // the gap is wider than a cell: the pitch is more than a cell, never squeezed to fit
    expect(boxes.track).toBeCloseTo(b!.x - a!.x, 1)
    expect(boxes.tile).toBeCloseTo(a!.width, 1)
  })
})
