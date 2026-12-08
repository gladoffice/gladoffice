// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { matchesSelector, parseStyleSheet, resolveMatchedStyle } from './svg-css'

function element(markup: string): Element {
  const document = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`,
    'image/svg+xml',
  )
  return document.documentElement.children[0]
}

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

  it('keeps unsupported rules and at-rules as raw text', () => {
    const { rules, unsupported } = parseStyleSheet(`
      g > path { fill: #0000ff }
      @media (min-width: 100px) { .a { fill: red } }
      @import url(other.css);
      [data-x] { fill: red }
      .a:hover { fill: red }
      .keep { fill: #abcdef }
    `)

    expect(rules.map((rule) => rule.selector)).toEqual(['.keep'])
    expect(unsupported).toEqual([
      'g > path { fill: #0000ff }',
      '@media (min-width: 100px) { .a { fill: red } }',
      '@import url(other.css);',
      '[data-x] { fill: red }',
      '.a:hover { fill: red }',
    ])
  })

  it('keeps a whole selector list when only part of it is supported', () => {
    const { rules, unsupported } = parseStyleSheet('.a, g > path { fill: red }')
    expect(rules).toEqual([])
    expect(unsupported).toEqual(['.a, g > path { fill: red }'])
  })
})

describe('matchesSelector', () => {
  const rect = element('<rect id="card" class="cls-1 cls-2"/>')

  it('matches the supported forms', () => {
    expect(matchesSelector(rect, '*')).toBe(true)
    expect(matchesSelector(rect, 'rect')).toBe(true)
    expect(matchesSelector(rect, '.cls-2')).toBe(true)
    expect(matchesSelector(rect, '#card')).toBe(true)
    expect(matchesSelector(rect, 'rect.cls-1')).toBe(true)
    expect(matchesSelector(rect, 'rect#card')).toBe(true)
  })

  it('rejects other elements, ids, classes and unsupported selectors', () => {
    expect(matchesSelector(rect, 'circle')).toBe(false)
    expect(matchesSelector(rect, '.cls-3')).toBe(false)
    expect(matchesSelector(rect, '#other')).toBe(false)
    expect(matchesSelector(rect, 'circle.cls-1')).toBe(false)
    expect(matchesSelector(rect, 'g > rect')).toBe(false)
  })

  it('is case-sensitive on element names, as SVG is', () => {
    expect(matchesSelector(element('<clipPath id="a"/>'), 'clipPath')).toBe(true)
    expect(matchesSelector(element('<clipPath id="a"/>'), 'clippath')).toBe(false)
  })
})

describe('resolveMatchedStyle', () => {
  it('applies specificity, then source order, then !important', () => {
    const { rules } = parseStyleSheet(`
      rect { fill: #111111; stroke: #111111 }
      .cls-1 { fill: #222222 }
      #card { fill: #333333 }
      rect { stroke: #444444 }
      .cls-1 { stroke-width: 4 !important }
      #card { stroke-width: 9 }
    `)
    const style = resolveMatchedStyle(element('<rect id="card" class="cls-1"/>'), rules)
    expect(style.declarations).toEqual({ fill: '#333333', stroke: '#444444', 'stroke-width': '4' })
    expect([...style.important]).toEqual(['stroke-width'])
  })

  it('returns an empty object when nothing matches', () => {
    const { rules } = parseStyleSheet('.other { fill: red }')
    expect(resolveMatchedStyle(element('<rect/>'), rules).declarations).toEqual({})
  })
})
