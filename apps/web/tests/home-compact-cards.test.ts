// SPDX-License-Identifier: Apache-2.0
// Compact create cards on short windows and one create card height (docs/spec/shell.md, Home).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/home.css', import.meta.url)), 'utf8')

/** the body of the media block that starts with `query`, braces balanced */
function media(query: string): string {
  const start = css.indexOf(query)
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
  const description = rule(compact, '.create-card .card-description')
  expect(description).toMatch(/-webkit-line-clamp:\s*1\b/)
  expect(description).toMatch(/(^|[^-])line-clamp:\s*1\b/)
  expect(description).toMatch(/height:\s*calc\(1em \* 1\.45\)/)
  expect(description).toMatch(/overflow:\s*hidden/)
  expect(description).not.toMatch(/position:\s*absolute/)
  expect(description).not.toMatch(/clip-path:/)
  expect(description).not.toMatch(/display:\s*none/)
  expect(description).not.toMatch(/visibility:\s*hidden/)
  // tighter padding and row gap; the balanced-rows custom properties are untouched
  expect(rule(compact, '.create-card')).toMatch(/--card-padding:\s*10px/)
  const grid = rule(compact, '.create-grid')
  expect(grid).toMatch(/row-gap:/)
  expect(grid).not.toMatch(/--(room|rows|columns|cards):/)
})

it('every create card has one height: two description lines, ellipsis, equal rows', () => {
  // outside any media block: the first top-level rule of each selector
  const description = rule(css, '.create-card .card-description')
  expect(description).toMatch(/-webkit-line-clamp:\s*2/)
  expect(description).toMatch(/overflow:\s*hidden/)
  expect(description).toMatch(/height:\s*calc\(2em \* 1\.45\)/)
  expect(rule(css, '.create-grid')).toMatch(/grid-auto-rows:\s*1fr/)
})
