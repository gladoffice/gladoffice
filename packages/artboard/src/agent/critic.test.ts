// SPDX-License-Identifier: Apache-2.0
// The design critic (docs/spec/agent-editors.md, Design critic): a positive and a negative
// fixture per check, measured with the estimate layouter (the CLI's).
import { describe, expect, it } from 'vitest'
import type { CanvasElement, DocKind, GroupElement } from '../types'
import { createDocument, createImage, createLine, createShape, createText } from '../utils/factory'
import {
  critiqueDesign,
  estimateLayouter,
  headerSize,
  pictureHeaderSize,
  type CriticCheck,
  type CriticOptions,
} from './critic'
import { groundPage, sampleGround } from './design-check'

function doc(
  kind: DocKind,
  elements: CanvasElement[],
  size: [number, number] = [1920, 1080],
  background = '#ffffff',
) {
  const d = createDocument({ width: size[0], height: size[1] })
  d.kind = kind
  d.pages[0]!.background = background
  d.pages[0]!.elements = elements
  return d
}

function critique(d: ReturnType<typeof doc>, opts: Partial<CriticOptions> = {}) {
  return critiqueDesign(d, { layouter: estimateLayouter, ...opts })
}

const only = (issues: ReturnType<typeof critique>, check: CriticCheck) =>
  issues.filter((i) => i.check === check)

/** a text large enough for a slide, black on white */
const text = (partial: Parameters<typeof createText>[0]) =>
  createText({ fontSize: 40, color: '#111111', ...partial })

function png(width: number, height: number, colourType = 0): string {
  const b = new Uint8Array(33)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, width)
  new DataView(b.buffer).setUint32(20, height)
  b[25] = colourType
  return `data:image/png;base64,${btoa(String.fromCharCode(...b))}`
}

describe('design critic', () => {
  it('overflow flags a fixed box its text outgrows and passes one it fits', () => {
    const long = text({
      id: 'long',
      text: 'A sentence that is far too long for this small fixed box',
      width: 300,
      height: 50,
      autoHeight: false,
    })
    const fits = text({
      id: 'fits',
      text: 'Short',
      y: 400,
      width: 300,
      height: 60,
      autoHeight: false,
    })
    const grows = text({ id: 'grows', text: long.text, y: 600, width: 300, height: 50 })
    const issues = only(critique(doc('deck', [long, fits, grows])), 'overflow')
    expect(issues.map((i) => i.ids[0])).toEqual(['long'])
    expect(issues[0]!.severity).toBe('error')
    expect(issues[0]!.fix).toMatch(/px tall/)
  })

  it('off-page flags text past the page edge and passes a bleeding picture', () => {
    const out = text({ id: 'out', text: 'Quarterly results', x: 1750, y: 100, width: 400 })
    const bleed = createImage({
      id: 'bleed',
      src: png(4000, 4000),
      x: -200,
      y: 500,
      width: 600,
      height: 400,
    })
    const issues = only(critique(doc('deck', [bleed, out])), 'off-page')
    expect(issues.map((i) => i.ids)).toEqual([['out']])
  })

  it('overlap flags text over text and passes text on its own card', () => {
    const a = text({ id: 'a', text: 'First heading', x: 100, y: 100, width: 600 })
    const b = text({ id: 'b', text: 'Second line', x: 120, y: 110, width: 600 })
    const card = createShape({
      id: 'card',
      x: 80,
      y: 500,
      width: 700,
      height: 200,
      fill: '#eef2ff',
    })
    const label = text({ id: 'label', text: 'On its card', x: 100, y: 520, width: 600 })
    const issues = only(critique(doc('deck', [a, b, card, label])), 'overlap')
    expect(issues).toHaveLength(1)
    expect(issues[0]!.ids.sort()).toEqual(['a', 'b'])
    expect(issues[0]!.severity).toBe('error')
  })

  // a job title running into a skills list in the next column (showcase 13, 2026-11-05)
  it('overlap flags texts that touch and passes a tight stack with its gap', () => {
    const role = text({
      id: 'role',
      text: 'Product Designer · 2018 – 2021',
      fontSize: 13,
      lineHeight: 1.2,
      x: 528,
      y: 468,
      width: 300,
      height: 16,
    })
    const skill = text({
      id: 'skill',
      text: 'Figma',
      fontSize: 13,
      lineHeight: 1.2,
      x: 564,
      y: 478,
      width: 200,
      height: 16,
    })
    // a heading and its body one line apart, as templates stack them
    const head = text({
      id: 'head',
      text: 'Experience',
      fontSize: 13,
      lineHeight: 1.2,
      x: 100,
      y: 600,
      width: 300,
      height: 16,
    })
    const body = text({
      id: 'body',
      text: 'Lead Product Designer',
      fontSize: 13,
      lineHeight: 1.2,
      x: 100,
      y: 620,
      width: 300,
      height: 16,
    })
    const issues = only(critique(doc('design', [role, skill, head, body], [816, 1056])), 'overlap')
    expect(issues.map((i) => i.ids.sort())).toEqual([['role', 'skill']])
    expect(issues[0]!.severity).toBe('warn')
  })

  // a résumé on the 1080×1080 New Design canvas with its sections added twice (2026-11-05)
  it('overlap names a duplicate text and removes the copy drawn above', () => {
    const body = 'Lead Product Designer at Northwind, 2021 to now. Design systems for 40 teams.'
    const first = text({ id: 'exp', text: body, fontSize: 24, x: 80, y: 300, width: 600 })
    const copy = text({ id: 'exp-2', text: body, fontSize: 24, x: 84, y: 306, width: 600 })
    const issues = only(critique(doc('design', [first, copy], [1080, 1080])), 'overlap')
    expect(issues).toHaveLength(1)
    expect(issues[0]!.severity).toBe('error')
    expect(issues[0]!.message).toMatch(/same text twice/)
    expect(issues[0]!.fix).toContain('removeElement {"id":"exp-2"}')
  })

  // an FAQ answer running into the next question (2026-11-05)
  it('overlap names the lower text and the move that clears it', () => {
    const answer = text({
      id: 'a1',
      text: 'Yes. Every plan includes unlimited projects and exports to PDF and PowerPoint.',
      fontSize: 28,
      x: 100,
      y: 200,
      width: 900,
    })
    const next = text({
      id: 'q2',
      text: 'Can I cancel at any time?',
      fontSize: 28,
      fontWeight: 700,
      x: 100,
      y: 250,
      width: 900,
    })
    const issues = only(critique(doc('design', [answer, next], [1080, 1080])), 'overlap')
    expect(issues).toHaveLength(1)
    const fix = issues[0]!.fix
    const dy = Number(/move \{"id":"q2","dy":(\d+)\}/.exec(fix)?.[1])
    expect(dy).toBeGreaterThan(0)
    expect(fix).toContain('a1')
    // the named move clears them
    const moved = { ...next, y: next.y + dy }
    expect(only(critique(doc('design', [answer, moved], [1080, 1080])), 'overlap')).toEqual([])
  })

  // bullets drawn at the box's left while the text sits right (showcase 03, 2026-11-05)
  it("overlap counts a right-aligned list's markers as its glyphs", () => {
    const label = text({
      id: 'label',
      text: 'The solution',
      fontSize: 40,
      x: 120,
      y: 500,
      width: 180,
      align: 'right',
    })
    const list = text({
      id: 'list',
      text: 'Everything is captured.\nSync happens when it can.\nEach entry keeps its time.',
      fontSize: 32,
      x: 130,
      y: 520,
      width: 1700,
      align: 'right',
      listStyle: 'bullet',
    })
    const issues = only(critique(doc('deck', [label, list])), 'overlap')
    expect(issues.map((i) => i.ids.sort())).toEqual([['label', 'list']])
  })

  it('overflow flags a paragraph wrapped a letter or two a line', () => {
    const narrow = text({ id: 'narrow', text: 'AGENDA', fontSize: 40, x: 100, y: 100, width: 40 })
    const fine = text({
      id: 'fine',
      text: 'A heading that wraps over two lines',
      fontSize: 40,
      x: 100,
      y: 400,
      width: 500,
    })
    const issues = only(critique(doc('deck', [narrow, fine])), 'overflow').filter((i) =>
      /letter/.test(i.message),
    )
    expect(issues.map((i) => i.ids)).toEqual([['narrow']])
    expect(issues[0]!.severity).toBe('error')
  })

  // letterSpacing 2 (meant as px) spread an eyebrow's letters a font size apart (showcase 04)
  it('letter-spacing flags tracking over half an em', () => {
    const wide = text({
      id: 'wide',
      text: 'THE PROBLEM',
      fontSize: 26,
      letterSpacing: 2,
      x: 140,
      y: 110,
      width: 600,
    })
    const tracked = text({
      id: 'tracked',
      text: 'THE SOLUTION',
      fontSize: 26,
      letterSpacing: 0.2,
      x: 140,
      y: 300,
      width: 600,
    })
    const issues = only(critique(doc('deck', [wide, tracked])), 'letter-spacing')
    expect(issues.map((i) => i.ids)).toEqual([['wide']])
    expect(issues[0]!.severity).toBe('warn')
  })

  // a wave band through a title, a ring half over a heading (real-model designs 09-11)
  it('crossing flags a decoration whose edge crosses a text and passes a panel, a highlight and a far shape', () => {
    const title = text({
      id: 'title',
      text: 'Taco Tuesday',
      fontSize: 120,
      x: 60,
      y: 100,
      width: 1000,
    })
    const wave = createShape({
      id: 'wave',
      shapeId: 'wave',
      x: -80,
      y: 150,
      width: 1240,
      height: 220,
      fill: '#2fa24a',
    })
    const panel = createShape({
      id: 'panel',
      x: 40,
      y: 500,
      width: 1200,
      height: 300,
      fill: '#1e1b3a',
    })
    const inPanel = text({
      id: 'inPanel',
      text: 'Inside its panel',
      color: '#ffffff',
      x: 80,
      y: 560,
      width: 800,
    })
    const mark = createShape({
      id: 'mark',
      x: 1400,
      y: 118,
      width: 200,
      height: 24,
      fill: '#ffe14d',
    })
    const marked = text({
      id: 'marked',
      text: 'Highlighted words here',
      x: 1300,
      y: 100,
      width: 600,
    })
    const far = createShape({
      id: 'far',
      shapeId: 'ellipse',
      x: 1500,
      y: 800,
      width: 200,
      height: 200,
      fill: '#ff5a5f',
    })
    const issues = only(
      critique(doc('design', [wave, panel, mark, far, title, inPanel, marked])),
      'crossing',
    )
    expect(issues.map((i) => i.ids)).toEqual([['title', 'wave']])
    expect(issues[0]!.severity).toBe('error')
    expect(issues[0]!.message).toMatch(/Taco Tuesday/)
  })

  // blind round 23: a timeline's dashed route and end circle through "GENERAL AVAILABILITY"
  it('crossing flags a dashed line, a ring and a dot on a label and passes an underline, a frame around the text and a full-page ground', () => {
    const ground = createShape({
      id: 'ground',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      fill: '#f2efe6',
    })
    const ga = text({
      id: 'ga',
      text: 'GENERAL AVAILABILITY',
      fontSize: 28,
      x: 1200,
      y: 600,
      width: 600,
    })
    const route = createLine({
      id: 'route',
      x: 1100,
      y: 498,
      width: 400,
      height: 8,
      rotation: 90,
      strokeStyle: 'dashed',
      strokeWidth: 4,
    })
    const date = text({ id: 'date', text: 'MARCH 2027', fontSize: 52, x: 100, y: 300, width: 500 })
    const ring = createShape({
      id: 'ring',
      shapeId: 'ellipse',
      x: 60,
      y: 290,
      width: 80,
      height: 80,
      fill: 'transparent',
      stroke: '#e8501a',
      strokeWidth: 4,
    })
    const beta = text({ id: 'beta', text: 'Beta opens', x: 100, y: 700, width: 500 })
    const dot = createShape({
      id: 'dot',
      shapeId: 'ellipse',
      x: 88,
      y: 712,
      width: 24,
      height: 24,
      fill: '#e8501a',
    })
    const under = text({ id: 'under', text: 'Underlined', x: 900, y: 200, width: 400 })
    const rule = createLine({ id: 'rule', x: 900, y: 230, width: 400, height: 8, strokeWidth: 3 })
    const framed = text({ id: 'framed', text: 'Framed', x: 900, y: 820, width: 400 })
    const frame = createShape({
      id: 'frame',
      x: 870,
      y: 790,
      width: 460,
      height: 110,
      fill: 'transparent',
      stroke: '#1a1f1a',
      strokeWidth: 3,
    })
    const issues = only(
      critique(doc('deck', [ground, route, ring, dot, rule, frame, ga, date, beta, under, framed])),
      'crossing',
    )
    expect(issues.map((i) => i.ids).sort()).toEqual([
      ['beta', 'dot'],
      ['date', 'ring'],
      ['ga', 'route'],
    ])
    expect(issues.every((i) => i.severity === 'error')).toBe(true)
    expect(issues.find((i) => i.ids[0] === 'ga')!.message).toMatch(/GENERAL AVAILABILITY/)
  })

  it('leftover flags a note to the maker and passes a frame label that names its content', () => {
    const note = text({
      id: 'note',
      text: 'Insert photo of the app in the field',
      x: 100,
      y: 100,
      width: 1200,
    })
    const label = text({
      id: 'label',
      text: 'Harbor Notes on a phone in the field',
      x: 100,
      y: 400,
      width: 1200,
    })
    const issues = only(critique(doc('deck', [note, label])), 'leftover')
    expect(issues.map((i) => [i.ids, i.severity])).toEqual([[['note'], 'error']])
    expect(issues[0]!.message).toMatch(/Insert photo/)
  })

  // owner decision, 2026-11-09 (blind round 27): empty photo frames read as unfinished
  it('empty-frame flags a picture frame with no picture and passes a placed picture', () => {
    const empty = createImage({ id: 'empty', x: 1000, y: 200, width: 800, height: 600 })
    const photo = createImage({
      id: 'photo',
      src: png(800, 600),
      x: 100,
      y: 200,
      width: 800,
      height: 600,
    })
    const issues = only(critique(doc('deck', [empty, photo])), 'empty-frame')
    expect(issues.map((i) => [i.ids, i.severity])).toEqual([[['empty'], 'warn']])
    expect(issues[0]!.fix).toMatch(/real picture|type, colour or pattern/)
  })
  // docs/spec/video.md, 11, Slots: a frame meant for the user's material
  it('a slot is not an empty frame', () => {
    const slot = createImage({ id: 'slot', slot: 'video', x: 100, y: 200, width: 800, height: 600 })
    expect(only(critique(doc('deck', [slot])), 'empty-frame')).toEqual([])
  })

  // real-model evaluation, 2026-11-13: a menu page added to a three-page café site in its
  // style, linked from no nav, footer or button, and reviewed as clean
  function site(kind: DocKind, linkThird: 'none' | 'nav' | 'run' | 'self') {
    const d = createDocument({ width: 1440, height: 900 })
    d.kind = kind
    d.pages = ['home', 'about', 'menu'].map((id) => ({
      id,
      name: id,
      background: '#ffffff',
      elements: [],
    }))
    const nav = (page: string): GroupElement => ({
      id: `nav-${page}`,
      type: 'group',
      x: 0,
      y: 0,
      width: 1440,
      height: 80,
      rotation: 0,
      opacity: 1,
      children: [
        text({
          id: `${page}-home`,
          text: 'Home',
          x: 900,
          y: 24,
          width: 100,
          height: 32,
          link: { page: 'home' },
        }),
        text({
          id: `${page}-about`,
          text: 'About',
          x: 1020,
          y: 24,
          width: 100,
          height: 32,
          link: { page: 'about' },
        }),
      ],
    })
    for (const page of d.pages) page.elements = [nav(page.id)]
    const about = d.pages[1]!.elements
    if (linkThird === 'nav')
      (about[0] as GroupElement).children.push(
        text({
          id: 'about-menu',
          text: 'Menu',
          x: 1140,
          y: 24,
          width: 100,
          height: 32,
          link: { page: 'menu' },
        }),
      )
    if (linkThird === 'run')
      about.push(
        text({
          id: 'see',
          text: 'See the menu',
          x: 100,
          y: 400,
          width: 400,
          height: 40,
          paragraphs: [{ runs: [{ text: 'See the menu', href: 'page:menu' }] }],
        }),
      )
    if (linkThird === 'self')
      d.pages[2]!.elements.push(
        text({
          id: 'top',
          text: 'Back to top',
          x: 100,
          y: 800,
          width: 300,
          height: 40,
          link: { page: 'menu' },
        }),
      )
    return d
  }

  it('unlinked-page flags a site page no other page links to and passes one the nav links to', () => {
    for (const how of ['none', 'self'] as const) {
      const issues = only(critique(site('site', how)), 'unlinked-page')
      expect(issues.map((i) => [i.page, i.severity])).toEqual([[2, 'warn']])
      expect(issues[0]!.message).toMatch(/"menu"/)
      expect(issues[0]!.fix).toMatch(/navigation/)
      expect(issues[0]!.fix).toContain('setLink')
      expect(issues[0]!.fix).toContain('"page": "menu"')
    }
    expect(only(critique(site('app', 'none')), 'unlinked-page').map((i) => i.page)).toEqual([2])
    for (const how of ['nav', 'run'] as const)
      expect(only(critique(site('site', how)), 'unlinked-page')).toEqual([])
    // one page checked: the links of the others still count, and other pages stay out
    expect(only(critique(site('site', 'nav'), { pages: [2] }), 'unlinked-page')).toEqual([])
    expect(only(critique(site('site', 'none'), { pages: [1] }), 'unlinked-page')).toEqual([])
    expect(only(critique(site('site', 'none'), { pages: [2] }), 'unlinked-page')).toHaveLength(1)
  })

  it('unlinked-page never flags a deck or a design', () => {
    for (const kind of ['deck', 'design'] as const)
      expect(only(critique(site(kind, 'none')), 'unlinked-page')).toEqual([])
  })

  // a two-line title whose last line runs under the price cards drawn after it (live check
  // 2026-11-07, run E slide 4): too little of its glyphs to count as hidden, design_check clean
  it('overlap flags a card drawn over part of a text and passes a card clear of it', () => {
    const title = (id: string, y: number) =>
      text({
        id,
        text: 'Two plans, no\nper-seat surprises.',
        fontFamily: 'Instrument Serif',
        fontSize: 120,
        lineHeight: 0.95,
        x: 100,
        y,
        width: 1000,
        height: 130,
      })
    const card = (id: string, y: number) =>
      createShape({ id, x: 100, y, width: 800, height: 580, fill: '#e6e4df' })
    // Instrument Serif is narrow: each line as wide as the app measured it (878 px for the second)
    const narrow = {
      layouter: {
        layout: (runs: { text: string; font: string }[]) => {
          const size = Number(/([\d.]+)px/.exec(runs[0]!.font)?.[1] ?? 16)
          const text = runs.map((r) => r.text).join('')
          return { lines: [text], width: text.length * 0.385 * size }
        },
      },
    }
    const cut = only(
      critique(doc('deck', [title('title', 170), card('card', 380)]), narrow),
      'overlap',
    )
    expect(cut.map((i) => [i.ids, i.severity])).toEqual([[['title', 'card'], 'error']])
    expect(cut[0]!.message).toMatch(/partly hidden/)
    // the same title with the card below its last line, and a label on its own card
    const label = text({ id: 'label', text: 'SOLO', x: 150, y: 470 })
    expect(
      only(
        critique(doc('deck', [title('clear', 170), card('below', 420), label]), narrow),
        'overlap',
      ),
    ).toEqual([])
  })

  it('overlap calls a text under a picture that can have see-through parts maybe hidden, and offers no fix op', () => {
    const under = (src: string) => [
      text({ id: 'title', text: 'Quarterly results', x: 100, y: 100, width: 600 }),
      createImage({ id: 'cutout', src, x: 0, y: 0, width: 900, height: 900 }),
    ]
    const found = (src: string) => only(critique(doc('deck', under(src))), 'overlap')
    expect(found(png(900, 900, 2)).map((i) => [i.severity, i.ids])).toEqual([
      ['error', ['title', 'cutout']],
    ])
    const maybe = found(png(900, 900, 6))
    expect(maybe.map((i) => [i.severity, i.ids, i.tries])).toEqual([
      ['warn', ['title', 'cutout'], undefined],
    ])
    expect(maybe[0]!.message).toMatch(/may be hidden under image cutout/)
    // an opaque card above the cut-out still hides it for certain
    const card = createShape({ id: 'card', x: 0, y: 0, width: 900, height: 900, fill: '#e6e4df' })
    const both = only(critique(doc('deck', [...under(png(900, 900, 6)), card])), 'overlap')
    expect(both.map((i) => [i.severity, i.ids])).toEqual([['error', ['title', 'card']]])
  })

  it('crossing sees a line through a picture that can have see-through parts', () => {
    const page = (src: string) => [
      createLine({ id: 'rule', x: 100, y: 121, width: 200, height: 8, strokeWidth: 4 }),
      createImage({ id: 'badge', src, x: 80, y: 80, width: 900, height: 120 }),
      text({ id: 'label', text: 'General availability', fontSize: 40, x: 150, y: 100, width: 600 }),
    ]
    expect(only(critique(doc('deck', page(png(900, 120, 2)))), 'crossing')).toEqual([])
    expect(
      only(critique(doc('deck', page(png(900, 120, 6)))), 'crossing').map((i) => i.ids),
    ).toEqual([['label', 'rule']])
  })

  it('text-on-picture flags busy pixels without a scrim and passes a scrimmed picture', () => {
    const photo = createImage({
      id: 'photo',
      src: png(3000, 2000),
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
    })
    const title = text({
      id: 'title',
      text: 'Over the photo',
      color: '#ffffff',
      x: 200,
      y: 200,
      width: 800,
    })
    const busy = critique(doc('deck', [photo, title]), {
      ground: () => ({ lo: 0.02, hi: 0.9, std: 0.3 }),
    })
    expect(only(busy, 'text-on-picture').map((i) => [i.ids, i.severity])).toEqual([
      [['title', 'photo'], 'warn'],
    ])
    // without pixels (the CLI) it is not measured
    expect(only(critique(doc('deck', [photo, title])), 'text-on-picture')[0]!.severity).toBe('info')
    const scrim = createShape({
      id: 'scrim',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      fill: '#000000',
      opacity: 0.6,
    })
    const calm = critique(doc('deck', [photo, scrim, title]), {
      ground: () => ({ lo: 0.02, hi: 0.05, std: 0.01 }),
    })
    expect(only(calm, 'text-on-picture')).toEqual([])
    expect(only(calm, 'contrast')).toEqual([])
    // the scrim alone is enough where there are no pixels
    expect(only(critique(doc('deck', [photo, scrim, title])), 'text-on-picture')).toEqual([])
  })

  it('contrast flags grey on grey and passes AA-large headings against the real ground', () => {
    const grey = text({
      id: 'grey',
      text: 'Hard to read',
      color: '#999999',
      fontSize: 16,
      width: 400,
    })
    const issues = critique(doc('site', [grey], [1440, 900], '#aaaaaa'))
    expect(only(issues, 'contrast').map((i) => [i.ids[0], i.severity])).toEqual([['grey', 'error']])
    // #8a8a8a on white is about 3.4:1: enough for a 48 px heading, not for 16 px text
    const heading = text({
      id: 'heading',
      text: 'Big heading',
      color: '#8a8a8a',
      fontSize: 48,
      width: 600,
    })
    const small = text({
      id: 'small',
      text: 'Small body text',
      color: '#8a8a8a',
      fontSize: 16,
      y: 300,
      width: 600,
    })
    const site = critique(doc('site', [heading, small], [1440, 900]))
    expect(only(site, 'contrast').map((i) => [i.ids[0], i.severity])).toEqual([['small', 'warn']])
    // white text on a dark card over a white page
    const card = createShape({ id: 'card', x: 50, y: 50, width: 800, height: 300, fill: '#1d2939' })
    const onCard = text({
      id: 'on',
      text: 'White on navy',
      color: '#ffffff',
      fontSize: 16,
      width: 400,
    })
    expect(only(critique(doc('site', [card, onCard], [1440, 900])), 'contrast')).toEqual([])
  })

  it("contrast measures text at the edge of an arrow against the arrow, by its preset's outline", () => {
    const arrow = (extra = {}) =>
      createShape({
        ...{ id: 'arrow', shapeId: 'prst:homePlate', x: 100, y: 100, width: 300, height: 120 },
        ...{ fill: '#0b5563', ...extra },
      })
    const on = text({
      ...{ id: 'on', text: 'Hub', color: '#ffffff', fontSize: 16 },
      ...{ x: 108, y: 105, width: 60, height: 24 },
    })
    const found = (shape: CanvasElement) =>
      only(critique(doc('deck', [shape, on], [1920, 1080])), 'contrast').map((i) => i.ids[0])
    expect(found(arrow())).toEqual([])
    // white on the page's white, beyond the corner the flipped arrow leaves free
    expect(found(arrow({ flipH: true, adjust: { adj: 100000 } }))).toEqual(['on'])
  })

  it('contrast measures text on a card inside a turned group against the card', () => {
    // a tilted card (a group turned 2°) on a dark page: its dark text sits on the white card
    const card = createShape({
      id: 'card',
      x: 0,
      y: 0,
      width: 570,
      height: 205,
      fill: '#ffffff',
      shapeId: 'rounded-rect',
    })
    const heading = text({
      id: 'heading',
      text: 'Anstellgut füttern',
      color: '#35231d',
      fontSize: 36,
      x: 23,
      y: 66,
      width: 522,
    })
    const body = text({
      id: 'body',
      text: 'Aktiven Ansatz mit Mehl und Wasser',
      color: '#35231d',
      fontSize: 22,
      x: 24,
      y: 121,
      width: 522,
    })
    const accent = text({
      id: 'accent',
      text: '0 h',
      color: '#ab3c31',
      fontSize: 30,
      x: 24,
      y: 15,
      width: 108,
    })
    const group: GroupElement = {
      id: 'g',
      type: 'group',
      x: 95,
      y: 523,
      width: 570,
      height: 205,
      rotation: -2,
      opacity: 1,
      children: [card, accent, heading, body],
    }
    expect(only(critique(doc('design', [group], [1296, 1728], '#35231d')), 'contrast')).toEqual([])
  })

  // template scan 2026-11-10: text on paper textures and tilted cards taken for black-to-white pictures and the page
  it('contrast measures text on a procedural texture by its colours and on a tilted card by its outline', () => {
    const paper = (base: string, ink: string) => ({
      src: png(256, 256),
      mode: 'tile' as const,
      texture: {
        kind: 'paper' as const,
        seed: 1,
        scale: 1,
        contrast: 0.45,
        colors: [base, ink] as [string, string],
        blend: 'multiply' as const,
        opacity: 0.065,
        base,
      },
    })
    const onPaper = (color: string) => {
      const d = doc(
        'deck',
        [text({ id: 'note', text: 'A note on the paper', color, x: 100, y: 100, width: 900 })],
        [1920, 1080],
        '#EFE6D2',
      )
      d.pages[0]!.backgroundImage = paper('#EFE6D2', '#1A1A1A')
      return only(critique(d), 'contrast').map((i) => i.ids[0])
    }
    expect(onPaper('#1a1a1a')).toEqual([])
    expect(onPaper('#e4dccb')).toEqual(['note'])
    // a page's photo is not measured here: text on it is left to text-on-picture
    const photo = doc('deck', [
      text({ id: 'cap', text: 'Over a photo', color: '#ffffff', x: 100, y: 100, width: 900 }),
    ])
    photo.pages[0]!.backgroundImage = { src: png(4000, 3000), mode: 'stretch' }
    expect(only(critique(photo), 'contrast')).toEqual([])
    expect(only(critique(photo), 'text-on-picture').map((i) => i.severity)).toEqual(['info'])
    // a level text on a card tilted 8° on a dark page: measured against the card
    const tilted = createShape({
      id: 'tilted',
      x: 95,
      y: 523,
      width: 570,
      height: 205,
      fill: '#ffffff',
      rotation: 8,
    })
    const dark = text({
      id: 'dark',
      text: 'On a tilted card',
      color: '#35231d',
      fontSize: 22,
      x: 160,
      y: 600,
      width: 400,
    })
    const pale = text({
      id: 'pale',
      text: 'White on the card',
      color: '#ffffff',
      fontSize: 22,
      x: 160,
      y: 640,
      width: 400,
    })
    expect(
      only(critique(doc('design', [tilted, dark, pale], [1296, 1728], '#35231d')), 'contrast').map(
        (i) => i.ids,
      ),
    ).toEqual([['pale']])
  })

  // template scan 2026-11-10: a nav strip (a pill) and a ticket card taken for the page
  it('contrast measures text near the edge of a pill or a ticket against it', () => {
    const strip = createShape({
      id: 'strip',
      shapeId: 'pill',
      x: 70,
      y: 20,
      width: 1300,
      height: 82,
      fill: '#171d20',
    })
    const link = text({
      id: 'link',
      text: 'Votre couleur',
      color: '#f36b5b',
      fontSize: 24,
      x: 1100,
      y: 40,
      width: 200,
      role: 'nav',
    })
    const ticket = createShape({
      id: 'ticket',
      shapeId: 'ticket',
      x: 100,
      y: 300,
      width: 620,
      height: 572,
      fill: '#304d3e',
    })
    const rate = text({
      id: 'rate',
      text: 'Weekly fee from',
      color: '#f2e6c8',
      fontSize: 30,
      x: 130,
      y: 320,
      width: 400,
    })
    expect(
      only(critique(doc('site', [strip, link, ticket, rate], [1440, 900], '#efe6d2')), 'contrast'),
    ).toEqual([])
  })

  // template scan 2026-11-10: doc-shore-leave-log-g32080, a hand-cut paper drawn as a path
  it('contrast measures text near the edge of a card drawn as its own outline against it', () => {
    const paper = createShape({
      id: 'paper',
      x: 48,
      y: 580,
      width: 698,
      height: 426,
      fill: '#1d2b33',
      path: 'M1 0 L100 2 L99 100 L0 98 Z',
    })
    const note = text({
      id: 'note',
      text: '7–13 September 2026',
      color: '#f2ead8',
      fontSize: 16,
      x: 70,
      y: 960,
      width: 295,
    })
    // the page beyond its slanted edge stays the page
    const out = text({
      id: 'out',
      text: 'Off the paper',
      color: '#f2ead8',
      fontSize: 16,
      x: 400,
      y: 1040,
      width: 295,
    })
    expect(
      only(critique(doc('design', [paper, note, out], [794, 1123], '#f6f0e2')), 'contrast').map(
        (i) => i.ids,
      ),
    ).toEqual([['out']])
  })

  it('contrast measures an active nav link in the colour its state draws it in', () => {
    // pale text on a dark bar; on its own page the link takes the accent
    const navLink = (id: string, accent: string, y: number) =>
      text({
        id,
        text: 'Home',
        color: '#f1ede4',
        fontSize: 15,
        y,
        width: 200,
        role: 'nav',
        navState: { style: 'color', color: accent, active: true },
      })
    const dark = '#141210'
    const site = (el: CanvasElement) =>
      only(critique(doc('site', [el], [1440, 900], dark)), 'contrast')
    // a dim accent fails although the text colour would read
    expect(site(navLink('dim', '#3a3530', 40)).map((i) => i.message)).toEqual([
      expect.stringMatching(/#3a3530/),
    ])
    expect(site(navLink('bright', '#d4e54b', 40))).toEqual([])
    // a filled chip draws the readable colour on its fill: measured on the chip
    const chip = text({
      id: 'chip',
      text: 'Home',
      color: '#f1ede4',
      fontSize: 15,
      width: 200,
      role: 'nav',
      navState: { style: 'pill', color: '#f1ede4', active: true },
    })
    expect(site(chip)).toEqual([])
  })

  it('contrast keeps colour alpha and composites element opacity in sRGB', () => {
    // half-transparent black on white is about 4.0:1: below AA for 16 px text
    const faint = text({
      id: 'faint',
      text: 'Faint body',
      color: '#00000080',
      fontSize: 16,
      width: 400,
    })
    expect(
      only(critique(doc('site', [faint], [1440, 900])), 'contrast').map((i) => i.ids[0]),
    ).toEqual(['faint'])
    // black at 60 % draws #666666 on white, about 5.7:1, measured against the drawn white ground
    const soft = text({
      id: 'soft',
      text: 'Soft body',
      color: '#000000',
      fontSize: 16,
      width: 400,
      opacity: 0.6,
    })
    const white = { lo: 1, hi: 1, std: 0 }
    expect(
      only(critique(doc('site', [soft], [1440, 900]), { ground: () => white }), 'contrast'),
    ).toEqual([])
  })

  it('contrast holds each run to its own size and weight', () => {
    const mixed = text({
      id: 'mixed',
      text: 'Heading\nBody text in grey',
      fontSize: 16,
      width: 800,
      paragraphs: [
        { runs: [{ text: 'Heading', fontSize: 48, color: '#000000' }] },
        { runs: [{ text: 'Body text in grey', color: '#8a8a8a' }] },
      ],
    })
    expect(
      only(critique(doc('site', [mixed], [1440, 900])), 'contrast').map((i) => i.ids[0]),
    ).toEqual(['mixed'])
  })

  it('a round shape hides only the text inside its outline', () => {
    const corner = text({
      id: 'corner',
      text: 'Hello',
      x: 105,
      y: 105,
      width: 100,
      height: 20,
      fontSize: 16,
    })
    const circle = createShape({
      id: 'circle',
      shapeId: 'ellipse',
      x: 100,
      y: 100,
      width: 500,
      height: 500,
      fill: '#123456',
    })
    const hidden = critique(doc('site', [corner, circle], [1440, 900])).filter((i) =>
      i.ids.includes('circle'),
    )
    expect(hidden).toEqual([])
    // a rectangle over it still hides it
    const box = createShape({ id: 'box', x: 100, y: 100, width: 500, height: 500, fill: '#123456' })
    expect(
      critique(doc('site', [corner, box], [1440, 900]))
        .filter((i) => i.ids.includes('box'))
        .map((i) => i.check),
    ).toContain('overlap')
  })

  it('text in a rotated group is placed where the rotation draws it', () => {
    const child = text({ id: 'child', text: 'abcdefghij', x: 450, y: 0, width: 200, fontSize: 16 })
    const group = {
      id: 'g',
      type: 'group' as const,
      x: 500,
      y: 200,
      width: 400,
      height: 200,
      rotation: 180,
      opacity: 1,
      children: [child],
    }
    expect(only(critique(doc('design', [group], [1000, 800])), 'off-page')).toEqual([])
  })

  it('the ground behind text keeps text backgrounds and drops only the glyphs', () => {
    const boxed = text({
      id: 'boxed',
      text: 'On black',
      color: '#ffffff',
      backgroundColor: '#000000',
      shadow: { color: '#000000', blur: 4, x: 0, y: 2 },
      paragraphs: [{ runs: [{ text: 'On black', color: '#ff0000', highlight: '#00ff00' }] }],
    })
    const [ground] = groundPage(doc('site', [boxed]).pages[0]!).elements as (typeof boxed)[]
    expect(ground).toMatchObject({
      backgroundColor: '#000000',
      opacity: boxed.opacity,
      color: 'transparent',
    })
    expect(ground!.shadow).toBeUndefined()
    expect(ground!.paragraphs![0]!.runs[0]).toMatchObject({
      color: 'transparent',
      highlight: '#00ff00',
    })
    // the sample keeps the ground's colour, not only its luminance
    const red = { data: new Uint8ClampedArray([255, 0, 0, 255]), width: 1, height: 1 }
    expect(sampleGround(red, 1, [0, 0, 1, 1])).toMatchObject({
      loRgb: [255, 0, 0],
      hiRgb: [255, 0, 0],
    })
  })

  it("small-text uses the kind's minimum", () => {
    const tiny = text({ id: 'tiny', text: 'Fine print', fontSize: 16 })
    const smallish = text({ id: 'smallish', text: 'Fine print', fontSize: 22, y: 300 })
    const fine = text({ id: 'fine', text: 'Readable', fontSize: 28, y: 500 })
    const deck = only(critique(doc('deck', [tiny, smallish, fine])), 'small-text')
    expect(deck.map((i) => [i.ids[0], i.severity])).toEqual([
      ['tiny', 'error'],
      ['smallish', 'warn'],
    ])
    const web = only(
      critique(
        doc(
          'site',
          [
            text({ id: 'w13', text: 'Body', fontSize: 13 }),
            text({ id: 'w15', text: 'Body', fontSize: 15, y: 300 }),
          ],
          [1440, 900],
        ),
      ),
      'small-text',
    )
    expect(web.map((i) => i.ids[0])).toEqual(['w13'])
  })

  it('a portrait deck is read on a phone: larger text, and no picture 1920 px wide', () => {
    const texts = [
      text({ id: 'small', text: 'Fine print', fontSize: 26 }),
      text({ id: 'ok', text: 'Readable', fontSize: 36, y: 500 }),
      text({ id: 'caption', role: 'caption', text: 'A caption', fontSize: 28, y: 700 }),
    ]
    const small = (size: [number, number]) =>
      only(critique(doc('deck', texts, size)), 'small-text').flatMap((i) => i.ids)
    expect(small([1080, 1920])).toEqual(['small'])
    expect(small([1920, 1080])).toEqual([])
    // the slide's own height counts, not the document's
    const mixed = doc('deck', texts, [1080, 608])
    mixed.pages[0]!.height = 1920
    expect(only(critique(mixed), 'small-text').flatMap((i) => i.ids)).toEqual(['small'])
    const picture = createImage({ src: png(1080, 1920), x: 0, y: 0, width: 1080, height: 1920 })
    expect(only(critique(doc('deck', [picture], [1080, 1920])), 'upscaled')).toEqual([])
  })

  it('orphan flags a single word or CJK character on the last line', () => {
    // 24 px estimate: four "xxxx " words a 300 px line, twelve CJK characters
    const t = (id: string, s: string, role?: 'title') =>
      text({ id, text: s, fontSize: 24, width: 300, ...(role ? { role } : {}) })
    const latin = t('latin', 'aaaa bbbb cccc dddd eeee', 'title')
    const even = t('even', 'aaaa bbbb cccc dddd eeee ffff')
    const cjk = t('cjk', '一二三四五六七八九十甲乙丙。')
    const fine = t('fine', '一二三四五六七八九十甲乙丙丁')
    const issues = only(critique(doc('deck', [latin, even, cjk, fine])), 'orphan')
    expect(issues.map((i) => [i.ids[0], i.severity])).toEqual([
      ['latin', 'warn'],
      ['cjk', 'info'],
    ])
    expect(issues[0]!.message).toMatch(/"eeee"/)
    expect(issues[0]!.fix).toMatch(/widen the box by \d+ px/)
  })

  it('kinsoku flags closing punctuation at a line start and opening at a line end', () => {
    const start = text({ id: 'start', text: '这是第一行\n。第二行', width: 800 })
    const end = text({ id: 'end', text: '他说「\n你好」', y: 300, width: 800 })
    const fine = text({ id: 'fine', text: '这是一句话，没有问题。', y: 600, width: 800 })
    const issues = only(critique(doc('deck', [start, end, fine])), 'kinsoku')
    expect(issues.map((i) => i.ids[0]).sort()).toEqual(['end', 'start'])
  })

  it('misaligned flags edges 1 to 4 px apart and passes exact or distant ones', () => {
    const a = createShape({ id: 'a', x: 100, y: 100, width: 300, height: 100 })
    const b = createShape({ id: 'b', x: 102, y: 260, width: 300, height: 100 })
    const issues = only(critique(doc('deck', [a, b])), 'misaligned')
    expect(issues).toHaveLength(1)
    expect(issues[0]!.ids.sort()).toEqual(['a', 'b'])
    expect(issues[0]!.fix).toMatch(/move b to x 100/)
    const exact = createShape({ id: 'c', x: 100, y: 260, width: 300, height: 100 })
    const apart = createShape({ id: 'd', x: 140, y: 420, width: 220, height: 100 })
    expect(only(critique(doc('deck', [a, exact, apart])), 'misaligned')).toEqual([])
  })

  // video gaps: rays computed from optics drew near-miss warnings against their pills
  it('a diagonal line takes no part in edge alignment', () => {
    const a = createShape({ id: 'a', x: 100, y: 100, width: 300, height: 100 })
    const ray = createLine({
      id: 'ray',
      x: 102,
      y: 260,
      width: 300,
      height: 100,
      connector: { kind: 'straight' },
    })
    expect(only(critique(doc('deck', [a, ray])), 'misaligned')).toEqual([])
  })

  it('a level line and an upright box still take part in edge alignment, a rotated one does not', () => {
    const a = createShape({ id: 'a', x: 100, y: 100, width: 300, height: 100 })
    const level = createLine({
      id: 'level',
      x: 102,
      y: 260,
      width: 300,
      height: 0,
      connector: { kind: 'straight' },
    })
    const issues = only(critique(doc('deck', [a, level])), 'misaligned')
    expect(issues).toHaveLength(1)
    expect(issues[0]!.ids.sort()).toEqual(['a', 'level'])
    const tilted = createShape({
      id: 'tilted',
      x: 102,
      y: 260,
      width: 300,
      height: 100,
      rotation: 30,
    })
    expect(only(critique(doc('deck', [a, tilted])), 'misaligned')).toEqual([])
  })

  it('uneven-gaps flags a row of cards with uneven gaps and passes even ones', () => {
    const row = (xs: number[]) =>
      xs.map((x, i) => createShape({ id: `c${i}`, x, y: 300, width: 200, height: 200 }))
    const uneven = only(critique(doc('deck', row([100, 340, 620]))), 'uneven-gaps')
    expect(uneven).toHaveLength(1)
    expect(uneven[0]!.message).toMatch(/40, 80/)
    expect(only(critique(doc('deck', row([100, 340, 580]))), 'uneven-gaps')).toEqual([])
  })

  it('empty-area flags a crowded half beside an empty half and passes a calm title page', () => {
    const crowded: CanvasElement[] = []
    for (let r = 0; r < 4; r++)
      for (let q = 0; q < 3; q++)
        crowded.push(
          createShape({
            id: `s${r}${q}`,
            x: 40 + q * 290,
            y: 40 + r * 250,
            width: 270,
            height: 230,
          }),
        )
    const issues = only(critique(doc('deck', crowded)), 'empty-area')
    expect(issues).toHaveLength(1)
    expect(issues[0]!.box[0]).toBeGreaterThan(800)
    const calm = [
      text({
        id: 'title',
        text: 'Annual review',
        fontSize: 96,
        x: 460,
        y: 380,
        width: 1000,
        align: 'center',
      }),
      text({
        id: 'sub',
        text: 'October 2026',
        fontSize: 40,
        x: 660,
        y: 520,
        width: 600,
        align: 'center',
      }),
      createShape({ id: 'rule', x: 860, y: 600, width: 200, height: 6 }),
    ]
    expect(only(critique(doc('deck', calm)), 'empty-area')).toEqual([])
  })

  // blind round 24: the review deleted invented facts and left "mostly empty boxes and bare space"
  it('hollow-box flags a card with only a heading, a mostly empty card and an empty one in a row, and passes a full card, a colour block and a picture frame', () => {
    const card = (id: string, x: number, width = 500) =>
      createShape({ id, x, y: 200, width, height: 700, fill: '#eeeeee' })
    const hollow = only(
      critique(
        doc('deck', [
          card('solo', 100),
          text({ id: 'soloName', text: 'Solo', x: 140, y: 240, width: 400 }),
          card('team', 700),
          text({ id: 'teamName', text: 'Team', x: 740, y: 240, width: 400 }),
          text({
            id: 'teamBody',
            text: 'Shared notebooks for the whole field crew, synced offline.',
            x: 740,
            y: 300,
            width: 400,
          }),
          card('third', 1300),
        ]),
      ),
      'hollow-box',
    )
    expect(hollow.map((i) => i.ids[0]).sort()).toEqual(['solo', 'team', 'third'])
    expect(hollow.every((i) => i.severity === 'warn')).toBe(true)
    expect(hollow.find((i) => i.ids[0] === 'solo')!.message).toMatch(/only "Solo"/)
    expect(hollow.find((i) => i.ids[0] === 'third')!.message).toMatch(/empty while/)
    const lines = Array.from({ length: 8 }, (_, i) =>
      text({
        id: `line${i}`,
        text: `Offline sync for line ${i + 1}.`,
        x: 140,
        y: 240 + i * 80,
        width: 400,
      }),
    )
    const frame = createImage({
      id: 'photo',
      src: png(420, 560),
      x: 1340,
      y: 240,
      width: 420,
      height: 560,
    })
    const fine = [card('full', 100), ...lines, card('block', 700, 300), card('frame', 1300), frame]
    expect(only(critique(doc('deck', fine)), 'hollow-box')).toEqual([])
  })

  // blind round 24: a 0.15 grey curve behind "STARTS SOON." was not reported
  it('crossing counts a faint stroke from 12 % opacity', () => {
    const title = text({
      id: 'title',
      text: 'THE EXPEDITION STARTS SOON.',
      fontSize: 80,
      x: 100,
      y: 100,
      width: 1600,
    })
    const curve = createLine({
      id: 'curve',
      x: 0,
      y: 140,
      width: 1920,
      height: 8,
      strokeWidth: 12,
      stroke: 'rgba(26, 31, 26, 0.13)',
    })
    expect(only(critique(doc('deck', [curve, title])), 'crossing').map((i) => i.ids)).toEqual([
      ['title', 'curve'],
    ])
  })

  // template scan 2026-11-09: 83 % of crossings were a filled shape behind its own text
  it('crossing passes a pill, a speech bubble, a card and a glow behind their text and flags a stamp over a word and a dot under part of a label', () => {
    // presentation-pustak-cycle-books-g31797, page 8: the CTA's pill
    const pill = createShape({
      id: 'cta-bg',
      shapeId: 'pill',
      x: 760,
      y: 680,
      width: 480,
      height: 90,
      fill: '#F2EDE4',
    })
    const cta = text({
      id: 'cta',
      text: 'Give a saddlebag',
      fontFamily: 'Kalam',
      fontSize: 40,
      fontWeight: 700,
      align: 'center',
      lineHeight: 1.2,
      x: 760,
      y: 703,
      width: 480,
      height: 44,
      color: '#7A3B26',
    })
    // presentation-afterpanel-fan-clubs-g34047, page 2: a quote in its speech bubble
    const bubble = createShape({
      id: 'spoiler-bubble',
      shapeId: 'speech-bubble',
      x: 120,
      y: 399,
      width: 580,
      height: 188,
      fill: '#7FC8F8',
    })
    const quote = text({
      id: 'spoiler-quote',
      text: '“Wait… I’m only\non episode 12.”',
      fontFamily: 'Patrick Hand',
      fontSize: 44,
      lineHeight: 1.2,
      x: 159,
      y: 425,
      width: 502,
      height: 113,
      color: '#2B2D42',
    })
    // a card whose text the estimate wraps a little past its edge
    const card = createShape({
      id: 'card',
      shapeId: 'rounded-rect',
      x: 1300,
      y: 100,
      width: 420,
      height: 120,
      fill: '#e8e0d0',
    })
    const inCard = text({
      id: 'inCard',
      text: 'Walks every flat twice and knows',
      fontSize: 30,
      x: 1320,
      y: 120,
      width: 380,
      height: 40,
    })
    // mobile-app-onboarding-screen, page 5: a radial glow fading out behind a line
    const glow = createShape({
      id: 'glow',
      shapeId: 'circle',
      x: 1500,
      y: 300,
      width: 340,
      height: 340,
      fill: {
        type: 'radial',
        angle: 0,
        stops: [
          { color: 'rgba(255,214,170,0.5)', offset: 0 },
          { color: 'rgba(247,200,170,0)', offset: 1 },
        ],
      },
    })
    const calm = text({
      id: 'calm',
      text: 'October is your calmest month so far.',
      fontSize: 30,
      x: 1300,
      y: 450,
      width: 600,
    })
    // a stamp drawn over a word, a dot under the start of a label
    const word = text({ id: 'word', text: 'APPROVED', fontSize: 60, x: 100, y: 800, width: 500 })
    const stamp = createShape({
      id: 'stamp',
      x: 200,
      y: 810,
      width: 120,
      height: 60,
      fill: 'rgba(200, 30, 30, 0.5)',
    })
    const label = text({ id: 'label', text: 'Beta opens', x: 900, y: 900, width: 500 })
    const dot = createShape({
      id: 'dot',
      shapeId: 'ellipse',
      x: 888,
      y: 912,
      width: 24,
      height: 24,
      fill: '#e8501a',
    })
    const issues = only(
      critique(
        doc('deck', [pill, cta, bubble, quote, card, inCard, glow, calm, dot, word, stamp, label]),
        { estimate: true },
      ),
      'crossing',
    )
    expect(issues.map((i) => i.ids).sort()).toEqual([
      ['label', 'dot'],
      ['word', 'stamp'],
    ])
  })

  it('crossing passes a line hidden under the opaque card that holds the text', () => {
    const rail = createLine({ id: 'rail', x: 0, y: 540, width: 1920, height: 8, strokeWidth: 4 })
    const card = createShape({
      id: 'card',
      x: 700,
      y: 440,
      width: 520,
      height: 200,
      fill: '#ffffff',
      stroke: '#111111',
      strokeWidth: 0,
    })
    const step = text({ id: 'step', text: 'Step two', x: 740, y: 515, width: 440 })
    const bare = text({ id: 'bare', text: 'Step three', x: 1400, y: 515, width: 400 })
    expect(
      only(
        critique(doc('deck', [rail, card, step, bare], [1920, 1080], '#f0f0f0')),
        'crossing',
      ).map((i) => i.ids),
    ).toEqual([['bare', 'rail']])
  })

  // 2026-11-10: a divider beside the one-word last line of a two-line label
  // (presentation-kapadokya-garden-evenings-g10095) crossed only the lines' box
  it("crossing measures each line's own glyphs and passes a rule beside a short last line", () => {
    // 24 px a character with the estimate: "Garden table " (312 px) over "together" (192 px)
    const label = text({ id: 'label', text: 'Garden table together', x: 100, y: 400, width: 480 })
    const beside = createShape({
      id: 'beside',
      x: 320,
      y: 470,
      width: 140,
      height: 4,
      fill: '#62382c',
    })
    const through = createLine({
      id: 'through',
      x: 200,
      y: 416,
      width: 300,
      height: 8,
      strokeWidth: 3,
    })
    // centred: the short last line sits in the middle, the dot right of it
    const mid = text({
      id: 'mid',
      text: 'Garden table together',
      x: 1000,
      y: 400,
      width: 480,
      align: 'center',
    })
    const dot = createShape({
      id: 'dot',
      shapeId: 'ellipse',
      x: 1350,
      y: 465,
      width: 16,
      height: 16,
      fill: '#62382c',
    })
    // the rule behind the text, as in the template; the line and the dot drawn over it
    const issues = only(critique(doc('deck', [beside, label, mid, through, dot])), 'crossing')
    expect(issues.map((i) => i.ids)).toEqual([['label', 'through']])
  })

  // template scan 2026-11-09: 65 % of hollow boxes were rows, fields, marks, nodes and slots
  it("hollow-box passes form fields, a checklist, a chart's bars, a diagram's nodes, numbered slots and a full-width band", () => {
    // mobile-app-petersburg-walk-notes-g10238, page 4: three fields stacked in a form
    const form = [0, 1, 2].flatMap((i) => [
      text({
        id: `field-label-${i}`,
        text: ['Название', 'Дата', 'Наблюдение'][i],
        fontSize: 15,
        x: 25,
        y: 303 + i * 113,
        width: 340,
      }),
      createShape({
        id: `field-${i}`,
        x: 22,
        y: 338 + i * 113,
        width: 346,
        height: 62,
        fill: '#edf4f7',
      }),
      text({
        id: `field-value-${i}`,
        text: ['После парка', '25 октября 2026', 'Что привлекло внимание'][i],
        fontSize: 16,
        color: '#233e57',
        x: 37,
        y: 351 + i * 113,
        width: 316,
      }),
    ])
    // mobile-app-ngay-nha-minh-g10075, page 4: a checklist, a box and a name per row
    const checklist = [0, 1].flatMap((i) => [
      createShape({
        id: `task-${i}`,
        x: 24,
        y: 400 + i * 140,
        width: 342,
        height: 117,
        fill: '#F3AD92',
      }),
      createShape({
        id: `task-box-${i}`,
        x: 40,
        y: 440 + i * 140,
        width: 22,
        height: 22,
        fill: 'transparent',
        stroke: '#333333',
        strokeWidth: 2,
      }),
      text({
        id: `task-name-${i}`,
        text: ['Lan · Chuẩn bị bánh', 'Minh · Trang trí bàn'][i],
        fontSize: 24,
        x: 76,
        y: 434 + i * 140,
        width: 260,
      }),
    ])
    expect(only(critique(doc('app', [...form, ...checklist], [390, 844])), 'hollow-box')).toEqual(
      [],
    )
    // a chart's bars, numbered slots in a grid, nodes joined by arrows, a full-width band
    const bars: GroupElement = {
      id: 'chart',
      type: 'group',
      role: 'chart',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      rotation: 0,
      opacity: 1,
      children: [
        createShape({ id: 'bar-a', x: 180, y: 475, width: 420, height: 390, fill: '#204a3f' }),
        createShape({ id: 'bar-b', x: 750, y: 670, width: 420, height: 195, fill: '#a14b3c' }),
        createShape({ id: 'bar-c', x: 1320, y: 670, width: 420, height: 195, fill: '#204a3f' }),
        text({ id: 'bar-b-n', text: 'Three cards', x: 785, y: 690, width: 350 }),
        text({
          id: 'bar-c-n',
          text: 'Twelve cards in all, kept for review',
          x: 1355,
          y: 690,
          width: 350,
        }),
      ],
    }
    const slots = [0, 1, 2, 3, 4, 5].flatMap((i) => [
      createShape({
        id: `slot-${i}`,
        x: 150 + (i % 3) * 580,
        y: 350 + Math.floor(i / 3) * 300,
        width: 440,
        height: 205,
        fill: 'transparent',
        stroke: '#1C222A',
        strokeWidth: 3,
      }),
      text({
        id: `slot-n-${i}`,
        text: String(i + 1),
        x: 170 + (i % 3) * 580,
        y: 370 + Math.floor(i / 3) * 300,
        width: 80,
      }),
    ])
    const nodes = [0, 1, 2].flatMap((i) => [
      createShape({
        id: `node-${i}`,
        x: 230 + i * 560,
        y: 560,
        width: 320,
        height: 180,
        fill: '#344F87',
      }),
      text({
        id: `node-n-${i}`,
        text: String(i + 1),
        color: '#ffffff',
        x: 250 + i * 560,
        y: 580,
        width: 280,
      }),
      ...(i < 2
        ? [
            createLine({
              id: `arrow-${i}`,
              x: 555 + i * 560,
              y: 646,
              width: 225,
              height: 8,
              strokeWidth: 6,
              endCap: 'arrow' as const,
            }),
          ]
        : []),
    ])
    const band = [
      createShape({ id: 'band', x: 0, y: 260, width: 1440, height: 324, fill: '#2E4D5C' }),
      text({
        id: 'band-text',
        text: 'Workshops every Saturday',
        color: '#ffffff',
        x: 86,
        y: 300,
        width: 1268,
      }),
      createShape({ id: 'band-2', x: 0, y: 700, width: 1440, height: 324, fill: '#2E4D5C' }),
    ]
    expect(only(critique(doc('deck', [bars])), 'hollow-box')).toEqual([])
    expect(only(critique(doc('deck', slots)), 'hollow-box')).toEqual([])
    expect(only(critique(doc('deck', nodes)), 'hollow-box')).toEqual([])
    expect(only(critique(doc('site', band, [1440, 1200])), 'hollow-box')).toEqual([])
  })

  it('leftover passes Spanish and Portuguese "todo" and flags TODO in capitals', () => {
    const els = [
      // mobile-app-buenos-aires-print-tickets-g4097, presentation-patio-pollinator-census-g30277
      text({ id: 'es', text: '¿Todo listo para empezar a crear?', x: 100, y: 100, width: 1200 }),
      text({ id: 'metodo', text: 'Prueba del método', x: 100, y: 250, width: 1200 }),
      text({
        id: 'pt',
        text: 'Um passeio para olhar tudo, todo o dia.',
        x: 100,
        y: 400,
        width: 1200,
      }),
      // flyer-buenos-aires-independent-comics-fair-g2165: an eyebrow set in capitals
      text({
        id: 'caps',
        text: 'TODO EL DÍA\nDibujo en vivo, firmas y mesas',
        x: 100,
        y: 550,
        width: 1200,
      }),
      text({ id: 'note', text: 'TODO: confirm the venue', x: 100, y: 800, width: 1200 }),
    ]
    expect(only(critique(doc('deck', els)), 'leftover').map((i) => i.ids)).toEqual([['note']])
  })

  // template scan 2026-11-10: copy that names a picture frame or a placeholder
  it('leftover passes label words in a sentence and flags them as a label', () => {
    const els = [
      // website-small-fix-club-g32745, website-papan-sign-reader-g31620, mobile-app-singapore-draft-margin-g6633
      text({
        id: 'frame',
        text: 'A picture frame, a drawer handle or a small shelf that wobbles.',
        x: 100,
        y: 100,
        width: 1700,
      }),
      text({
        id: 'here',
        text: '© 2026 Papan Studio · Every picture here was taken on the street.',
        x: 100,
        y: 250,
        width: 1700,
      }),
      text({
        id: 'cite',
        text: 'Separate a citation placeholder from a source you have checked.',
        x: 100,
        y: 400,
        width: 1700,
      }),
      text({ id: 'label', text: 'Image placeholder', x: 100, y: 550, width: 1700 }),
      text({
        id: 'lead',
        text: 'Photo here: the team on the first morning of the build',
        x: 100,
        y: 700,
        width: 1700,
      }),
      text({
        id: 'note',
        text: 'Please insert team photos before the event opens on Friday',
        x: 100,
        y: 850,
        width: 1700,
      }),
    ]
    expect(only(critique(doc('deck', els)), 'leftover').map((i) => i.ids[0])).toEqual([
      'label',
      'lead',
      'note',
    ])
  })

  // template scan 2026-11-10: estimates wrapping below a footer box, a swipe row's later cards
  it("off-page keeps estimated text to its box and passes a swipe row's later cards", () => {
    const footer = text({
      id: 'footer',
      text: 'A footer line the estimate wraps over far more lines than the renderer',
      fontSize: 24,
      x: 100,
      y: 1030,
      width: 300,
      height: 30,
    })
    const out = text({ id: 'out', text: 'Quarterly results', x: 1750, y: 100, width: 400 })
    expect(
      only(critique(doc('deck', [footer, out]), { estimate: true }), 'off-page').map((i) => i.ids),
    ).toEqual([['out']])
    // the in-app layouter is trusted: the same text there runs past the page
    expect(only(critique(doc('deck', [footer])), 'off-page').map((i) => i.ids)).toEqual([
      ['footer'],
    ])
    const card = (i: number) =>
      text({ id: `card-${i}`, text: `Card ${i}`, fontSize: 28, x: i * 400, y: 0, width: 360 })
    const row = {
      id: 'row',
      type: 'group',
      x: 0,
      y: 200,
      width: 1440,
      height: 100,
      rotation: 0,
      opacity: 1,
      autoLayout: { direction: 'row', gap: 40, swipe: true },
      children: [0, 1, 2, 3, 4].map(card),
    } as unknown as GroupElement
    const inner = {
      id: 'track',
      type: 'group',
      x: 0,
      y: 0,
      width: 2400,
      height: 100,
      rotation: 0,
      opacity: 1,
      animations: [{ effect: 'h-scroll', duration: 1000, delay: 0, trigger: 'scroll', order: 0 }],
      children: [5, 6].map(card),
    } as unknown as GroupElement
    const track = {
      id: 'shelf',
      type: 'group',
      x: 0,
      y: 500,
      width: 1440,
      height: 100,
      rotation: 0,
      opacity: 1,
      children: [inner],
    } as unknown as GroupElement
    const wide = text({ id: 'wide', text: 'Past the edge', x: 1300, y: 900, width: 400 })
    expect(
      only(critique(doc('site', [row, track, wide], [1440, 1200])), 'off-page').map((i) => i.ids),
    ).toEqual([['wide']])
  })

  // template scan 2026-11-10: a leaning band beside a text, flagged by its upright box
  it('crossing and overlap measure a turned shape by its turned outline', () => {
    // centre (500, 500), drawn from (217, 217) to (783, 783)
    const behind = createShape({
      id: 'behind',
      x: 100,
      y: 480,
      width: 800,
      height: 40,
      rotation: 45,
      fill: '#2fa24a',
    })
    const beside = text({
      id: 'beside',
      text: 'Beside the band',
      fontSize: 30,
      x: 620,
      y: 470,
      width: 280,
    })
    const onIt = text({ id: 'onIt', text: 'Across it', fontSize: 30, x: 380, y: 360, width: 240 })
    // the same band drawn above a text beside it, and above a text it runs through
    const above = createShape({
      id: 'above',
      x: 1000,
      y: 480,
      width: 800,
      height: 40,
      rotation: 45,
      fill: '#1e1b3a',
    })
    const under = text({
      id: 'under',
      text: 'Beside the bar',
      fontSize: 30,
      x: 1520,
      y: 470,
      width: 280,
    })
    // a long level text on a card tilted 2°: its ends poke out of the card by a few px
    const card = createShape({
      id: 'card',
      x: 100,
      y: 900,
      width: 1400,
      height: 48,
      rotation: 2,
      fill: '#f4e9d0',
    })
    const onCard = text({
      id: 'onCard',
      text: 'A note pinned for the whole crew',
      fontSize: 30,
      x: 130,
      y: 903,
      width: 840,
    })
    const issues = critique(doc('deck', [behind, beside, onIt, under, above, card, onCard]))
    expect(only(issues, 'overlap')).toEqual([])
    expect(only(issues, 'crossing').map((i) => i.ids)).toEqual([['onIt', 'behind']])
  })

  // the rainbow rebuild (video-gaps item 16): rings larger than the page, cut to a bow by a group's clip
  const ringGroup = (over: Partial<GroupElement> = {}): GroupElement => ({
    id: 'bow',
    type: 'group',
    x: -400,
    y: 200,
    width: 1800,
    height: 1800,
    rotation: 0,
    opacity: 1,
    children: [
      createShape({
        id: 'ring',
        shapeId: 'circle',
        x: 0,
        y: 0,
        width: 1800,
        height: 1800,
        fill: 'transparent',
        stroke: '#ff3b3b',
        strokeWidth: 24,
      }),
    ],
    ...over,
  })
  // a label on the ring's right side, where the clip has cut it away
  const label = () =>
    text({ id: 'lab', text: 'Refraction', x: 1280, y: 1000, width: 260, height: 60 })

  it("off-page, overlap and crossing count only what a group's clip leaves visible", () => {
    const crossing = (g: GroupElement) =>
      only(critique(doc('video', [g, label()])), 'crossing').map((i) => i.ids)
    expect(crossing(ringGroup())).toEqual([['lab', 'ring']])
    // inset [top, right, bottom, left] %: the right 30 % of the group is cut away
    expect(crossing(ringGroup({ clipShape: { inset: [0, 30, 0, 0] } }))).toEqual([])
    // a clip that keeps the label's side still crosses
    expect(crossing(ringGroup({ clipShape: { inset: [0, 0, 0, 30] } }))).toEqual([['lab', 'ring']])
    // a text past the page edge, clipped by its group to inside the page
    const strip = (clip?: GroupElement['clipShape']): GroupElement => ({
      id: 'strip',
      type: 'group',
      x: 1700,
      y: 100,
      width: 600,
      height: 100,
      rotation: 0,
      opacity: 1,
      children: [
        text({
          id: 'long',
          text: 'Quarterly results run long',
          x: 0,
          y: 0,
          width: 600,
          height: 60,
        }),
      ],
      ...(clip ? { clipShape: clip } : {}),
    })
    expect(only(critique(doc('deck', [strip()])), 'off-page').map((i) => i.ids)).toEqual([['long']])
    expect(only(critique(doc('deck', [strip({ inset: [0, 70, 0, 0] })])), 'off-page')).toEqual([])
    // two texts overlapping where one of them is clipped away
    const over = (clip?: GroupElement['clipShape']): GroupElement => ({
      id: 'over',
      type: 'group',
      x: 100,
      y: 100,
      width: 1200,
      height: 200,
      rotation: 0,
      opacity: 1,
      children: [text({ id: 'b', text: 'Second line', x: 20, y: 10, width: 600 })],
      ...(clip ? { clipShape: clip } : {}),
    })
    const a = text({ id: 'a', text: 'First heading', x: 100, y: 100, width: 600 })
    expect(only(critique(doc('deck', [a, over()])), 'overlap')).toHaveLength(1)
    expect(only(critique(doc('deck', [a, over({ inset: [0, 0, 0, 80] })])), 'overlap')).toEqual([])
  })

  it("crossing passes a ring cut away by its group's resting keyframes clip", () => {
    const wipe = (inset: number[]) => ({
      effect: 'keyframes' as const,
      duration: 950,
      delay: 0,
      trigger: 'auto' as const,
      order: 0,
      at: 4000,
      params: {
        kf: JSON.stringify([
          { offset: 0, inset: [0, 100, 0, 0] },
          { offset: 1, inset },
        ]),
      },
    })
    const crossing = (g: GroupElement) => only(critique(doc('video', [g, label()])), 'crossing')
    // the wipe ends with the right 30 % still cut away: the ring never reaches the label
    expect(crossing(ringGroup({ animations: [wipe([0, 30, 0, 0])] }))).toEqual([])
    // a wipe that ends open shows the whole ring
    expect(crossing(ringGroup({ animations: [wipe([0, 0, 0, 0])] }))).toHaveLength(1)
    // the ring's own resting clip counts too
    const own = ringGroup()
    own.children[0]!.clipShape = { inset: [0, 30, 0, 0] }
    expect(crossing(own)).toEqual([])
  })

  it('stretched and upscaled read the picture header', () => {
    expect(pictureHeaderSize(png(640, 480))).toEqual({ width: 640, height: 480 })
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x01, 0xe0, 0x02, 0x80, 3, 0, 0, 0, 0,
    ])
    expect(headerSize(jpeg)).toEqual({ width: 640, height: 480 })
    const stretched = createImage({
      id: 'st',
      src: png(1000, 1000),
      width: 800,
      height: 400,
      stretch: { l: 0, t: 0, r: 0, b: 0 },
    })
    const small = createImage({ id: 'up', src: png(100, 100), x: 1000, width: 400, height: 400 })
    const fine = createImage({ id: 'ok', src: png(2000, 2000), y: 600, width: 400, height: 400 })
    const issues = critique(doc('deck', [stretched, small, fine]))
    expect(only(issues, 'stretched').map((i) => [i.ids[0], i.severity])).toEqual([['st', 'error']])
    expect(only(issues, 'upscaled').map((i) => [i.ids[0], i.severity])).toEqual([['up', 'error']])
  })

  it('findings are numbered by severity with page boxes and fixes', () => {
    const issues = critique(
      doc('deck', [
        text({ id: 'tiny', text: 'Fine print', fontSize: 21 }),
        text({ id: 'out', text: 'Quarterly results', x: 1750, y: 600, width: 400 }),
      ]),
    )
    expect(issues.map((i) => i.n)).toEqual(issues.map((_, i) => i + 1))
    expect(issues[0]!.severity).toBe('error')
    const rank = { error: 0, warn: 1, info: 2 }
    for (let i = 1; i < issues.length; i++)
      expect(rank[issues[i]!.severity]).toBeGreaterThanOrEqual(rank[issues[i - 1]!.severity])
    for (const i of issues) {
      expect(i.box).toHaveLength(4)
      expect(i.fix.length).toBeGreaterThan(5)
      expect(i.page).toBe(0)
    }
  })
})
