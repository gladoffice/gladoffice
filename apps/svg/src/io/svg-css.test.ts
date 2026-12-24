// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { matchRules, parseDeclarations, parseStyleSheet, resolveMatchedStyle } from './svg-css'

/** What the stylesheet gives the element `#it` of a drawing. */
function styled(css: string, markup: string) {
  const drawing = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`,
    'image/svg+xml',
  )
  return resolveMatchedStyle(
    matchRules(drawing, parseStyleSheet(css).rules).get(drawing.querySelector('#it')!),
  )
}
const matches = (selector: string, markup: string) =>
  styled(`${selector} { fill: red }`, markup).declarations.fill === 'red'

describe('parseStyleSheet', () => {
  it('parses the supported selector subset with specificity and source order', () => {
    const { rules, unsupported } = parseStyleSheet(`
      /* a comment */
      * { fill: #111111 }
      rect { fill: #222222 }
      .cls-1 { fill: #333333; stroke: #000 }
      #special { opacity: .5 }
      rect.cls-2 { fill: #00ff00 }
      text#label { fill: #444444 }
    `)

    expect(unsupported).toEqual([])
    expect(rules.map((rule) => [rule.selector, rule.specificity])).toEqual([
      ['*', 0],
      ['rect', 1],
      ['.cls-1', 10],
      ['#special', 100],
      ['rect.cls-2', 11],
      ['text#label', 101],
    ])
    expect(rules.map((rule) => rule.order)).toEqual([0, 1, 2, 3, 4, 5])
    expect(rules[2].declarations).toEqual({ fill: '#333333', stroke: '#000' })
  })

  it('expands a comma-separated selector list into one rule per selector', () => {
    const { rules, unsupported } = parseStyleSheet('.a, .b { fill: red }')
    expect(unsupported).toEqual([])
    expect(rules.map((rule) => rule.selector)).toEqual(['.a', '.b'])
    expect(rules.every((rule) => rule.declarations.fill === 'red')).toBe(true)
  })

  it('records !important declarations without keeping the keyword in the value', () => {
    const { rules } = parseStyleSheet('.a { fill: red !important; stroke: blue }')
    expect(rules[0].declarations).toEqual({ fill: 'red', stroke: 'blue' })
    expect([...rules[0].important]).toEqual(['fill'])
  })

  it('reads every selector that the drawing alone decides, with its specificity', () => {
    const { rules, unsupported } = parseStyleSheet(`
      .bars rect { fill: red }
      g>.z { fill: red }
      a + b ~ #c { fill: red }
      rect[data-x="a, b:c"].k { fill: red }
      g :nth-child(2n + 1) { fill: red }
      :is(.a, #b) rect:not(.c, g > .d) { fill: red }
      :where(#a .b) rect { fill: red }
    `)
    expect(unsupported).toEqual([])
    expect(rules.map((rule) => rule.specificity)).toEqual([11, 11, 102, 21, 11, 112, 1])
  })

  it('keeps the rules of a state and the at-rules as raw text', () => {
    const { rules, unsupported, kept } = parseStyleSheet(`
      @media (min-width: 100px) { .a { fill: red } }
      @import url(other.css);
      .a:hover { fill: red }
      g:not(:hover) > .a { fill: red }
      .keep { fill: #abcdef }
    `)

    expect(rules.map((rule) => rule.selector)).toEqual(['.keep'])
    expect(unsupported).toEqual([
      '@media (min-width: 100px) { .a { fill: red } }',
      '@import url(other.css);',
      '.a:hover { fill: red }',
      'g:not(:hover) > .a { fill: red }',
    ])
    expect(kept).toEqual(unsupported)
  })

  it('keeps only the state of a list that holds one', () => {
    const { rules, unsupported } = parseStyleSheet('.a, g > :is(.b, .c), .a:focus { fill: red }')
    expect(rules.map((rule) => rule.selector)).toEqual(['.a', 'g > :is(.b, .c)'])
    expect(unsupported).toEqual(['.a:focus { fill: red }'])
  })
})

describe('parseDeclarations', () => {
  it('reads a font shorthand as its longhands', () => {
    const { declarations, important } = parseDeclarations(
      'font: italic bold 9px/1.2 "A B", serif !important',
    )
    expect(declarations).toEqual({
      'font-style': 'italic',
      'font-weight': 'bold',
      'font-size': '9px',
      'line-height': '1.2',
      'font-family': '"A B", serif',
    })
    expect(important.size).toBe(5)
    expect(parseDeclarations('font-weight: 700; font: 12px serif').declarations).toEqual({
      'font-style': 'normal',
      'font-weight': 'normal',
      'font-size': '12px',
      'font-family': 'serif',
    })
  })

  it('leaves a font it cannot split as it is', () => {
    for (const font of ['caption', 'var(--f)', 'small-caps 12px serif', 'bold large serif'])
      expect(parseDeclarations(`font: ${font}`).declarations).toEqual({ font })
  })
})

describe('matchRules', () => {
  const rect = '<g class="p"><path/><rect id="it" class="cls-1 cls-2"/></g>'

  it.each([
    '*',
    'rect',
    '.cls-2',
    '#it',
    'rect.cls-1',
    'rect#it',
    'g > rect',
    'svg .p .cls-1',
    'path + rect',
    '[class~="cls-1"]',
    'g :nth-child(2)',
    'rect:last-child',
    ':not(path)',
  ])('%s matches', (selector) => {
    expect(matches(selector, rect)).toBe(true)
  })

  it.each([
    'circle',
    '.cls-3',
    '#other',
    'circle.cls-1',
    'svg > rect',
    'rect:first-child',
    '.a..b',
  ])('%s does not', (selector) => {
    expect(matches(selector, rect)).toBe(false)
  })

  it('is case-sensitive on element names, as SVG is', () => {
    expect(matches('clipPath', '<clipPath id="it"/>')).toBe(true)
    expect(matches('clippath', '<clipPath id="it"/>')).toBe(false)
  })
})

describe('resolveMatchedStyle', () => {
  it('applies specificity, then source order, then !important', () => {
    const style = styled(
      `
      rect { fill: #111111; stroke: #111111 }
      .cls-1 { fill: #222222 }
      #it { fill: #333333 }
      rect { stroke: #444444 }
      .cls-1 { stroke-width: 4 !important }
      #it { stroke-width: 9 }
    `,
      '<rect id="it" class="cls-1"/>',
    )
    expect(style.declarations).toEqual({ fill: '#333333', stroke: '#444444', 'stroke-width': '4' })
    expect([...style.important]).toEqual(['stroke-width'])
  })

  it('returns an empty object when nothing matches', () => {
    expect(styled('.other { fill: red }', '<rect id="it"/>').declarations).toEqual({})
  })
})
