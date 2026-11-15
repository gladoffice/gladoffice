// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import { isShapeId } from '@gladoffice/artboard/data/shapes'
import { MASKS } from '@gladoffice/artboard/utils/mask'
import {
  EXCLUDED_TEMPLATES,
  FAMILIES,
  TOOL_MASKS,
  applyChoices,
  applyChoicesToText,
  borderColor,
  chooseShapes,
  findCandidates,
  pageBoxes,
  pictureSubject,
  selectByRatio,
  shapeFits,
  templateMood,
} from '../tools/images/shape-pictures-core.mjs'

const assets = {
  'still.webp': { kind: 'photo', prompt: 'Subject: a teapot on a table. No people, no text.' },
  'art.webp': { kind: 'illustration', prompt: 'Subject: a paper boat on a table.' },
  'map.webp': { kind: 'illustration', prompt: 'Subject: a hand-drawn map of the bay.' },
  'frame.webp': {
    kind: 'illustration',
    prompt: 'Subject: a workshop seen through a tram window frame.',
  },
  'cut.webp': { kind: 'illustration', alpha: true },
  'stamp.webp': {
    kind: 'illustration',
    prompt:
      'A keepsake stamp. Subject: two parcels on cloth, a relief-print border inside the edges.',
  },
  'mark.svg': { kind: 'graphic' },
}

const image = (over: Record<string, unknown> = {}) => ({
  id: 'img',
  type: 'image',
  role: 'picture',
  x: 600,
  y: 300,
  width: 300,
  height: 300,
  rotation: 0,
  opacity: 1,
  src: 'asset:still.webp',
  cropX: 0.5,
  cropY: 0.5,
  cropScale: 1,
  radius: 0,
  flipH: false,
  flipV: false,
  filters: {},
  ...over,
})
const text = (over: Record<string, unknown> = {}) => ({
  id: 't',
  type: 'text',
  x: 80,
  y: 80,
  width: 400,
  height: 100,
  rotation: 0,
  opacity: 1,
  ...over,
})
const shape = (over: Record<string, unknown> = {}) => ({
  id: 's',
  type: 'shape',
  shapeId: 'rect',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 1,
  fill: '#123456',
  ...over,
})
const template = (elements: unknown[], over: Record<string, unknown> = {}) => ({
  id: 'tpl-a',
  name: 'A',
  category: 'poster',
  tags: [] as string[],
  width: 1080,
  height: 1080,
  palette: ['#1F2A44', '#F4E9D8'],
  pages: [{ id: 'p1', background: '#F4E9D8', elements }],
  ...over,
})
const reasons = (t: ReturnType<typeof template>) =>
  findCandidates(t, { assets }).rejects.map((r: { reason: string }) => r.reason)

describe('candidate rules', () => {
  it('takes a plain, square, free-standing picture', () => {
    const { candidates } = findCandidates(template([text(), image()]), { assets })
    expect(candidates.map((c: { el: { id: string } }) => c.el.id)).toEqual(['img'])
  })

  it('skips empty frames, shaped, rotated, faded and non-picture images', () => {
    expect(reasons(template([image({ src: '' })]))).toEqual(['empty frame'])
    expect(reasons(template([image({ radius: 'circle' })]))).toEqual(['already shaped'])
    expect(reasons(template([image({ mask: 'blob-1' })]))).toEqual(['already shaped'])
    expect(reasons(template([image({ rotation: 8 })]))).toEqual(['rotated'])
    expect(reasons(template([image({ rotation: 359 })]))).toEqual([])
    expect(reasons(template([image({ opacity: 0.5 })]))).toEqual(['faded'])
    expect(reasons(template([image({ role: 'logo' })]))).toEqual(['role logo'])
  })

  it('skips svg, graphic, transparent and text-like or self-framed artwork', () => {
    expect(reasons(template([image({ src: 'asset:mark.svg' })]))).toEqual(['asset graphic'])
    expect(reasons(template([image({ src: 'asset:cut.webp' })]))).toEqual(['transparent cut-out'])
    expect(reasons(template([image({ src: 'asset:map.webp' })]))).toEqual(['text-like artwork'])
    expect(reasons(template([image({ src: 'asset:frame.webp' })]))).toEqual([
      'artwork draws its own edge',
    ])
    expect(reasons(template([image({ src: 'asset:stamp.webp' })]))).toEqual([
      'artwork draws its own edge',
    ])
  })

  it('keeps the aspect between 3:4 and 4:3', () => {
    expect(reasons(template([image({ width: 400, height: 300 })]))).toEqual([])
    expect(reasons(template([image({ width: 450, height: 300 })]))).toEqual(['aspect'])
    expect(reasons(template([image({ width: 200, height: 300 })]))).toEqual(['aspect'])
  })

  it('skips backgrounds: large pictures and pictures touching page edges', () => {
    expect(reasons(template([image({ x: 0, y: 0, width: 760, height: 760 })]))).toEqual([
      'background (area)',
    ])
    expect(reasons(template([image({ x: 0, y: 780, width: 300, height: 300 })]))).toEqual([
      'background (bleed)',
    ])
    expect(reasons(template([image({ x: 780 })]))).toEqual(['touches page edge'])
  })

  it('skips a picture any text overlaps, also inside an offset group', () => {
    expect(reasons(template([image(), text({ x: 700, y: 500 })]))).toEqual(['under text'])
    // the text sits at 100,100 inside a group at 600,300: on the picture
    const group = {
      id: 'g',
      type: 'group',
      x: 600,
      y: 300,
      width: 300,
      height: 300,
      rotation: 0,
      opacity: 1,
      children: [text({ x: 100, y: 100, width: 50, height: 20 })],
    }
    expect(reasons(template([image(), group]))).toEqual(['under text'])
    // the same text without the group offset is far away
    expect(reasons(template([image(), text({ x: 100, y: 100, width: 50, height: 20 })]))).toEqual(
      [],
    )
  })

  it('applies nested group offsets', () => {
    const inner = {
      id: 'g2',
      type: 'group',
      x: 10,
      y: 20,
      width: 50,
      height: 50,
      children: [text()],
    }
    const outer = {
      id: 'g1',
      type: 'group',
      x: 100,
      y: 200,
      width: 500,
      height: 500,
      children: [inner],
    }
    const t = pageBoxes([outer]).find((e: { el: { id: string } }) => e.el.id === 't')
    expect(t.box).toMatchObject({ x: 190, y: 300 })
  })

  it('skips grids of three same-size pictures and cards in a collection', () => {
    const grid = [0, 1, 2].map((i) =>
      image({ id: `i${i}`, x: 60 + i * 320, y: 400, width: 280, height: 280 }),
    )
    expect(reasons(template(grid))).toEqual(['grid', 'grid', 'grid'])
    const collection = {
      id: 'c',
      type: 'group',
      role: 'collection',
      x: 100,
      y: 300,
      width: 600,
      height: 400,
      children: [image({ x: 10, y: 10 })],
    }
    expect(reasons(template([collection]))).toEqual(['in a collection'])
  })

  it('skips a picture paired with a same-height block or picture, framed, or in a rotated group', () => {
    expect(
      reasons(template([image(), shape({ x: 920, y: 300, width: 140, height: 300 })])),
    ).toEqual(['paired with a block'])
    expect(
      reasons(template([image(), shape({ x: 590, y: 290, width: 320, height: 320 })])),
    ).toEqual(['framed'])
    // a picture next to an empty frame of a slightly different height
    expect(
      reasons(
        template([
          image(),
          image({ id: 'frame', src: '', x: 930, y: 310, width: 140, height: 270 }),
        ]),
      ),
    ).toEqual(['paired with a picture', 'empty frame'])
    const rotated = {
      id: 'r',
      type: 'group',
      x: 100,
      y: 300,
      width: 600,
      height: 400,
      rotation: -12,
      children: [image({ x: 10, y: 10 })],
    }
    expect(reasons(template([rotated]))).toEqual(['rotated'])
  })

  it('never touches an excluded template', () => {
    expect(EXCLUDED_TEMPLATES.has('card-moon-study-eid-g9000')).toBe(true)
    expect(reasons(template([image()], { id: 'card-moon-study-eid-g9000' }))).toEqual([
      'excluded template',
    ])
  })

  it('keeps website heroes and big app pictures rectangular', () => {
    const site = template([image({ x: 600, y: 300 }), image({ id: 'low', y: 1300 })], {
      category: 'website',
      width: 1440,
      height: 900,
      pages: [
        {
          id: 'p1',
          height: 3000,
          background: '#FFFFFF',
          elements: [image({ x: 600, y: 300 }), image({ id: 'low', y: 1300 })],
        },
      ],
    })
    // on a long web page the share is taken against the screen (1440 × 900)
    expect(findCandidates(site, { assets }).candidates[0].pageShare).toBeCloseTo(
      (300 * 300) / (1440 * 900),
    )
    expect(
      findCandidates(site, { assets }).candidates.map((c: { el: { id: string } }) => c.el.id),
    ).toEqual(['low'])
    const app = template([image({ x: 20, y: 200, width: 300, height: 300 })], {
      category: 'mobile-app',
      width: 390,
      height: 844,
    })
    expect(reasons(app)).toEqual(['app screen picture'])
    expect(reasons(template([image()], { category: 'logo' }))).toEqual(['category logo'])
  })
})

describe('shape choice', () => {
  it('reads the mood from styles, tags and category, elegant when unsure', () => {
    expect(templateMood(template([], { styles: ['kawaii'] }))).toBe('playful')
    expect(templateMood(template([], { tags: ['bakery', 'bread'] }))).toBe('organic')
    expect(templateMood(template([], { category: 'resume' }))).toBe('elegant')
    expect(templateMood(template([]))).toBe('elegant')
  })

  it('only writes masks the shape library and the Crop to shape menu know', () => {
    for (const m of TOOL_MASKS) {
      expect(isShapeId(m)).toBe(true)
      expect(MASKS as readonly string[]).toContain(m)
    }
    for (const sets of Object.values(FAMILIES))
      for (const set of sets as string[][])
        for (const s of set) expect(s === 'circle' || TOOL_MASKS.includes(s)).toBe(true)
  })

  it('keeps stretch-sensitive shapes to square boxes and spares figures and photos', () => {
    expect(shapeFits('circle', 1)).toBe(true)
    expect(shapeFits('circle', 1.2)).toBe(false)
    expect(shapeFits('blob-1', 1.15)).toBe(true)
    expect(shapeFits('blob-1', 1.3)).toBe(false)
    expect(shapeFits('arch', 0.8)).toBe(true)
    expect(shapeFits('arch', 1.3)).toBe(false)
    expect(shapeFits('pill', 1.33)).toBe(true)
    expect(shapeFits('heart', 1, { figure: true })).toBe(false)
    expect(shapeFits('star-5', 1, { photo: true })).toBe(false)
    expect(shapeFits('star-5', 1, { photo: false })).toBe(true)
  })

  it('keeps leaf, star and heart to small accent pictures', () => {
    for (const s of ['leaf', 'star-5', 'heart', 'droplet']) {
      expect(shapeFits(s, 1, {}, 0.05)).toBe(true)
      expect(shapeFits(s, 1, {}, 0.2)).toBe(false)
    }
    expect(shapeFits('blob-1', 1, {}, 0.3)).toBe(true)
  })

  it('falls back to the next set of the mood family for a large picture', () => {
    const pick = (id: string, pageShare: number) =>
      chooseShapes(template([], { id, styles: ['kawaii'] }), [
        { pageIndex: 0, pageId: 'p1', el: { id: 'x' }, box: { w: 100, h: 100 }, pageShare },
      ]).get('p1/x').shape
    // a playful template whose own set is the heart and the star
    const id = Array.from({ length: 200 }, (_, i) => `tpl-${i}`).find((i) =>
      ['heart', 'star-5'].includes(pick(i, 0.01)),
    )
    expect(id).toBeDefined()
    const big = pick(id!, 0.3)
    expect(['heart', 'star-5', 'leaf']).not.toContain(big)
    expect(FAMILIES.playful.flat()).toContain(big)
  })

  it('is deterministic and gives two pictures on a page related, different shapes', () => {
    const t = template(
      [
        image({ id: 'a', x: 100, y: 500, width: 300, height: 300 }),
        image({ id: 'b', x: 600, y: 500, width: 320, height: 320 }),
      ],
      { styles: ['kawaii'] },
    )
    const picks = findCandidates(t, { assets }).candidates
    expect(picks).toHaveLength(2)
    const first = chooseShapes(t, picks)
    const again = chooseShapes(structuredClone(t), picks)
    expect([...first]).toEqual([...again])
    const [a, b] = [first.get('p1/a').shape, first.get('p1/b').shape]
    expect(a).not.toBe(b)
    const set = FAMILIES.playful.find((s: string[]) => s.includes(a))
    expect(set).toContain(b)
  })

  it('falls back to an arch for tall boxes and a pill for wide ones', () => {
    const t = template([
      image({ id: 'tall', x: 100, y: 500, width: 240, height: 300 }),
      image({ id: 'wide', x: 500, y: 500, width: 390, height: 300 }),
    ])
    const shapes = chooseShapes(t, findCandidates(t, { assets }).candidates)
    expect(shapes.get('p1/tall').shape).toBe('arch')
    expect(shapes.get('p1/wide').shape).toBe('pill')
  })
})

describe('selection and output', () => {
  const many = (category: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      templateId: `${category}-${i % 4}`,
      category,
      pageIndex: Math.floor(i / 4),
      el: { id: `e${i}` },
      box: { x: 0, y: 0, w: 100 + i, h: 100 },
    }))

  it('gives every category its share and one picture per page first', () => {
    const chosen = selectByRatio([...many('poster', 8), ...many('resume', 4)], 0.5)
    const by = (c: string) => chosen.filter((x: { category: string }) => x.category === c)
    expect(by('poster')).toHaveLength(4)
    expect(by('resume')).toHaveLength(2)
    const pages = by('poster').map(
      (x: { templateId: string; pageIndex: number }) => `${x.templateId}/${x.pageIndex}`,
    )
    expect(new Set(pages).size).toBe(pages.length)
    expect(selectByRatio(many('poster', 8), 0)).toHaveLength(0)
    expect(selectByRatio(many('poster', 8), 1)).toHaveLength(8)
  })

  it('writes the mask after the radius, a circle as radius, and a ring that stands out', () => {
    const t = template([image({ id: 'a' }), image({ id: 'b', x: 100, y: 600 })])
    const out = applyChoices(
      t,
      new Map([
        ['p1/a', { shape: 'blob-2' }],
        ['p1/b', { shape: 'circle' }],
      ]),
    )
    const [a, b] = out.pages[0].elements
    expect(Object.keys(a).indexOf('mask')).toBe(Object.keys(a).indexOf('radius') + 1)
    expect(a).toMatchObject({ radius: 0, mask: 'blob-2', borderColor: '#1F2A44' })
    expect(a.borderWidth).toBeGreaterThanOrEqual(3)
    expect(b).toMatchObject({ radius: 'circle' })
    expect(b.mask).toBeUndefined()
    expect(t.pages[0].elements[0]).not.toHaveProperty('mask')
    const none = applyChoices(t, new Map([['p1/a', { shape: 'arch' }]]), { borderMode: 'none' })
    expect(none.pages[0].elements[0]).not.toHaveProperty('borderColor')
  })

  it('picks the ring from the ground behind the picture', () => {
    const t = template([])
    expect(borderColor(t, '#F4E9D8', 'auto')).toBe('#1F2A44')
    expect(borderColor(t, '#1F2A44', 'auto')).toBe('#F4E9D8')
    expect(borderColor(t, '#1F2A44', 'white')).toBe('#FFFFFF')
    expect(borderColor(t, '#FFFFFF', 'white')).toBeNull()
  })

  it('reads the subject from the prompt, ignoring negated clauses', () => {
    expect(pictureSubject(assets['still.webp'])).toMatchObject({ figure: false, textLike: false })
    expect(pictureSubject({ prompt: 'Subject: a baker kneading dough.' }).figure).toBe(true)
    expect(
      pictureSubject({ prompt: 'Subject: a shelf of jars, no labels or lettering.' }).textLike,
    ).toBe(false)
  })

  it('edits only the shaped keys in the file text, keeping its formatting', () => {
    const t = template([text(), image({ naturalAspect: 1 })], { tags: ['a', 'b'] })
    // a hand-formatted file: inline arrays, 1.0, a group, no final newline
    const src = JSON.stringify(t, null, 2)
      .replace('"tags": []', '"tags": ["a", "b"]')
      .replace(/"tags": \[\n\s*"a",\n\s*"b"\n\s*\]/, '"tags": ["a", "b"]')
      .replace('"naturalAspect": 1', '"naturalAspect": 1.0')
    const choices = new Map([['p1/img', { shape: 'blob-1' }]])
    const out = applyChoicesToText(src, t, choices)
    expect(JSON.parse(out)).toEqual(applyChoices(t, choices))
    expect(out).toContain('"tags": ["a", "b"]')
    expect(out).toContain('"naturalAspect": 1.0')
    expect(out).toMatch(/"radius": 0,\n\s+"mask": "blob-1",/)
    expect(out.endsWith('}')).toBe(true)
    // every other line is untouched; the last key gains the comma before the ring
    const added = out.split('\n').filter((l: string) => !src.split('\n').includes(l))
    expect(added.map((l: string) => l.trim().split(':')[0])).toEqual([
      '"mask"',
      '"naturalAspect"',
      '"borderColor"',
      '"borderWidth"',
    ])
  })
})
