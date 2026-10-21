// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { createImage, createLine, createPage, createShape, createText } from '../utils/factory'
import { autoAnimate, modeForKind } from './auto'
import { buildTimeline } from './timeline'

const size = { width: 1920, height: 1080 }
const page = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...extra,
})
/** every element's effect by id (group children included) */
function effects(p: Page): Map<string, ElementAnimation> {
  const out = new Map<string, ElementAnimation>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.animation) out.set(el.id, el.animation)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(p.elements)
  return out
}
/** ids in the order the page's automatic sequence starts them */
const autoOrder = (p: Page) => buildTimeline(p).auto.map((s) => s.id)
/** ms from the page's appearance to each auto step's start, and the end of the sequence */
function starts(p: Page): { at: Map<string, number>; end: number } {
  const at = new Map<string, number>()
  let t = 0
  let end = 0
  for (const s of buildTimeline(p).auto) {
    t += s.delay
    if (!at.has(s.id)) at.set(s.id, t)
    end = Math.max(end, t + s.duration)
  }
  return { at, end }
}

/** a group of elements given in page px (children are stored relative to the group) */
function createGroup(children: CanvasElement[]): GroupElement {
  const x = Math.min(...children.map((c) => c.x))
  const y = Math.min(...children.map((c) => c.y))
  const right = Math.max(...children.map((c) => c.x + c.width))
  const bottom = Math.max(...children.map((c) => c.y + c.height))
  return {
    id: `g${Math.random().toString(36).slice(2)}`,
    type: 'group',
    x,
    y,
    width: right - x,
    height: bottom - y,
    rotation: 0,
    opacity: 1,
    children: children.map((c) => ({ ...c, x: c.x - x, y: c.y - y })),
  }
}

const text = (role: string, x: number, y: number, w: number, h: number, more = {}) =>
  createText({ role: role as never, x, y, width: w, height: h, ...more })

describe('autoAnimate', () => {
  it('auto-animate shows large pictures first, then the text in reading order', () => {
    const eyebrow = text('eyebrow', 920, 110, 900, 28, { fontSize: 20, text: '01 — Numbers' })
    const title = text('title', 920, 156, 900, 160, { fontSize: 66, text: 'A marsh' })
    const body = text('body', 920, 400, 900, 120, { text: 'Some words here.' })
    const side = createImage({ role: 'picture', x: 0, y: 0, width: 820, height: 1080 })
    const cover = createImage({ role: 'picture', x: 0, y: 0, width: 1920, height: 1080 })
    const out = autoAnimate(page([body, title, side, eyebrow]), 'presentation', size, 1)
    expect(autoOrder(out)).toEqual([side.id, eyebrow.id, title.id, body.id])
    const fx = effects(out)
    expect(fx.get(side.id)).toMatchObject({ effect: 'zoom', duration: 1000, trigger: 'auto' })
    expect(fx.get(eyebrow.id)).toMatchObject({ effect: 'fade', duration: 500, delay: 300 })
    expect(fx.get(title.id)).toMatchObject({ effect: 'fly-up', duration: 700 })
    expect(fx.get(body.id)).toMatchObject({ effect: 'fade', duration: 600, delay: 250 })
    // a page-filling picture fades; the cover's title flies up a little slower
    const first = autoAnimate(page([cover, title]), 'presentation', size, 0)
    expect(effects(first).get(cover.id)).toMatchObject({ effect: 'fade', duration: 1400 })
    expect(effects(first).get(title.id)).toMatchObject({ effect: 'fly-up', duration: 900 })
    // a full-width band wipes
    const band = createImage({ role: 'picture', x: 0, y: 460, width: 1920, height: 440 })
    expect(effects(autoAnimate(page([band]), 'presentation', size, 2)).get(band.id)).toMatchObject({
      effect: 'wipe',
      duration: 1400,
    })
  })

  it('auto-animate never animates backgrounds, textures, footers or tiny ornaments', () => {
    const ground = createShape({ deco: 'ground', x: 0, y: 0, width: 1920, height: 1080 })
    const texture = createImage({ deco: 'texture', x: 0, y: 0, width: 1920, height: 1080 })
    const scrim = createShape({ deco: 'card', x: 0, y: 0, width: 1300, height: 1080 })
    const dot = createShape({ deco: 'accent', x: 60, y: 60, width: 24, height: 24 })
    const star = createShape({ deco: 'ornament', x: 1700, y: 60, width: 90, height: 90 })
    const footer = text('footer', 110, 1000, 700, 26, { fontSize: 18 })
    const num = text('page-number', 1710, 1000, 100, 26, { fontSize: 18, text: '02 / 06' })
    const hidden = text('body', 110, 500, 400, 40, { hidden: true })
    const title = text('title', 110, 300, 1000, 160, { fontSize: 72, text: 'Title' })
    const out = autoAnimate(
      page([ground, texture, scrim, dot, star, footer, num, hidden, title]),
      'presentation',
      size,
      3,
    )
    expect([...effects(out).keys()]).toEqual([title.id])
  })

  it("auto-animate moves a card's contents with the card", () => {
    const title = text('title', 100, 80, 1600, 120, { fontSize: 64, text: 'Three ways' })
    const cards = [0, 1].map((i) => {
      const x = 100 + i * 900
      const card = createShape({ deco: 'card', x, y: 400, width: 800, height: 400 })
      const seam = createShape({ deco: 'ornament-line', x: x + 20, y: 420, width: 760, height: 2 })
      const head = text('heading', x + 40, 450, 700, 50, { fontSize: 36, text: `Card ${i}` })
      const copy = text('body', x + 40, 520, 700, 200, { text: 'Body copy.' })
      return { card, seam, head, copy }
    })
    const els = [title, ...cards.flatMap((c) => [c.card, c.seam, c.head, c.copy])]
    const out = autoAnimate(page(els), 'intro', size, 0)
    const fx = effects(out)
    expect(autoOrder(out)).toEqual([
      title.id,
      ...cards.flatMap((c) => [c.card.id, c.seam.id, c.head.id, c.copy.id]),
    ])
    for (const c of cards) {
      expect(fx.get(c.card.id)).toMatchObject({ effect: 'fade', duration: 500 })
      // decoration on the card plays with it
      expect(fx.get(c.seam.id)).toMatchObject({ effect: 'fade', duration: 500, delay: 0 })
      expect(fx.get(c.head.id)?.delay).toBe(100)
    }
  })

  it('auto-animate keeps a number and its label together and counts the number up', () => {
    const title = text('title', 920, 156, 900, 160, { fontSize: 66, text: 'In numbers' })
    const stat = text('stat', 920, 400, 440, 120, { fontSize: 104, text: '48 ha' })
    const label = text('stat-label', 924, 524, 420, 70, { fontSize: 22, text: 'of land' })
    const out = autoAnimate(page([title, label, stat]), 'intro', size, 1)
    const fx = effects(out)
    expect(autoOrder(out)).toEqual([title.id, stat.id, label.id])
    expect(fx.get(stat.id)).toMatchObject({ effect: 'count-up', duration: 1200 })
    expect(fx.get(label.id)).toMatchObject({ effect: 'fade', duration: 500, delay: 300 })
    // a figure that is not a countable number flies up instead
    const year = text('stat', 920, 400, 440, 120, { fontSize: 104, text: '2026' })
    expect(effects(autoAnimate(page([year]), 'intro', size, 1)).get(year.id)).toMatchObject({
      effect: 'fly-up',
      duration: 600,
    })
    // a large short number without a stat role counts up too
    const big = text('label', 100, 300, 400, 160, { fontSize: 140, text: '$3.2M' })
    expect(effects(autoAnimate(page([big]), 'intro', size, 1)).get(big.id)?.effect).toBe('count-up')
  })

  it('auto-animate reads columns right to left on a right-to-left page', () => {
    const right = text('body', 1100, 300, 700, 200, { text: 'مرحبا بكم في الحديقة' })
    const left = text('body', 100, 300, 700, 200, { text: 'نص آخر في العمود الثاني' })
    const out = autoAnimate(page([left, right]), 'intro', size, 1)
    expect(autoOrder(out)).toEqual([right.id, left.id])
    const ltr = autoAnimate(
      page([
        { ...left, text: 'Second column' },
        { ...right, text: 'First column?' },
      ]),
      'intro',
      size,
      1,
    )
    expect(autoOrder(ltr)).toEqual([left.id, right.id])
  })

  it('auto-animate draws rules on with a wipe', () => {
    const long = createLine({ deco: 'divider', x: 0, y: 635, width: 1200, height: 10 })
    const short = createShape({ deco: 'accent', x: 110, y: 300, width: 400, height: 6 })
    const upright = createLine({ x: 900, y: 100, width: 10, height: 800, rotation: 0 })
    const tall = createShape({ x: 960, y: 100, width: 6, height: 800 })
    const fx = effects(autoAnimate(page([long, short, upright, tall]), 'intro', size, 1))
    expect(fx.get(long.id)).toMatchObject({ effect: 'wipe', duration: 1200 })
    expect(fx.get(short.id)).toMatchObject({ effect: 'wipe', duration: 700 })
    expect(fx.get(tall.id)).toMatchObject({ effect: 'fade', duration: 500 })
  })

  it('auto-animate reveals two or three data groups one click each in a presentation', () => {
    const title = text('title', 100, 80, 1600, 120, { fontSize: 64, text: 'Numbers' })
    const groups = [0, 1, 2].map((i) => [
      text('stat', 100 + i * 600, 400, 440, 120, { fontSize: 104, text: `${12 * (i + 1)}` }),
      text('stat-label', 100 + i * 600, 524, 420, 70, { fontSize: 22, text: 'label' }),
    ])
    const out = autoAnimate(page([title, ...groups.flat()]), 'presentation', size, 2)
    const timeline = buildTimeline(out)
    expect(timeline.auto.map((s) => s.id)).toEqual([title.id])
    expect(timeline.clicks.map((c) => c.map((s) => s.id))).toEqual(
      groups.map((g) => g.map((e) => e.id)),
    )
    // a design plays them with the page
    const design = buildTimeline(autoAnimate(page([title, ...groups.flat()]), 'intro', size, 2))
    expect(design.clicks).toEqual([])
    // a title page never waits for clicks
    const cover = buildTimeline(
      autoAnimate(page([title, ...groups.flat()], { role: 'title' }), 'presentation', size, 0),
    )
    expect(cover.clicks).toEqual([])
  })

  it('auto-animate keeps a page at three clicks or fewer', () => {
    const grid = (rows: number, cols: number) =>
      Array.from({ length: rows * cols }, (_, i) => [
        text('stat', 100 + (i % cols) * 450, 200 + Math.floor(i / cols) * 260, 400, 100, {
          fontSize: 90,
          text: `${i + 3}`,
        }),
        text('stat-label', 100 + (i % cols) * 450, 310 + Math.floor(i / cols) * 260, 400, 40, {
          fontSize: 22,
          text: 'label',
        }),
      ]).flat()
    // four figures in two rows: one click per row
    const two = buildTimeline(autoAnimate(page(grid(2, 2)), 'presentation', size, 1))
    expect(two.clicks.length).toBe(2)
    expect(two.clicks[0]!.length).toBe(4)
    // twelve in three rows of four: three clicks
    expect(
      buildTimeline(autoAnimate(page(grid(3, 4)), 'presentation', size, 1)).clicks.length,
    ).toBe(3)
    // sixteen: they play with the page
    expect(buildTimeline(autoAnimate(page(grid(4, 4)), 'presentation', size, 1)).clicks).toEqual([])
  })

  it('auto-animate builds a bulleted list by paragraph in a presentation', () => {
    const list = text('list', 100, 300, 900, 300, { text: 'One\nTwo\nThree\nFour' })
    const fx = effects(autoAnimate(page([list]), 'presentation', size, 1))
    expect(fx.get(list.id)).toMatchObject({ effect: 'fade', duration: 400, byParagraph: true })
    // three or fewer points are revealed one click each
    const short = text('body', 100, 300, 900, 300, { text: 'One\nTwo', listStyle: 'bullet' })
    const out = autoAnimate(page([short]), 'presentation', size, 1)
    expect(effects(out).get(short.id)).toMatchObject({ trigger: 'click', byParagraph: true })
    expect(buildTimeline(out).clicks.length).toBe(2)
    // a video plays it as one
    expect(effects(autoAnimate(page([list]), 'video', size, 1)).get(list.id)?.byParagraph).toBe(
      undefined,
    )
  })

  it('auto-animate plays everything with the page in a video and times the page', () => {
    const title = text('title', 100, 80, 1600, 120, { fontSize: 64, text: 'Come and try' })
    const body = text('body', 100, 300, 900, 200, {
      text: Array.from({ length: 20 }, () => 'word').join(' '),
    })
    const stat = text('stat', 100, 600, 440, 120, { fontSize: 104, text: '48' })
    const stat2 = text('stat', 700, 600, 440, 120, { fontSize: 104, text: '12' })
    const out = autoAnimate(page([title, body, stat, stat2]), 'video', size, 1)
    expect(buildTimeline(out).clicks).toEqual([])
    const { end } = starts(out)
    // 20 + 3 + 1 + 1 words: 25 × 250 ms = 6.25 s of reading
    expect(out.advanceAfter).toBe(Math.round((end + 6250) / 100) * 100)
    // a short page reads for 2.5 s, a long one at most 8 s
    const short = autoAnimate(page([{ ...title }]), 'video', size, 1)
    expect(short.advanceAfter).toBe(Math.round((starts(short).end + 2500) / 100) * 100)
    const long = autoAnimate(
      page([{ ...body, text: Array.from({ length: 99 }, () => 'word').join(' ') }]),
      'video',
      size,
      1,
    )
    expect(long.advanceAfter).toBe(Math.round((starts(long).end + 8000) / 100) * 100)
    // presentations and designs keep the click
    expect(autoAnimate(page([title]), 'presentation', size, 1).advanceAfter).toBeUndefined()
  })

  it("auto-animate alternates fade and push transitions and keeps a page's own", () => {
    const title = () => text('title', 100, 80, 1600, 120, { fontSize: 64, text: 'T' })
    const tr = (mode: 'presentation' | 'video' | 'intro', i: number, extra: Partial<Page> = {}) =>
      autoAnimate(page([title()], extra), mode, size, i).transition
    expect(tr('video', 0)).toEqual({ effect: 'fade', duration: 900 })
    expect(tr('video', 1)).toEqual({ effect: 'push', duration: 700 })
    expect(tr('video', 2)).toEqual({ effect: 'fade', duration: 700 })
    expect(tr('presentation', 3)).toEqual({ effect: 'push', duration: 700 })
    expect(tr('presentation', 3, { transition: { effect: 'zoom', duration: 800 } })).toEqual({
      effect: 'zoom',
      duration: 800,
    })
    expect(tr('intro', 1)).toBeUndefined()
    expect(
      autoAnimate(page([title()], { advanceAfter: 4000 }), 'video', size, 1).advanceAfter,
    ).toBe(4000)
  })

  it("auto-animate keeps the page's sequence within three seconds", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      text('label', 100 + (i % 5) * 360, 100 + Math.floor(i / 5) * 150, 300, 40, {
        text: `Item ${i}`,
      }),
    )
    const out = autoAnimate(page(many), 'intro', size, 1)
    expect(starts(out).end).toBeLessThanOrEqual(3000)
    for (const a of effects(out).values()) if (a.delay) expect(a.delay).toBeGreaterThanOrEqual(40)
    // a logo reveals within 1.5 s
    const mark = createImage({ role: 'logo', x: 800, y: 300, width: 300, height: 300 })
    const word = text('brand', 600, 650, 700, 100, { fontSize: 72, text: 'Brand' })
    expect(starts(autoAnimate(page([mark, word]), 'logo', size, 0)).end).toBeLessThanOrEqual(1500)
  })

  it("auto-animate draws a timeline's rail, then its nodes one by one with their labels", () => {
    const title = text('title', 94, 83, 1690, 96, { fontSize: 77, text: 'Milestones' })
    const rail = createShape({ deco: 'card', x: 91, y: 503, width: 1738, height: 140 })
    const seam = createShape({ deco: 'connector', x: 111, y: 519, width: 1674, height: 2 })
    const nodes = [0, 1, 2, 3].map((i) => {
      const x = 170 + i * 420
      const node = createShape({ deco: 'card', x, y: 495, width: 156, height: 156 })
      const year = text('date', x + 11, 592, 134, 44, { fontSize: 35, text: `${1983 + i * 8}` })
      const note = text('body', x - 40, i % 2 ? 680 : 300, 255, 160, { text: `Milestone ${i}` })
      return { node, year, note }
    })
    const els = [title, rail, seam, ...nodes.flatMap((n) => [n.note, n.node, n.year])]
    const out = autoAnimate(page(els), 'presentation', size, 2)
    const timeline = buildTimeline(out)
    expect(timeline.clicks).toEqual([])
    expect(timeline.auto.map((s) => s.id)).toEqual([
      title.id,
      rail.id,
      seam.id,
      ...nodes.flatMap((n) => [n.node.id, n.year.id, n.note.id]),
    ])
    const fx = effects(out)
    expect(fx.get(rail.id)).toMatchObject({ effect: 'wipe', duration: 1200 })
    expect(fx.get(seam.id)).toMatchObject({ effect: 'wipe', delay: 0 })
    expect(fx.get(nodes[0]!.node.id)).toMatchObject({ effect: 'zoom', duration: 400 })
    expect(fx.get(nodes[0]!.note.id)).toMatchObject({ effect: 'fade', duration: 400 })
  })

  it('auto-animate keeps existing animations and does not change its input', () => {
    const own = text('title', 100, 100, 600, 100, {
      fontSize: 60,
      animation: { effect: 'wipe', duration: 900, delay: 0, trigger: 'click', order: 5 },
    })
    const other = text('body', 100, 400, 600, 100)
    const input = page([own, other])
    const before = JSON.stringify(input)
    const out = autoAnimate(input, 'presentation', size, 1)
    expect(JSON.stringify(input)).toBe(before)
    expect(out.elements[0]!.animation).toEqual(own.animation)
    expect(out.elements[1]!.animation?.order).toBe(6)
  })

  it('auto-animate leaves what the page before shows in the same place', () => {
    const brand = text('brand', 100, 60, 600, 60, { text: 'Paper Press' })
    const title = text('title', 100, 300, 1000, 160, { fontSize: 72, text: 'First' })
    const before = page([brand, title])
    const next = page([{ ...brand }, { ...title, text: 'Second' }])
    const fx = effects(autoAnimate(next, 'video', size, 1, before))
    expect([...fx.keys()]).toEqual([title.id])
    expect(effects(autoAnimate(next, 'video', size, 1)).has(brand.id)).toBe(true)
  })

  it('plays an item group as one, and a collection item by item', () => {
    const items = [0, 1].map((i) =>
      createGroup([
        text('heading', 100 + i * 600, 300, 400, 50, { text: `H${i}` }),
        text('body', 100 + i * 600, 360, 400, 100, { text: 'b' }),
      ]),
    )
    for (const item of items) item.role = 'item'
    const collection = createGroup(items)
    collection.role = 'collection'
    const out = autoAnimate(page([collection]), 'intro', size, 1)
    expect(autoOrder(out)).toEqual(items.map((g) => g.id))
  })

  it('picks the mode from the document kind', () => {
    expect(modeForKind('deck')).toBe('presentation')
    expect(modeForKind('site')).toBe('web')
    expect(modeForKind('app')).toBe('app')
    expect(modeForKind('design')).toBe('intro')
  })
})
