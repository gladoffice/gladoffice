// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Segmented choices (docs/spec/shell.md, Segmented choices): the chosen option stands out
// by its fill and border in both themes, with the theme's tokens.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render } from '@testing-library/svelte'
import { afterEach, expect, it } from 'vitest'
import { contrastRatio } from '../../utils/color'
import Segmented from './Segmented.svelte'

afterEach(() => document.body.replaceChildren())

const css = readFileSync(join(import.meta.dirname, '..', '..', 'theme.css'), 'utf8')
const shared = readFileSync(
  join(import.meta.dirname, '..', '..', '..', '..', 'ui', 'src', 'tokens.css'),
  'utf8',
)

/** the custom properties of the first rule whose selector starts with `selector` */
function block(source: string, selector: string): Record<string, string> {
  const start = source.indexOf(selector)
  if (start < 0) throw new Error(`no rule ${selector}`)
  const open = source.indexOf('{', start)
  const body = source.slice(open + 1, source.indexOf('}', open))
  const props: Record<string, string> = {}
  for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))
    props[name!] = value!.trim()
  return props
}

// the island loads tokens.css with the theme: a shared token's var() reads as that token
// in the theme (theme.test.ts)
const sharedLight = block(shared, '\n:root {')
const sharedDark = { ...sharedLight, ...block(shared, "\n[data-theme='dark'] {") }
const resolved = (props: Record<string, string>, tokens: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(props).map(([name, value]) => {
      const token = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
      return [name, token && tokens[token] ? tokens[token] : value]
    }),
  )
const lightRaw = block(css, '.gladoffice-artboard {')
const darkRaw = { ...lightRaw, ...block(css, ".gladoffice-artboard[data-theme='dark'] {") }
const light = resolved(lightRaw, sharedLight)
const themes = { light, dark: resolved(darkRaw, sharedDark) }

it("the chosen segment's border reaches 3:1 against the track in both themes", () => {
  for (const [name, tokens] of Object.entries(themes)) {
    const track = tokens['--color-ink-100']!
    const edge = tokens['--color-segment-edge']!
    const fill = tokens['--color-segment-on']!
    expect(contrastRatio(edge, track), `${name}: border on the track`).toBeGreaterThanOrEqual(3)
    // its label (ink-900) stays easy to read on its own fill
    expect(
      contrastRatio(tokens['--color-ink-900']!, fill),
      `${name}: label`,
    ).toBeGreaterThanOrEqual(4.5)
  }
  // in the dark theme the fill no longer sinks into the track (it was 1.03:1)
  expect(
    contrastRatio(themes.dark['--color-segment-on']!, themes.dark['--color-ink-100']!),
  ).toBeGreaterThan(1.3)

  // the chosen option takes the tokens; the others keep a clear border of the same width
  render(Segmented, {
    props: {
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
      value: 'a',
      onChange: () => {},
    },
  })
  const [chosen, other] = [...document.querySelectorAll('button')]
  expect(chosen!.classList.contains('on')).toBe(true)
  expect(other!.classList.contains('on')).toBe(false)
  const source = readFileSync(join(import.meta.dirname, 'Segmented.svelte'), 'utf8')
  const rule = (selector: string) => {
    const open = source.indexOf(`${selector} {`)
    return source.slice(open, source.indexOf('}', open))
  }
  expect(rule('.segment.on')).toMatch(/background-color: var\(--color-segment-on\)/)
  expect(rule('.segment.on')).toMatch(/border-color: var\(--color-segment-edge\)/)
  expect(rule('  .segment')).toMatch(/border-color: transparent/)
  expect(rule('  .segment')).toMatch(/border-width: 1px/)
})
