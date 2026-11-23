// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
// Neutral greys (docs/spec/shell.md, UI consistency): the artboard editors' chrome takes
// the suite's shared tokens (packages/ui/src/tokens.css) in both themes; the island loads
// tokens.css with the theme (src/mount.ts).
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { contrastRatio, mixColors } from './utils/color'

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

/** a `var(--token)` value: the token and its colour in that theme; else the plain colour */
function parse(value: string, theme: 'light' | 'dark'): { token?: string; colour: string } {
  const ref = /^var\((--[\w-]+)\)$/.exec(value)
  return ref ? { token: ref[1]!, colour: hex(shared[theme][ref[1]!]!) } : { colour: hex(value) }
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
      const { colour } = parse(value!, 'dark')
      // a neutral grey, never the old blue-grey slate (#202227, #34373f, #111216 …)
      expect(isGrey(colour), `${name}: ${value}`).toBe(true)
    }
    // the surfaces and borders are the suite's own tokens
    expect(dark['--color-surface']).toBe('var(--surface)')
    expect(dark['--ab-border']).toBe('var(--border)')
    expect(dark['--color-ink-200']).toBe('var(--border)')
    expect(dark['--color-ink-900']).toBe('var(--text)')
    expect(dark['--ab-canvas']).toBe('var(--canvas)')
  })

  it('light chrome takes the shared surface and borders', () => {
    const light = artboard.light
    for (const name of CHROME) {
      const value = light[name]
      expect(value, name).toBeDefined()
      const { token, colour } = parse(value!, 'light')
      if (!token) expect(isGrey(colour), `${name}: ${value}`).toBe(true)
    }
    expect(light['--color-surface']).toBe('var(--surface)')
    expect(light['--color-ink-100']).toBe('var(--border)')
    expect(light['--color-ink-200']).toBe('var(--border-strong)')
    expect(light['--ab-border']).toBe('var(--border)')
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
      const colour = (token: string) => parse(tokens[token]!, name as 'light' | 'dark').colour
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
    expect(panel('TemplatesPanel.svelte')).toMatch(/class="filters gladoffice-form"/)
    expect(panel('IconsSection.svelte')).toMatch(/class="choices gladoffice-form"/)
    const css = read('./editor.css')
    const open = css.indexOf('.gladoffice-artboard .artboard-select {')
    const rule = css.slice(open, css.indexOf('}', open))
    // the island has no form-controls.css: the closed select's look is stated in the rule
    expect(rule).toContain('appearance: none')
    expect(rule).toContain('min-height: var(--control-height)')
    expect(rule).toContain('border: 1px solid var(--border-strong)')
    expect(css).not.toContain('.artboard-select:focus')
  })

  // owner decision 2026-11-23 (docs/spec/editors/design-editing.md, Canvas performance)
  it("the Templates tiles' page badges draw no backdrop blur and their text reads 4.5:1 over white in both themes", () => {
    const tile = panel('TemplateTile.svelte')
    const open = tile.indexOf('  .badge {')
    const rule = tile.slice(open, tile.indexOf('}', open))
    expect(tile).not.toContain('backdrop-filter')
    const fill =
      /background-color: color-mix\(in oklab, var\(--color-scrim\) (\d+)%, transparent\);/.exec(
        rule,
      )
    expect(fill, rule).not.toBeNull()
    expect(rule).toContain('color: var(--color-on-scrim);')
    const share = Number(fill![1]) / 100
    for (const [name, own] of Object.entries(artboard)) {
      const tokens = name === 'dark' ? { ...artboard.light, ...own } : own
      const scrim = hex(tokens['--color-scrim']!)
      const text = hex(tokens['--color-on-scrim']!)
      expect(
        contrastRatio(text, mixColors('#ffffff', scrim, share)),
        `${name}: badge text over white`,
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  // UI sweep 2026-11-18: the template dialog's language picker kept the browser's select
  it("the template dialog's language picker takes the suite's closed select", () => {
    const host = read('./components/OverlayHost.svelte')
    expect(host).toMatch(/class="picker-select artboard-select"/)
    const open = host.indexOf('  .picker-select {')
    const rule = host.slice(open, host.indexOf('}', open))
    // the shared look and the shared focus ring are not overridden
    for (const own of ['border', 'padding', 'background', 'outline'])
      expect(rule, own).not.toMatch(new RegExp(`\\n\\s*${own}[\\w-]*:`))
    expect(host).not.toContain('.picker-select:focus')
  })

  // UI sweep 2026-11-18: the gradient's Position and Angle kept the browser's range
  it("the colour picker's gradient sliders take the suite's range look", () => {
    const css = read('./editor.css')
    const rule = (selector: string) => {
      const open = css.indexOf(`.gladoffice-artboard .artboard-range${selector} {`)
      expect(open, selector).toBeGreaterThan(0)
      return css.slice(open, css.indexOf('}', open))
    }
    expect(rule('')).toContain('appearance: none')
    expect(rule('::-webkit-slider-runnable-track')).toContain('background: var(--border-strong)')
    expect(rule('::-moz-range-track')).toContain('background: var(--border-strong)')
    expect(rule('::-webkit-slider-thumb')).toContain('background: var(--accent)')
    expect(rule('::-moz-range-thumb')).toContain('background: var(--accent)')
    expect(read('./components/pickers/ColorPicker.svelte')).toContain(
      'class="slider artboard-range"',
    )
  })

  // UI sweep 2026-11-18 (Design): Insert table's counts, the Animate panel's sound and
  // advance time kept the browser's look
  it("number fields and the transition sound take the suite's form look", () => {
    const css = read('./editor.css')
    const at = css.indexOf('.gladoffice-artboard .artboard-number {')
    const rule = css.slice(at, css.indexOf('}', at))
    expect(rule).toContain('appearance: textfield')
    expect(rule).toContain('min-height: var(--control-height)')
    expect(rule).toContain('border: 1px solid var(--border-strong)')
    expect(css).toContain('.gladoffice-artboard .artboard-number::-webkit-inner-spin-button')
    for (const [file, selector, classes] of [
      ['./components/panels/InsertTableDialog.svelte', '.size-count', 'size-count artboard-number'],
      [
        './components/panels/animate/PageTransition.svelte',
        '.advance-input',
        'advance-input artboard-number',
      ],
      ['./components/panels/SoundPicker.svelte', '.sound', 'sound artboard-select'],
    ] as const) {
      const source = read(file)
      expect(source, file).toContain(`class="${classes}"`)
      const open = source.indexOf(`  ${selector} {`)
      const own = source.slice(open, source.indexOf('}', open))
      // the shared look and the shared focus ring are not overridden
      for (const prop of ['border', 'padding', 'background', 'outline', 'height'])
        expect(own, `${file} ${prop}`).not.toMatch(new RegExp(`\\n\\s*${prop}[\\w-]*:`))
    }
  })

  it('decorative glyphs carry no text', () => {
    // the status bar's separator dot, and the spacer under the add-scene button
    expect(panel('StatusBar.svelte')).toContain('<span class="dot" aria-hidden="true">·</span>')
    expect(panel('PagesBar.svelte')).toContain(
      '<div class="add-scene-spacer" aria-hidden="true">&nbsp;</div>',
    )
  })
  // UI sweep rerun 2026-11-18: the Link popover's select kept the browser's look. The
  // island does not load form-controls.css, so every closed select, number field and
  // range in the editor carries the shared class (editor.css) and no rule of its own that
  // fights it.
  it('every closed select, number field and range in the editor takes the shared look', () => {
    // document content, not chrome: a form element drawn on the page keeps its own look
    const exempt = new Set(['components/canvas/FormBody.svelte'])
    const files = readdirSync(fileURLToPath(new URL('.', import.meta.url)), { recursive: true })
      .map(String)
      .filter((file) => file.endsWith('.svelte') && !exempt.has(file.replaceAll('\\', '/')))
    /** every `<tag …>` opening tag, read past `>` inside `{…}` expressions */
    const tags = (source: string, tag: string) => {
      const found: string[] = []
      for (let at = source.indexOf(`<${tag}`); at >= 0; at = source.indexOf(`<${tag}`, at + 1)) {
        if (!/[\s>]/.test(source[at + tag.length + 1] ?? '')) continue
        let depth = 0
        let end = at
        while (++end < source.length && !(source[end] === '>' && depth === 0))
          depth += source[end] === '{' ? 1 : source[end] === '}' ? -1 : 0
        found.push(source.slice(at, end + 1))
      }
      return found
    }
    const fights = ['border', 'padding', 'background', 'outline', 'height', 'accent-color']
    let checked = 0
    for (const file of files) {
      const source = read(`./${file.replaceAll('\\', '/')}`)
      const controls = [
        ...tags(source, 'select')
          .filter((el) => !/\s(multiple|size=)/.test(el))
          .map((el) => [el, 'artboard-select'] as const),
        ...tags(source, 'input').flatMap((el) => {
          const type = /\stype="(number|range)"/.exec(el)?.[1]
          return type
            ? [[el, type === 'number' ? 'artboard-number' : 'artboard-range'] as const]
            : []
        }),
      ]
      for (const [el, shared] of controls) {
        checked++
        const classes = /\sclass="([^"]*)"/.exec(el)?.[1]?.split(/\s+/) ?? []
        expect(classes, `${file}: ${el}`).toContain(shared)
        for (const own of classes.filter((c) => /^[\w-]+$/.test(c) && !c.startsWith('artboard-')))
          for (const selector of [`.${own} {`, `.${own}:focus {`, `.${own}:focus-visible {`]) {
            const open = source.indexOf(`  ${selector}`)
            if (open < 0) continue
            const rule = source.slice(open, source.indexOf('}', open))
            for (const prop of fights)
              expect(rule, `${file} ${selector} ${prop}`).not.toMatch(
                new RegExp(`\\n\\s*${prop}[\\w-]*:`),
              )
          }
      }
    }
    expect(checked).toBeGreaterThan(40)
  })
})
