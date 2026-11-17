// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
// Neutral greys (docs/spec/shell.md, UI consistency): the artboard editors' chrome takes
// the suite's shared tokens (packages/ui/src/tokens.css) in both themes, and every var()
// falls back to that token's own value where tokens.css is not loaded.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from './utils/color'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const theme = read('./theme.css')
const tokens = read('../../ui/src/tokens.css')

/** the custom properties of every rule whose selector line is `selector` */
function block(css: string, selector: string): Record<string, string> {
  const props: Record<string, string> = {}
  let start = css.indexOf(selector)
  if (start < 0) throw new Error(`no rule ${selector}`)
  while (start >= 0) {
    const open = css.indexOf('{', start)
    const body = css.slice(open + 1, css.indexOf('}', open))
    for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))
      props[name!] = value!.replace(/\s+/g, ' ').trim()
    start = css.indexOf(selector, open)
  }
  return props
}

/** #rgb → #rrggbb, lower case */
const hex = (value: string) =>
  value.toLowerCase().replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3')

const shared = {
  light: block(tokens, '\n:root {'),
  dark: { ...block(tokens, '\n:root {'), ...block(tokens, "\n[data-theme='dark'] {") },
}
const artboard = {
  light: block(theme, '\n.gladoffice-artboard {'),
  dark: block(theme, "\n.gladoffice-artboard[data-theme='dark'] {"),
}

/** a `var(--token, #fallback)` value: the token and its fallback; else the plain colour */
function parse(value: string): { token?: string; colour: string } {
  const ref = /^var\((--[\w-]+), (#[0-9a-f]{3,8})\)$/i.exec(value)
  return ref ? { token: ref[1]!, colour: hex(ref[2]!) } : { colour: hex(value) }
}

const isGrey = (colour: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => colour.slice(i, i + 2))
  return /^#[0-9a-f]{6}$/.test(colour) && r === g && g === b
}

const CHROME = [
  '--color-surface',
  ...[50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => `--color-ink-${n}`),
  '--ab-border',
  '--ab-hover',
  '--ab-canvas',
  '--ab-scrollbar',
  '--ab-checker-a',
  '--ab-checker-b',
  '--color-segment-on',
  '--color-segment-edge',
]

describe('the artboard theme', () => {
  it('artboard dark chrome uses the neutral greys', () => {
    const dark = artboard.dark
    for (const name of CHROME) {
      const value = dark[name]
      expect(value, name).toBeDefined()
      const { token, colour } = parse(value!)
      // a neutral grey, never the old blue-grey slate (#202227, #34373f, #111216 …)
      expect(isGrey(colour), `${name}: ${value}`).toBe(true)
      // a shared token's fallback is that token's own dark value
      if (token) expect(colour, `${name}: ${token}`).toBe(hex(shared.dark[token]!))
    }
    // the surfaces and borders are the suite's own tokens
    expect(dark['--color-surface']).toMatch(/^var\(--surface,/)
    expect(dark['--ab-border']).toMatch(/^var\(--border,/)
    expect(dark['--color-ink-200']).toMatch(/^var\(--border,/)
    expect(dark['--color-ink-900']).toMatch(/^var\(--text,/)
    expect(dark['--ab-canvas']).toMatch(/^var\(--canvas,/)
  })

  it('light chrome takes the shared surface and borders', () => {
    const light = artboard.light
    for (const name of CHROME) {
      const value = light[name]
      expect(value, name).toBeDefined()
      const { token, colour } = parse(value!)
      if (token) expect(colour, `${name}: ${token}`).toBe(hex(shared.light[token]!))
      else expect(isGrey(colour), `${name}: ${value}`).toBe(true)
    }
    expect(light['--color-surface']).toMatch(/^var\(--surface,/)
    expect(light['--color-ink-100']).toMatch(/^var\(--border,/)
    expect(light['--color-ink-200']).toMatch(/^var\(--border-strong,/)
    expect(light['--ab-border']).toMatch(/^var\(--border,/)
  })

  it('an editor root carries its kind colour as --accent', () => {
    const root = block(theme, '\n.gladoffice-artboard[data-kind] {')
    expect(root['--accent']).toBe('var(--color-brand-600)')
    expect(root['--accent-dark']).toBe('var(--color-brand-700)')
  })

  // UI sweep 2026-11-17: captions, counters, the Commands label, "Saved", the segments
  it('secondary text reaches 4.5:1 on the panels and the segment track in both themes', () => {
    for (const [name, own] of Object.entries(artboard)) {
      const tokens = name === 'dark' ? { ...artboard.light, ...own } : own
      const colour = (token: string) => parse(tokens[token]!).colour
      for (const [text, backgrounds] of [
        ['--color-ink-400', ['--color-surface', '--color-ink-50']],
        // the segments' labels sit on the ink-100 track
        ['--color-ink-500', ['--color-surface', '--color-ink-50', '--color-ink-100']],
      ] as const)
        for (const bg of backgrounds)
          expect(
            contrastRatio(colour(text), colour(bg)),
            `${name}: ${text} on ${bg}`,
          ).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('the artboard panels (UI sweep 2026-11-17)', () => {
  const panel = (path: string) => read(`./components/panels/${path}`)

  it("the panels' selects take the suite's closed select", () => {
    // the shared look (@gladoffice/ui/form-controls.css) through the gladoffice-form class
    expect(panel('TemplatesPanel.svelte')).toMatch(/class="filters gladoffice-form"/)
    expect(panel('IconsSection.svelte')).toMatch(/class="choices gladoffice-form"/)
    const css = read('./editor.css')
    const open = css.indexOf('.gladoffice-artboard .artboard-select {')
    const rule = css.slice(open, css.indexOf('}', open))
    expect(rule).not.toMatch(/border|background|padding|outline|appearance/)
    expect(css).not.toContain('.artboard-select:focus')
  })

  it('decorative glyphs carry no text', () => {
    // the status bar's separator dot, and the spacer under the add-scene button
    expect(panel('StatusBar.svelte')).toContain('<span class="dot" aria-hidden="true">·</span>')
    expect(panel('PagesBar.svelte')).toContain(
      '<div class="add-scene-spacer" aria-hidden="true">&nbsp;</div>',
    )
  })
})
