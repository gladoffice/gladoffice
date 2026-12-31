// SPDX-License-Identifier: Apache-2.0
// design_check's `style` check (docs/spec/agent-editors.md, Design critic; stylepick.md 4.5).
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '../types'
import {
  createDocument,
  createGroup,
  createImage,
  createLine,
  createShape,
  createText,
} from '../utils/factory'
import { applyTableStyle, createTable } from '../utils/table'
import { critiqueDesign, estimateLayouter } from './critic'
import { documentStyle, hueFamily, type StyleRules } from './style-never'

const RULES: StyleRules = {
  style: 'bauhaus',
  never: {
    shapes: ['card-shadow'],
    lines: ['sketchy'],
    hues: ['green'],
    flags: ['gradient', 'shadow'],
    maxRadius: 0.02,
  },
  own: { shapes: 'square', lines: 'heavy', colour: 'from-style:bauhaus' },
}

function doc(elements: CanvasElement[], items: Record<string, string> = {}) {
  const d = createDocument({ width: 1920, height: 1080 })
  d.kind = 'deck'
  d.pages[0]!.background = '#F1ECE0'
  d.pages[0]!.elements = elements
  d.design = { items: { colour: 'from-style:bauhaus', ...items }, version: 1 }
  return d
}

const styleIssues = (d: ReturnType<typeof doc>, style: StyleRules | null = RULES) =>
  critiqueDesign(d, { layouter: estimateLayouter, ...(style ? { style } : {}) }).filter(
    (i) => i.check === 'style',
  )

describe('design critic: a page’s fonts and colors', () => {
  const found = (d: ReturnType<typeof doc>, check: 'fonts' | 'colors') =>
    critiqueDesign(d, { layouter: estimateLayouter }).filter((i) => i.check === check)

  it('fonts and colors flag a page with too many of each', () => {
    const fonts = ['Inter', 'Lora', 'Oswald', 'Roboto'].map((f, i) =>
      createText({ fontSize: 40, id: `f${i}`, text: f, fontFamily: f, y: 100 + i * 120 }),
    )
    expect(found(doc(fonts), 'fonts')).toHaveLength(1)
    expect(found(doc(fonts.slice(0, 2)), 'fonts')).toEqual([])
    const hues = [
      '#e11d48',
      '#f97316',
      '#eab308',
      '#22c55e',
      '#06b6d4',
      '#3b82f6',
      '#8b5cf6',
      '#d946ef',
      '#78350f',
    ]
    const shapes = hues.map((fill, i) =>
      createShape({ id: `h${i}`, fill, x: 40 + i * 200, y: 700, width: 150, height: 150 }),
    )
    expect(found(doc(shapes), 'colors')[0]!.severity).toBe('warn')
    // three hues and the white page are four families
    expect(found(doc(shapes.slice(0, 3)), 'colors')).toEqual([])
  })

  it('colors passes a page whose notes declare a spectrum or data palette', () => {
    const hues = [
      '#e11d48',
      '#f97316',
      '#eab308',
      '#22c55e',
      '#06b6d4',
      '#3b82f6',
      '#8b5cf6',
      '#d946ef',
    ]
    const bands = hues.map((fill, i) =>
      createShape({ id: `b${i}`, fill, x: 40 + i * 200, y: 700, width: 150, height: 150 }),
    )
    const film = () => ({ ...doc(bands), kind: 'video' as const })
    const flagged = found(film(), 'colors')
    expect(flagged).toHaveLength(1)
    expect(flagged[0]!.fix).toContain('palette spectrum')
    for (const notes of ['palette spectrum', 'key 1200\npalette: data']) {
      const d = film()
      d.pages[0]!.notes = notes
      expect(found(d, 'colors')).toEqual([])
    }
  })
})

describe('design critic: style', () => {
  it("style flags a never item, a gradient, a shadow, a round corner and a never hue, with the style's alternative", () => {
    const card = createShape({
      id: 'card',
      x: 100,
      y: 100,
      width: 400,
      height: 300,
      fill: '#E2DED3',
    })
    card.deco = 'card'
    card.shadow = { x: 0, y: 6, blur: 20, color: '#00000030' }
    const round = createShape({
      id: 'round',
      shapeId: 'rounded-rect',
      x: 600,
      y: 100,
      width: 300,
      height: 300,
      fill: '#D2342A',
      adjust: { adj: 20000 },
    })
    const fade = createShape({
      id: 'fade',
      x: 1000,
      y: 100,
      width: 300,
      height: 300,
      fill: {
        type: 'linear',
        angle: 90,
        stops: [
          { color: '#D2342A', offset: 0 },
          { color: '#1F4E9C', offset: 1 },
        ],
      },
    })
    const green = createText({
      id: 'green',
      text: 'Green words',
      x: 100,
      y: 600,
      width: 600,
      fontSize: 40,
      color: '#1F8A3B',
    })
    const rule = createLine({ id: 'rule', x: 100, y: 800, width: 600, height: 0 })
    rule.deco = 'divider'
    const issues = styleIssues(
      doc([card, round, fade, green, rule], { shapes: 'card-shadow', lines: 'sketchy' }),
    )
    const byMessage = (re: RegExp) => issues.find((i) => re.test(i.message))
    expect(issues.every((i) => i.severity === 'warn')).toBe(true)
    expect(byMessage(/shapes option card-shadow/)?.ids).toEqual(['card'])
    expect(byMessage(/shapes option card-shadow/)?.fix).toBe(
      'restyle_design {"items":{"shapes":"square"}}',
    )
    expect(byMessage(/lines option sketchy/)?.ids).toEqual(['rule'])
    expect(byMessage(/lines option sketchy/)?.fix).toContain('"lines":"heavy"')
    expect(byMessage(/^a shadow/)?.ids).toEqual(['card'])
    expect(byMessage(/^corners rounder/)?.ids).toEqual(['round'])
    expect(byMessage(/^a gradient fill/)?.ids).toEqual(['fade'])
    expect(byMessage(/^green colour/)?.ids).toEqual(['green'])
    expect(byMessage(/^green colour/)?.fix).toContain('from-style:bauhaus')
  })

  it('style passes a document without a style or without a never list', () => {
    const card = createShape({
      id: 'card',
      x: 100,
      y: 100,
      width: 400,
      height: 300,
      fill: '#1F8A3B',
    })
    card.shadow = { x: 0, y: 6, blur: 20, color: '#00000030' }
    // no rules from the host
    expect(styleIssues(doc([card]), null)).toEqual([])
    // an empty list
    expect(styleIssues(doc([card]), { ...RULES, never: {} })).toEqual([])
    // a document with no style: no rules are asked for
    const plain = doc([card])
    plain.design = { items: { colour: 'spring-blossom' }, version: 1 }
    expect(documentStyle(plain)).toBeUndefined()
    expect(documentStyle(doc([]))).toBe('bauhaus')
    // a hard offset shadow is not soft, square corners and a circle crop are no rounded corner
    const hard = createShape({
      id: 'hard',
      x: 100,
      y: 500,
      width: 300,
      height: 200,
      fill: '#D2342A',
    })
    hard.shadow = { x: 8, y: 8, blur: 0, color: '#000000' }
    const disc = createImage({
      id: 'disc',
      src: '',
      x: 600,
      y: 500,
      width: 300,
      height: 300,
      radius: 'circle',
    })
    const soft: StyleRules = { ...RULES, never: { flags: ['soft-shadow'], maxRadius: 0 } }
    expect(styleIssues(doc([hard, disc]), soft)).toEqual([])
  })

  it('style flags a recorded texture, ornament set or layout the style never uses, and masked corners', () => {
    const grain = createShape({
      id: 'grain',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      fill: 'transparent',
    })
    grain.deco = 'texture'
    const corner = createShape({
      id: 'corner',
      x: 40,
      y: 40,
      width: 160,
      height: 160,
      fill: '#D2342A',
    })
    corner.deco = 'ornament'
    corner.ornamentKind = 'corner'
    const photo = createImage({
      id: 'photo',
      src: '',
      x: 600,
      y: 300,
      width: 400,
      height: 300,
      mask: 'rounded-rect',
    })
    photo.role = 'picture'
    const d = doc([grain, corner, photo])
    // the page's record: texture grain-fine and ornaments flourish kept from an earlier style
    // after the design items moved to Bauhaus (page.decor)
    d.pages[0]!.decor = { texture: 'grain-fine', ornaments: 'flourish' }
    Object.assign(d.design!.items, { layout: 'masonry' })
    const rules: StyleRules = {
      style: 'bauhaus',
      never: {
        texture: ['grain-fine'],
        ornaments: ['flourish'],
        layout: ['masonry'],
        maxRadius: 0.02,
      },
      own: { texture: 'none', ornaments: 'bracket', layout: 'asymmetric' },
    }
    const issues = styleIssues(d, rules)
    const byMessage = (re: RegExp) => issues.find((i) => re.test(i.message))
    expect(byMessage(/texture option grain-fine/)?.ids).toEqual(['grain'])
    expect(byMessage(/texture option grain-fine/)?.fix).toContain("style's own texture is none")
    expect(byMessage(/ornaments option flourish/)?.ids).toEqual(['corner'])
    expect(byMessage(/layout option masonry/)?.fix).toContain('asymmetric')
    expect(byMessage(/^corners rounder/)?.ids).toEqual(['photo'])
  })

  it("style reads each page's recorded texture: a page the last style left keeps its own", () => {
    const texture = (id: string) => {
      const el = createShape({ id, x: 0, y: 0, width: 1920, height: 1080 })
      el.deco = 'texture'
      return el
    }
    const rules: StyleRules = {
      style: 'korean-minimal',
      never: { texture: ['grain-fine'] },
      own: { texture: 'paper' },
    }
    // page 1 restyled in the current style; page 2 left with an earlier style's texture
    const d = doc([texture('restyled')])
    d.pages[0]!.decor = { texture: 'paper' }
    d.pages.push({ id: 'p2', background: '#F1ECE0', elements: [texture('kept')] })
    d.pages[1]!.decor = { texture: 'grain-fine' }
    const issues = styleIssues(d, rules)
    expect(issues).toHaveLength(1)
    expect(issues[0]!.message).toMatch(/texture option grain-fine/)
    expect(issues[0]!.ids).toEqual(['kept'])
    expect(issues[0]!.fix).toContain("style's own texture is paper")
  })

  it('style flags a pill shape and a table cell, and leaves control plates and logos alone', () => {
    const pill = createShape({
      id: 'pill',
      shapeId: 'pill',
      x: 100,
      y: 100,
      width: 200,
      height: 40,
      fill: '#D2342A',
    })
    // a button: a pill plate under a cta label keeps the shapes option's control corners
    const plate = createShape({
      id: 'plate',
      shapeId: 'pill',
      x: 0,
      y: 0,
      width: 200,
      height: 48,
      fill: '#D2342A',
    })
    plate.deco = 'accent'
    const label = createText({ id: 'label', text: 'Buy', x: 20, y: 12, width: 160, fontSize: 20 })
    label.role = 'cta'
    // a small accent dot inside the button covers far less than 80 % of it: no plate, counted
    const dot = createShape({
      id: 'dot',
      shapeId: 'pill',
      x: 170,
      y: 14,
      width: 20,
      height: 20,
      fill: '#D2342A',
    })
    dot.deco = 'accent'
    const button = createGroup({
      id: 'button',
      x: 100,
      y: 300,
      width: 200,
      height: 48,
      children: [plate, label, dot],
    })
    const table = createTable({ rows: 1, cols: 2 })
    table.id = 'table'
    table.x = 600
    table.y = 100
    table.rows[0]!.cells[0]!.fill = {
      type: 'linear',
      angle: 90,
      stops: [
        { color: '#1F8A3B', offset: 0 },
        { color: '#FFFFFF', offset: 1 },
      ],
    }
    const logo = createImage({ id: 'logo', src: '', x: 1200, y: 100, width: 200, height: 100 })
    logo.role = 'logo'
    const d = doc([pill, button, table, logo], { shapes: 'card-shadow', photos: 'card-shadow' })
    const issues = styleIssues(d, {
      ...RULES,
      never: { ...RULES.never, photos: ['card-shadow'], maxRadius: 0 },
    })
    const byMessage = (re: RegExp) => issues.find((i) => re.test(i.message))
    expect(byMessage(/^corners rounder/)?.ids).toEqual(['pill', 'dot'])
    expect(byMessage(/^a gradient fill/)?.ids).toEqual(['table'])
    expect(byMessage(/^green colour/)?.ids).toEqual(['table'])
    expect(issues.flatMap((i) => i.ids)).not.toContain('logo')
  })

  it('style counts a card holding a cta, table look colours and every never hue', () => {
    // a card (a rounded ground, a title and a cta, 300 px tall) is no control
    const ground = createShape({
      id: 'ground',
      shapeId: 'rounded-rect',
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      fill: '#E2DED3',
      adjust: { adj: 10000 },
    })
    ground.deco = 'card'
    const title = createText({ id: 'title', text: 'Plans', x: 20, y: 20, width: 300, fontSize: 32 })
    title.role = 'heading'
    const cta = createText({ id: 'cta', text: 'Buy', x: 20, y: 240, width: 120, fontSize: 18 })
    cta.role = 'cta'
    const card = createGroup({
      id: 'card',
      x: 100,
      y: 100,
      width: 400,
      height: 300,
      children: [ground, title, cta],
    })
    // the orange header comes from the table look, not from a cell fill
    const table = createTable({ rows: 2, cols: 2 })
    table.id = 'table'
    table.x = 600
    table.y = 100
    applyTableStyle(table, 'orange-header')
    table.borderWidth = 0
    // a table with green and pink cells: two hues, two findings
    const two = createTable({ rows: 1, cols: 2 })
    two.id = 'two'
    two.x = 600
    two.y = 600
    two.rows[0]!.cells[0]!.fill = '#1F8A3B'
    two.rows[0]!.cells[1]!.fill = '#FF3EA5'
    const issues = styleIssues(doc([card, table, two]), {
      ...RULES,
      never: { hues: ['orange', 'green', 'pink'], maxRadius: 0.02 },
    })
    const byMessage = (re: RegExp) => issues.find((i) => re.test(i.message))
    expect(byMessage(/^corners rounder/)?.ids).toEqual(['ground'])
    expect(byMessage(/^orange colour/)?.ids).toEqual(['table'])
    expect(byMessage(/^green colour/)?.ids).toEqual(['two'])
    expect(byMessage(/^pink colour/)?.ids).toEqual(['two'])
  })

  it('style leaves out table defaults every cell overrides, and counts those it draws', () => {
    // green default text and borders, but the one run is black and all four borders black
    const covered = createTable({ rows: 1, cols: 1 })
    covered.id = 'covered'
    covered.x = 100
    covered.y = 100
    covered.color = '#1F8A3B'
    covered.borderColor = '#1F8A3B'
    covered.borderWidth = 1
    const black = { color: '#111111', width: 1 }
    covered.rows[0]!.cells[0] = {
      text: 'Total',
      paragraphs: [{ runs: [{ text: 'Total', color: '#111111' }] }],
      borders: { top: black, right: black, bottom: black, left: black },
    }
    // the same defaults drawn: a run without its own colour, the table's border on its edges
    const drawn = createTable({ rows: 1, cols: 1 })
    drawn.id = 'drawn'
    drawn.x = 100
    drawn.y = 400
    drawn.color = '#1F8A3B'
    drawn.borderColor = '#FF3EA5'
    drawn.borderWidth = 1
    drawn.rows[0]!.cells[0] = { text: 'Total' }
    // black runs, but the list marker inherits the green default
    const bullet = createTable({ rows: 1, cols: 1 })
    bullet.id = 'bullet'
    bullet.x = 100
    bullet.y = 700
    bullet.color = '#1F8A3B'
    bullet.borderWidth = 0
    bullet.rows[0]!.cells[0] = {
      text: 'Item',
      paragraphs: [
        {
          marker: { text: '•', x: 0, indent: 20, width: 10, height: 10 },
          runs: [{ text: 'Item', color: '#111111' }],
        },
      ],
    }
    // a green underlined space between two black words: its underline is drawn
    const space = createTable({ rows: 1, cols: 1 })
    space.id = 'space'
    space.x = 600
    space.y = 700
    space.color = '#111111'
    space.borderWidth = 0
    space.rows[0]!.cells[0] = {
      text: 'a b',
      paragraphs: [
        {
          runs: [{ text: 'a' }, { text: ' ', color: '#1F8A3B', underline: true }, { text: 'b' }],
        },
      ],
    }
    const issues = styleIssues(doc([covered, drawn, bullet, space]), {
      ...RULES,
      never: { hues: ['green', 'pink'] },
    })
    const byMessage = (re: RegExp) => issues.find((i) => re.test(i.message))
    expect(byMessage(/^green colour/)?.ids).toEqual(['drawn', 'bullet', 'space'])
    expect(byMessage(/^pink colour/)?.ids).toEqual(['drawn'])
  })

  it("style says on every finding when the style's own options could not be loaded", () => {
    const card = createShape({ id: 'card', x: 100, y: 100, width: 400, height: 300 })
    card.deco = 'card'
    const issues = styleIssues(doc([card], { shapes: 'card-shadow' }), {
      ...RULES,
      own: {},
      ownUnread: true,
    })
    expect(issues.find((i) => /shapes option/.test(i.message))?.fix).toMatch(
      /choose another shapes option \(the bauhaus style's own options could not be loaded/,
    )
    // only a shadow breaks a rule: its fix carries the note too
    const shadowed = createShape({ id: 'shadowed', x: 100, y: 100, width: 400, height: 300 })
    shadowed.shadow = { x: 0, y: 6, blur: 20, color: '#00000030' }
    const shadow = styleIssues(doc([shadowed]), { ...RULES, own: {}, ownUnread: true })
    expect(shadow.find((i) => /^a shadow/.test(i.message))?.fix).toMatch(
      /^remove the shadow \(the bauhaus style's own options could not be loaded/,
    )
    // only the page background's gradient breaks a rule: the note is there too
    const page = doc([])
    page.pages[0]!.background = {
      type: 'linear',
      angle: 90,
      stops: [
        { color: '#F1ECE0', offset: 0 },
        { color: '#E2DED3', offset: 1 },
      ],
    }
    const gradient = styleIssues(page, { ...RULES, own: {}, ownUnread: true })
    expect(gradient.find((i) => /gradient page background/.test(i.message))?.fix).toMatch(
      /\(the bauhaus style's own options could not be loaded/,
    )
  })

  it('style counts every element that breaks a rule and lists the first 12', () => {
    const shapes = Array.from({ length: 30 }, (_, i) => {
      const s = createShape({ id: `s${i}`, x: 10 + i * 60, y: 100, width: 50, height: 50 })
      s.fill = '#E2DED3'
      s.shadow = { x: 0, y: 6, blur: 20, color: '#00000030' }
      return s
    })
    const shadow = styleIssues(doc(shapes)).find((i) => /^a shadow/.test(i.message))!
    expect(shadow.message).toMatch(/30 element\(s\)$/)
    expect(shadow.ids).toEqual(shapes.slice(0, 12).map((s) => s.id))
  })

  it('hue families follow the hue and leave neutrals out', () => {
    expect(hueFamily('#E8541C')).toBe('red')
    expect(
      ['#D2342A', '#F2C12E', '#1F4E9C', '#1F8A3B', '#7B2CBF', '#FF3EA5', '#FF8800', '#00B8C8'].map(
        hueFamily,
      ),
    ).toEqual(['red', 'yellow', 'blue', 'green', 'purple', 'pink', 'orange', 'cyan'])
    expect(
      ['#ffffff', '#111111', '#808080', '#F1ECE0', 'transparent', undefined].map(hueFamily),
    ).toEqual([undefined, undefined, undefined, undefined, undefined, undefined])
  })
})
