// SPDX-License-Identifier: Apache-2.0
// Each style page wears its own style, readably (docs/spec/styles-site.md).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { contrast, luminance } from '@gladoffice/stylepick/core/color'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import { colourVars, readable } from '../src/lib/readable'
import { readStyles } from '../src/lib/paths.mjs'

it('style text colours meet contrast in both schemes', () => {
  for (const { id } of readStyles()) {
    const d = promptData(id, 'en')
    for (const set of [readable(d.palette.light), readable(d.palette.dark)]) {
      for (const role of ['text', 'muted']) {
        expect(contrast(set[role]!, set.ground!), `${id} ${role}`).toBeGreaterThanOrEqual(4.5)
        expect(
          contrast(set[role]!, set.surface!),
          `${id} ${role} on surface`,
        ).toBeGreaterThanOrEqual(4.4)
      }
      for (const role of ['primary', 'accent'])
        expect(contrast(set[role]!, set.ground!), `${id} ${role}`).toBeGreaterThanOrEqual(3)
    }
  }
})

/**
 * Where the site's CSS may set text in, or on, a style's own colours (`--a`, `--a2`, `--a3`),
 * which are only sure of 3:1: large text, an icon, and Home's pages, where they are the brand's
 * (or today's theme's, sure of 4.5:1).
 */
const LARGE = [
  '.top-title h1 .last',
  '.v-notebook .top-title h1 .last',
  '.v-editorial .top-desc::first-letter',
  '.v-specimen .top-title::before',
  // the name's bands: the small words on them have a plate of the page's ground
  '.v-poster .top-title',
  '.v-panels .top-title',
  '.v-collage .top-title',
  '.day-number',
  '.fav-btn:hover',
  ".fav-btn[aria-pressed='true']",
  '.sub-top .crumbs a',
  '.browse-badge',
]

it("small text is never in or on a style's own colour, which is only sure of 3:1", () => {
  const css = ['site.css', 'crumbs.css', 'bar.css', 'frame-buttons.css']
    .map((name) => readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8'))
    .join('')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  const found = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, , body]) => {
    const own = /var\(--(?:a[23]?|s-primary-p)\)/
    const colour = /(?:^|[\s;])color: ([^;]+)/.exec(body!)?.[1]
    const ground = /background: ([^;]+)/.exec(body!)?.[1]
    // a hover that changes only the ground keeps its button's text on it
    return (
      own.test(colour ?? '') ||
      (own.test(ground ?? '') && (colour || /content: '[^']/.test(body!) || /:hover/.test(body!)))
    )
  })
  const selectors = found.map(([, s]) => s!.trim().replace(/\s+/g, ' '))
  expect(selectors.filter((s) => !LARGE.includes(s))).toEqual([])
  expect(LARGE.filter((s) => !selectors.includes(s))).toEqual([])
})

it('a result and a filled button keep their ground under the pointer', () => {
  // a mix of the text into the ground takes contrast from the small text on it
  const css = ['site.css', 'bar.css']
    .map((name) => readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8'))
    .join('')
  const filled = [...css.matchAll(/([^{}]*)\{[^{}]*background[^{}]*\}/g)].flatMap(([, s]) =>
    s!.split(',').map((one) => one.replace(/\/\*[\s\S]*\*\//, '').trim()),
  )
  for (const selector of [
    '.search-results a.active',
    '.search-results a:hover',
    '.search input:hover',
    '.prompt-copy:hover',
    '.occasion-button:hover',
    '.occasion-button.primary:hover',
  ])
    expect(filled).not.toContain(selector)
})

it("the notebook's name, on the surface, meets 3:1 in every style and both schemes", () => {
  for (const { id } of readStyles()) {
    const d = promptData(id, 'en')
    for (const set of [readable(d.palette.light), readable(d.palette.dark)]) {
      const name = /--s-primary-p:(#\w+)/.exec(colourVars(set))![1]!
      expect(contrast(name, set.surface!), id).toBeGreaterThanOrEqual(3)
    }
  }
})

it("the poster's picture never takes contrast from the name printed over it", () => {
  // the name is in the ground's colour: a light one needs a darker print, a dark one a lighter
  for (const { id } of readStyles()) {
    const d = promptData(id, 'en')
    for (const set of [readable(d.palette.light), readable(d.palette.dark)]) {
      const blend = /--s-print:(\w+)/.exec(colourVars(set))![1]
      const lighter = luminance(set.ground!) > luminance(set.primary!)
      expect(blend, id).toBe(lighter ? 'multiply' : 'screen')
    }
  }
})
