// SPDX-License-Identifier: Apache-2.0
// design_check's `style` check (docs/spec/agent-editors.md, Design critic; stylepick.md 4.5).
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '../types'
import { createDocument, createImage, createLine, createShape, createText } from '../utils/factory'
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
    // a whole style's record (restyled texture grain-fine on Bauhaus)
    Object.assign(d.design!.items, {
      texture: 'grain-fine',
      ornaments: 'flourish',
      layout: 'masonry',
    })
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
