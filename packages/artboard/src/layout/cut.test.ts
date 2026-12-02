// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasElement, Page } from '../types'
import { responsiveLayout, type RNode } from './cut'

let n = 0
const base = (x: number, y: number, width: number, height: number, more: object = {}) =>
  ({ id: `e${++n}`, x, y, width, height, rotation: 0, opacity: 1, ...more }) as never
const text = (x: number, y: number, w: number, h: number, more: object = {}): CanvasElement =>
  base(x, y, w, h, { type: 'text', text: 'Words', role: 'body', ...more })
const rect = (x: number, y: number, w: number, h: number, more: object = {}): CanvasElement =>
  base(x, y, w, h, { type: 'shape', shapeId: 'rect', ...more })
const pic = (x: number, y: number, w: number, h: number, more: object = {}): CanvasElement =>
  base(x, y, w, h, { type: 'image', src: '', role: 'picture', ...more })
const group = (
  x: number,
  y: number,
  w: number,
  h: number,
  children: CanvasElement[],
  more: object = {},
): CanvasElement => base(x, y, w, h, { type: 'group', children, ...more })
const page = (elements: CanvasElement[], height = 900): Page =>
  ({ id: 'p', background: '#fff', elements, height }) as Page

const layout = (els: CanvasElement[], rtl = false, height = 900) =>
  responsiveLayout(page(els, height), 1440, height, { rtl })

/** a node as a short string: leaves by id, rows [a b], cols (a b), box {bg: …}, canvas <…> */
function sketch(node: RNode | null): string {
  if (!node) return ''
  switch (node.kind) {
    case 'leaf':
      return node.id + (node.floaters.length ? `+${node.floaters.map((f) => f.id).join('+')}` : '')
    case 'rows':
      return `[${node.children.map(sketch).join(' ')}]`
    case 'cols':
      return `(${node.children.map(sketch).join(' ')})`
    case 'box':
      return `{${node.id}: ${sketch(node.inner)}}`
    case 'group':
      return `g${node.id}{${sketch(node.inner)}}`
    case 'canvas':
      return `<${node.ids.join(' ')}>`
  }
}

describe('responsive layout', () => {
  it('cuts a section into rows by vertical gaps', () => {
    const a = text(120, 100, 600, 80)
    const b = text(120, 220, 600, 120)
    const c = text(120, 380, 300, 40)
    const r = layout([a, b, c])
    expect(r.sections).toHaveLength(1)
    expect(sketch(r.sections[0]!.content)).toBe(`[${a.id} ${b.id} ${c.id}]`)
  })

  it('cuts a row into columns by horizontal gaps', () => {
    const h = text(120, 100, 560, 80)
    const p = text(120, 210, 560, 160)
    const img = pic(760, 80, 560, 400)
    expect(sketch(layout([h, p, img]).sections[0]!.content)).toBe(`([${h.id} ${p.id}] ${img.id})`)
  })

  it('a grid of cards becomes cards before rows of their parts', () => {
    const cards = [120, 560, 1000].flatMap((x) => [pic(x, 100, 320, 200), text(x, 320, 320, 40)])
    const s = sketch(layout(cards).sections[0]!.content)
    expect(s).toBe(
      `([${cards[0]!.id} ${cards[1]!.id}] [${cards[2]!.id} ${cards[3]!.id}] [${cards[4]!.id} ${cards[5]!.id}])`,
    )
  })

  it('columns run right to left on an rtl page', () => {
    const a = text(120, 100, 500, 100)
    const b = text(800, 100, 500, 100)
    expect(sketch(layout([a, b], true).sections[0]!.content)).toBe(`(${b.id} ${a.id})`)
  })

  it('a shape holding text is a box with padding', () => {
    const btn = rect(120, 100, 200, 56, { role: 'cta' })
    const label = text(140, 112, 160, 32, { role: 'cta' })
    const r = layout([btn, label])
    expect(sketch(r.sections[0]!.content)).toBe(`{${btn.id}: ${label.id}}`)
    expect(r.stuck).toEqual([])
  })

  it('texts whose boxes overlap stack in reading order', () => {
    const title = text(80, 190, 800, 380, {
      role: 'title',
      text: 'A long title\nover three\nlines',
      fontSize: 90,
    })
    const sub = text(85, 470, 760, 50, { role: 'subtitle' })
    const r = layout([sub, title])
    expect(sketch(r.sections[0]!.content)).toBe(`[${title.id} ${sub.id}]`)
    expect(r.stuck).toEqual([])
  })

  it('overlapping art stays a canvas', () => {
    const a = pic(100, 100, 400, 300)
    const b = pic(300, 250, 400, 300, { rotation: 8 })
    const r = layout([a, b])
    expect(sketch(r.sections[0]!.content)).toBe(`<${a.id} ${b.id}>`)
  })

  it('full-width background rects are a section ground', () => {
    const bg = rect(0, 0, 1440, 900)
    const t = text(120, 300, 600, 100, { role: 'title' })
    const r = layout([bg, t])
    expect(r.sections[0]!.ground).toEqual([bg.id])
    expect(sketch(r.sections[0]!.content)).toBe(t.id)
  })

  it('a small decoration over a picture rides on it', () => {
    const p = pic(120, 100, 600, 400)
    const sticker = rect(650, 80, 100, 100)
    const t = text(800, 100, 500, 200)
    expect(sketch(layout([p, sticker, t]).sections[0]!.content)).toBe(
      `(${p.id}+${sticker.id} ${t.id})`,
    )
  })

  it('role: section groups are sections', () => {
    const t1 = text(120, 100, 600, 80)
    const t2 = text(120, 100, 600, 80)
    const s1 = group(0, 0, 1440, 400, [t1], { role: 'section', section: 'hero' })
    const s2 = group(0, 400, 1440, 400, [t2], { role: 'section', section: 'features' })
    const r = layout([s2, s1], false, 800)
    expect(r.sections.map((s) => s.id)).toEqual([s1.id, s2.id])
    expect(r.sections[1]!.box.y).toBe(400)
    expect(sketch(r.sections[1]!.content)).toBe(t2.id)
  })

  it('bands without section groups are cut where nothing crosses', () => {
    const bg1 = rect(0, 0, 1440, 900)
    const t1 = text(120, 300, 600, 100)
    const bg2 = rect(0, 900, 1440, 700)
    const t2 = text(120, 1100, 600, 100)
    const r = layout([bg1, t1, bg2, t2], false, 1600)
    expect(r.sections).toHaveLength(2)
    expect(r.sections.map((s) => s.ground)).toEqual([[bg1.id], [bg2.id]])
  })

  it('a page converts cleanly when no reading text is in a canvas', () => {
    // a caption on turned pictures stays with them; on a plain picture it is a layer apart
    const a = pic(100, 100, 400, 300, { rotation: -4 })
    const caption = text(200, 200, 300, 40, { role: 'caption' })
    const b = pic(300, 250, 400, 300, { rotation: 6 })
    expect(layout([a, caption, b]).stuck).toEqual([caption.id])
    const plain = pic(100, 100, 600, 400)
    const over = text(150, 150, 300, 40, { role: 'title' })
    const r = layout([plain, over, text(400, 300, 200, 40, { role: 'body' })])
    expect(r.stuck).toEqual([])
    expect(r.sections[0]!.content).toMatchObject({ kind: 'box', id: plain.id })
    expect(layout([text(100, 100, 300, 40)]).stuck).toEqual([])
  })

  it('a topbar with linked nav texts is the nav', () => {
    const links = [700, 820, 940].map((x) =>
      text(x, 30, 100, 24, { role: 'nav', link: { page: 'p' } }),
    )
    const r = layout([text(120, 30, 200, 30, { role: 'brand' }), ...links, text(120, 400, 600, 80)])
    expect(r.sections[0]!.nav).toBe(true)
  })

  it('a hive is one leaf', () => {
    // overlapping hexagon cells would be a scaled canvas; the CSS export lays the hive out
    const cells = [0, 1, 2].map((i) => pic(i * 75, i % 2 ? 43 : 0, 100, 100, { mask: 'hexagon' }))
    const hive = group(120, 100, 250, 143, cells, { honeycomb: { columns: 3, gap: 0 } })
    expect(sketch(layout([hive]).sections[0]!.content)).toBe(hive.id)
  })
})

// docs/spec/auto-layout.md, Converter, Headings over columns
describe('headings over columns', () => {
  const columns = () =>
    [150, 570, 990].map((x) =>
      text(x, 1240, 300, 34, { text: 'Review automatically', fontSize: 20 }),
    )
  it('a centred heading whose box spans the columns is a row above them', () => {
    const head = text(80, 1140, 1280, 48, { text: 'How it works', fontSize: 38, align: 'center' })
    const cols = columns()
    const s = layout([head, ...cols], false, 1500).sections
    expect(s.map((x) => sketch(x.content))).toEqual([
      `[${head.id} (${cols.map((c) => c.id).join(' ')})]`,
    ])
  })
  it('a start-aligned heading, or a text over one item, keeps the column cut', () => {
    const head = text(150, 1140, 1140, 48, { text: 'How it works', fontSize: 38 })
    const cols = columns()
    const before = sketch(layout([head, ...cols], false, 1500).sections[0]!.content)
    expect(before.startsWith('(')).toBe(true)
    // a right-aligned line in a wide box below a single text (a footer's brand and place)
    const brand = text(75, 3078, 310, 53, { text: 'Brand', fontSize: 40, align: 'right' })
    const place = text(75, 3179, 565, 25, {
      text: 'A small shop, Tunis',
      fontSize: 18,
      align: 'right',
    })
    const footer = sketch(layout([brand, place], true, 3400).sections.at(-1)!.content)
    expect(footer.startsWith('(')).toBe(true)
  })
})
