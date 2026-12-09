// SPDX-License-Identifier: Apache-2.0
// Compact create cards on short windows and one create card height (docs/spec/shell.md, Home).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/home.css', import.meta.url)), 'utf8')

/** the body of the (first or last) media block that starts with `query`, braces balanced */
function media(query: string, last = false): string {
  const start = last ? css.lastIndexOf(query) : css.indexOf(query)
  if (start < 0) throw new Error(`no ${query}`)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let index = open; index < css.length; index++) {
    if (css[index] === '{') depth++
    else if (css[index] === '}' && --depth === 0) return css.slice(open + 1, index)
  }
  throw new Error(`unclosed ${query}`)
}

/** the declarations of `selector` inside `body` */
function rule(body: string, selector: string): string {
  const start = body.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`no rule ${selector}`)
  const open = body.indexOf('{', start)
  return body.slice(open + 1, body.indexOf('}', open))
}

it('the stylesheet makes the create cards compact on short desktop windows', () => {
  const compact = media('@media (min-width: 1051px) and (max-height: 760px)')
  // the description shows on exactly one line, never hidden
  const description = rule(compact, '.create-surface > .card-description')
  expect(rule(compact, '.card-description-room')).toMatch(/height:\s*calc\(1em \* 1\.45\)/)
  expect(description).toMatch(/-webkit-line-clamp:\s*1\b/)
  expect(description).toMatch(/(^|[^-])line-clamp:\s*1\b/)
  expect(description).toMatch(/height:\s*calc\(1em \* 1\.45\)/)
  expect(description).toMatch(/overflow:\s*hidden/)
  expect(description).not.toMatch(/position:\s*absolute/)
  expect(description).not.toMatch(/clip-path:/)
  expect(description).not.toMatch(/display:\s*none/)
  expect(description).not.toMatch(/visibility:\s*hidden/)
  // tighter padding and row gap; the balanced-rows custom properties are untouched
  expect(rule(compact, '.create-surface')).toMatch(/--card-padding:\s*9px/)
  const grid = rule(compact, '.create-grid')
  expect(grid).toMatch(/row-gap:/)
  expect(grid).not.toMatch(/--(room|rows|columns|cards):/)
})

it("the stylesheet tightens Home's section spacing a little on short desktop windows", () => {
  const compact = media('@media (min-width: 1051px) and (max-height: 760px)', true)
  const px = (selector: string, property: string) => {
    const value = new RegExp(`${property}:\\s*(\\d+)px`).exec(rule(compact, selector))
    if (!value) throw new Error(`no ${property} in ${selector}`)
    return Number(value[1])
  }
  // [selector, property, the value on taller windows]: each gap shrinks, none collapses
  const gaps: [string, string, number, number][] = [
    ['#home-panel', 'padding-top', 36, 0.35],
    ['#home-panel > .home-heading', 'margin-bottom', 30, 0.25],
    ['#home-panel > :is(.templates-section, .templates-placeholder)', 'margin-top', 28, 0.25],
    ['#home-panel > .home-music-section', 'margin-top', 28, 0.25],
    ['#home-panel > .recent-section', 'margin-top', 30, 0.25],
    ['#home-panel > .site-footer', 'margin-top', 28, 0.25],
  ]
  for (const [selector, property, tall, most] of gaps) {
    const short = px(selector, property)
    expect(short, selector).toBeLessThan(tall)
    expect(short, selector).toBeGreaterThanOrEqual(Math.floor(tall * (1 - most)))
  }
})

it('a format bubble tooltip puts Exports and Saves on lines of their own', () => {
  expect(rule(css, '.card-format-tooltip-label')).toMatch(/display:\s*block/)
})

it('every create card has one height: two description lines, ellipsis, equal rows', () => {
  // outside any media block: the first top-level rule of each selector
  const description = rule(css, '.create-surface > .card-description')
  expect(rule(css, '.card-description-room')).toMatch(/height:\s*calc\(2em \* 1\.45\)/)
  expect(description).toMatch(/-webkit-line-clamp:\s*2/)
  expect(description).toMatch(/overflow:\s*hidden/)
  expect(description).toMatch(/height:\s*calc\(2em \* 1\.45\)/)
  expect(rule(css, '.create-grid')).toMatch(/grid-auto-rows:\s*1fr/)
})
