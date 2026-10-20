// SPDX-License-Identifier: MIT
// Layout features per template (docs/spec/template-semantics.md, Layout features).
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ALIGNS,
  decodeLayoutFeatures,
  encodeLayoutFeatures,
  layoutFeatures,
  type LayoutFeatures,
} from '../scripts/layout-features.mjs'
import { loadLayoutFeatures } from './index'

type El = Record<string, unknown>

const base = (id: string, type: string, x: number, y: number, w: number, h: number) => ({
  id,
  type,
  x,
  y,
  width: w,
  height: h,
  rotation: 0,
  opacity: 1,
})
const shape = (id: string, x: number, y: number, w: number, h: number, extra: El = {}) => ({
  ...base(id, 'shape', x, y, w, h),
  shapeId: 'rect',
  fill: '#336699',
  strokeWidth: 0,
  ...extra,
})
const text = (id: string, x: number, y: number, w: number, h: number, extra: El = {}) => ({
  ...base(id, 'text', x, y, w, h),
  text: 'Hello world',
  align: 'left',
  role: 'body',
  ...extra,
})
const image = (id: string, x: number, y: number, w: number, h: number, extra: El = {}) => ({
  ...base(id, 'image', x, y, w, h),
  src: 'asset:photo.webp',
  role: 'picture',
  ...extra,
})
const line = (id: string, x: number, y: number, w: number, extra: El = {}) => ({
  ...base(id, 'line', x, y, w, 4),
  stroke: '#000',
  strokeWidth: 2,
  ...extra,
})
const group = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  children: El[],
  extra: El = {},
) => ({
  ...base(id, 'group', x, y, w, h),
  children,
  ...extra,
})

/** a 1000 × 1000 template (one million px per page) */
const tpl = (pages: El[][], extra: El = {}) => ({
  width: 1000,
  height: 1000,
  pages: pages.map((elements, i) => ({ id: `p${i}`, background: '#fff', elements })),
  ...extra,
})
const features = (pages: El[][], extra: El = {}, kindOf?: (name: string) => string | undefined) =>
  layoutFeatures(tpl(pages, extra), { kindOf }) as LayoutFeatures

describe('layout features', () => {
  it('density counts leaf elements per million px and skips hidden, off-page and ground elements', () => {
    const f = features([
      [
        shape('ground', 0, 0, 1000, 1000, { deco: 'ground' }),
        shape('texture', 0, 0, 1000, 1000, { deco: 'texture' }),
        text('a', 100, 100, 300, 50),
        shape('b', 100, 200, 100, 100, { deco: 'accent' }),
        line('c', 100, 400, 300),
        shape('hidden', 100, 500, 100, 100, { hidden: true }),
        shape('clear', 100, 500, 100, 100, { opacity: 0 }),
        shape('off', 1200, 100, 100, 100),
        text('empty', 100, 600, 300, 50, { text: '  \n ' }),
        // a group counts by its children; a decoration group is one piece
        group('g', 500, 500, 400, 400, [text('g1', 0, 0, 100, 50), image('g2', 0, 100, 200, 200)]),
        group('orn', 500, 0, 100, 100, [shape('o1', 0, 0, 50, 50), shape('o2', 50, 50, 50, 50)], {
          deco: 'ornament',
          ornamentKind: 'sticker',
        }),
      ],
    ])
    // a, b, c, g1, g2, orn
    expect(f.density).toBe(6)
  })

  it('text density counts visible characters without white space', () => {
    const f = features([
      [
        text('a', 0, 0, 500, 100, { text: 'Hello world\nagain' }),
        text('b', 0, 200, 500, 100, { text: '你好 世界' }),
      ],
    ])
    expect(f.textDensity).toBe(15 + 4)
  })

  it('left, centered and mixed text, right to left as start', () => {
    const page = (aligns: string[], extra: El = {}) =>
      aligns.map((align, i) => text(`t${i}`, 100, i * 120, 800, 100, { align, ...extra }))
    expect(features([page(['left', 'left', 'justify', 'center'])]).align).toBe('left')
    expect(features([page(['center', 'center', 'center', 'left'])]).align).toBe('center')
    expect(features([page(['left', 'center', 'left', 'center'])]).align).toBe('mixed')
    expect(features([page(['right', 'right', 'right'])]).align).toBe('mixed')
    expect(features([[shape('s', 0, 0, 100, 100)]]).align).toBe('mixed')
    // right-aligned Arabic and Hebrew text, or paragraphs marked right to left, start right
    expect(features([page(['right', 'right', 'right'], { text: 'مرحبا بالعالم' })]).align).toBe(
      'left',
    )
    expect(
      features([
        page(['right', 'right', 'right'], {
          text: 'A',
          paragraphs: [{ rtl: true, runs: [{ text: 'A' }] }],
        }),
      ]).align,
    ).toBe('left')
    // a paragraph's own alignment wins over the element's, weighed by its characters
    expect(
      features([
        [
          text('p', 0, 0, 1000, 500, {
            text: 'Short\nA much longer centered paragraph',
            paragraphs: [
              { runs: [{ text: 'Short' }] },
              { align: 'center', runs: [{ text: 'A much longer centered paragraph' }] },
            ],
          }),
        ],
      ]).align,
    ).toBe('center')
    // ornament signs (deco) are not text to align
    expect(
      features([
        [
          ...page(['left', 'left']),
          text('o', 0, 300, 1000, 700, {
            align: 'center',
            role: undefined,
            deco: 'ornament',
            ornamentKind: 'sticker',
            text: '✦',
          }),
        ],
      ]).align,
    ).toBe('left')
  })

  it('a centered label in a left column is start-anchored', () => {
    const column = [
      text('title', 80, 100, 400, 120),
      text('body', 80, 240, 400, 300),
      // the button's label, centred in a box that starts at the column's edge
      text('cta', 82, 560, 400, 300, { align: 'center', role: 'cta' }),
    ]
    expect(features([column]).align).toBe('left')
    // on the page's centre line it stays centered
    const centred = [
      text('title', 80, 100, 840, 120),
      text('cta', 80, 560, 840, 200, { align: 'center', role: 'cta' }),
    ]
    expect(features([centred]).align).toBe('mixed')
  })

  it('whitespace is the uncovered share and ignores the backdrop, cards, lines, borders and unfilled shapes', () => {
    expect(features([[]]).whitespace).toBe(1)
    const f = features([
      [
        shape('ground', 0, 0, 1000, 1000, { deco: 'ground' }),
        shape('frame', 10, 10, 980, 980, {
          deco: 'border',
          fill: 'transparent',
          stroke: '#000',
          strokeWidth: 4,
        }),
        shape('outline', 0, 0, 1000, 1000, { fill: 'transparent', stroke: '#000', strokeWidth: 2 }),
        shape('clear', 0, 0, 1000, 1000, { fill: 'rgba(0,0,0,0)' }),
        shape('ornament-frame', 0, 0, 1000, 1000, { deco: 'ornament', ornamentKind: 'frame' }),
        // a full-bleed photo is the backdrop, not covered space
        image('photo', -20, -20, 1040, 1000),
        line('rule', 0, 500, 1000, { rotation: 45 }),
        // a card is a surface: only its text and accent cover, a quarter of the page
        shape('card', 0, 0, 1000, 500, { deco: 'card' }),
        text('t', 0, 0, 500, 250),
        shape('button', 0, 250, 500, 250, { deco: 'accent' }),
      ],
    ])
    expect(f.whitespace).toBeCloseTo(0.75, 3)
    // a gradient fill covers
    expect(
      features([[shape('g', 0, 0, 1000, 500, { fill: { type: 'linear', stops: [] } })]]).whitespace,
    ).toBeCloseTo(0.5, 3)
  })

  it('rotated and grouped elements cover their rotated bounding box', () => {
    // a 400 × 100 bar turned 90°: 100 wide and 400 tall around the same centre
    const turned = features([[shape('s', 300, 450, 400, 100, { rotation: 90 })]])
    expect(turned.whitespace).toBeCloseTo(1 - 0.04, 3)
    // a square turned 45° covers its diagonal's square
    const diamond = features([[shape('d', 400, 400, 200, 200, { rotation: 45 })]])
    expect(1 - diamond.whitespace).toBeCloseTo((200 * Math.SQRT2) ** 2 / 1e6, 2)
    // a group turned 90° turns its children with it about its own centre
    const g = features([
      [group('g', 0, 400, 1000, 200, [shape('c', 0, 0, 500, 200)], { rotation: 90 })],
    ])
    // the child, 500 × 200 at the group's left, becomes 200 × 500 in the top half of the
    // vertical band x 400–600
    expect(1 - g.whitespace).toBeCloseTo(0.1, 3)
    expect(g.grid).toBe(0)
  })

  it('picture share counts overlapping pictures once', () => {
    const f = features([
      [
        image('a', 0, 0, 500, 500),
        image('b', 250, 0, 500, 500),
        image('frame', 0, 500, 500, 500, { src: '' }),
        image('icon', 500, 500, 100, 100, { role: 'icon' }),
        image('orn', 600, 600, 100, 100, {
          role: undefined,
          deco: 'ornament',
          ornamentKind: 'sticker',
        }),
      ],
    ])
    expect(f.pictureShare).toBeCloseTo((750 * 500 + 500 * 500) / 1e6, 3)
    // a full-bleed photo behind everything is a picture; a texture is not
    const kinds: Record<string, string> = { 'photo.webp': 'photo', 'paper.webp': 'texture' }
    const kindOf = (name: string) => kinds[name]
    expect(
      features([[image('bg', 0, 0, 1000, 1000, { role: undefined, deco: 'ground' })]], {}, kindOf)
        .pictureShare,
    ).toBe(1)
    expect(
      features(
        [
          [
            image('bg', 0, 0, 1000, 1000, {
              role: undefined,
              deco: 'texture',
              src: 'asset:paper.webp',
            }),
          ],
        ],
        {},
        kindOf,
      ).pictureShare,
    ).toBe(0)
    // pictures beyond the page are cut at its edge
    expect(features([[image('big', -500, -500, 2000, 2000)]]).pictureShare).toBe(1)
  })

  it('a regular grid scores higher than scattered elements', () => {
    const grid: El[] = []
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++)
        grid.push(shape(`g${r}${c}`, 50 + c * 320, 50 + r * 320, 260, 260))
    const scattered: El[] = []
    const xs = [13, 151, 377, 602, 811, 47, 283, 529, 702]
    const ys = [21, 97, 433, 171, 640, 520, 808, 299, 745]
    xs.forEach((x, i) => scattered.push(shape(`s${i}`, x, ys[i]!, 97 + i * 13, 61 + i * 7)))
    const regular = features([grid]).grid
    const free = features([scattered]).grid
    // 18 edges on 6 lines per axis: (18 − 6) / 17
    expect(regular).toBeCloseTo(12 / 17, 3)
    expect(free).toBe(0)
    expect(features([[shape('one', 0, 0, 100, 100)]]).grid).toBe(0)
  })

  it('features are the area-weighted mean over pages', () => {
    const t = {
      width: 1000,
      height: 1000,
      pages: [
        { id: 'a', background: '#fff', elements: [shape('a1', 0, 0, 1000, 500)] },
        // a long web page, three screens tall, empty
        { id: 'b', background: '#fff', height: 3000, elements: [] },
        // hidden pages are left out
        { id: 'c', background: '#fff', hidden: true, elements: [shape('c1', 0, 0, 10, 10)] },
      ],
    }
    const f = layoutFeatures(t) as LayoutFeatures
    expect(f.density).toBeCloseTo(1 / 4, 6)
    expect(f.whitespace).toBeCloseTo(3.5 / 4, 3)
    expect(f.pictureShare).toBe(0)
  })

  it('encodes compactly to three significant digits and decodes back', () => {
    const encoded = encodeLayoutFeatures({
      density: 23.456,
      textDensity: 1234.5,
      align: 'center',
      whitespace: 0.123456,
      grid: 0,
      pictureShare: 1,
    })
    expect(encoded).toEqual([23.5, 1230, 1, 0.123, 0, 1])
    expect(decodeLayoutFeatures(encoded)).toEqual({
      density: 23.5,
      textDensity: 1230,
      align: 'center',
      whitespace: 0.123,
      grid: 0,
      pictureShare: 1,
    })
    expect(ALIGNS).toEqual(['left', 'center', 'mixed'])
  })
})

describe('catalogue layout features', () => {
  it('every template has layout features within range', async () => {
    const index = JSON.parse(readFileSync(new URL('./index.json', import.meta.url), 'utf8')) as {
      id: string
      category: string
    }[]
    const files = readdirSync(new URL('./layout/', import.meta.url))
    const categories = [...new Set(index.map((m) => m.category))].sort()
    expect(files.sort()).toEqual(categories.map((c) => `${c}.json`))
    for (const category of categories) {
      const table = JSON.parse(
        readFileSync(new URL(`./layout/${category}.json`, import.meta.url), 'utf8'),
      ) as Record<string, number[]>
      const own = index.filter((m) => m.category === category).map((m) => m.id)
      expect(Object.keys(table).sort(), category).toEqual(own.sort())
      for (const [id, row] of Object.entries(table)) {
        const [density, textDensity, align, whitespace, grid, pictureShare] = row as number[]
        const ok =
          row.length === 6 &&
          density! >= 0 &&
          textDensity! >= 0 &&
          [0, 1, 2].includes(align!) &&
          [whitespace, grid, pictureShare].every((v) => v! >= 0 && v! <= 1)
        expect(ok, `${id}: ${JSON.stringify(row)}`).toBe(true)
      }
    }
    // the dev servers' loader reads the same files
    const posters = await loadLayoutFeatures('poster')
    expect(Object.keys(posters).length).toBe(index.filter((m) => m.category === 'poster').length)
    expect(ALIGNS).toContain(Object.values(posters)[0]!.align)
  })
})
