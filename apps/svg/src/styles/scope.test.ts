// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (name: string) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8')
const globalCss = read('./global.css')
const themeCss = read('./theme.css')

/** A selector list split at its top-level commas only. */
function splitList(list: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < list.length; index += 1) {
    const character = list[index]
    if (character === '(') depth += 1
    else if (character === ')') depth -= 1
    else if (character === ',' && depth === 0) {
      parts.push(list.slice(start, index).trim())
      start = index + 1
    }
  }
  parts.push(list.slice(start).trim())
  return parts
}

/** Every selector of a stylesheet, outside @keyframes. */
function selectors(css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const withoutKeyframes = withoutComments.replace(
    /@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,
    '',
  )
  return [...withoutKeyframes.matchAll(/([^{};]+)\{/g)]
    .map((match) => match[1]!.trim())
    .filter((selector) => !selector.startsWith('@'))
    .flatMap(splitList)
}

describe('editor styles', () => {
  it('stay inside the editor root and never redefine suite tokens', () => {
    expect(selectors(globalCss).length).toBeGreaterThan(500)
    for (const css of [globalCss, themeCss]) {
      expect(selectors(css).filter((selector) => !selector.startsWith('.gladoffice-svg'))).toEqual(
        [],
      )
      const properties = [...css.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)].map((match) => match[1])
      // the exceptions: the shared pieces' own hooks (the File row's gap in
      // packages/ui/src/file-menu.css, the menu bar's kind colour in menu-bar.css, the colour
      // picker core's sizes in HsvPicker.svelte) and the suite's accent, which every editor
      // sets to its kind colour (shell.md, UI consistency)
      const allowed = [
        '--file-row-gap',
        '--hsv-bar',
        '--hsv-pointer',
        '--hsv-radius',
        '--tool-accent',
        '--accent',
        '--accent-dark',
        '--on-accent',
      ]
      expect(
        properties.filter((name) => !name!.startsWith('--svg-') && !allowed.includes(name!)),
      ).toEqual([])
    }
  })

  it('take the accent from the SVG kind colour', () => {
    // docs/spec/svg-editor.md, Look
    expect(themeCss).toContain('--svg-accent: var(--kind-svg-accent,')
    expect(themeCss).toContain('--svg-accent-hover: var(--kind-svg-accent-hover,')
    expect(themeCss).toContain('--svg-on-accent: var(--kind-svg-on-accent,')
    // the suite's accent is the kind colour too: the shared focus ring takes it
    expect(themeCss).toContain('--accent: var(--kind-svg-accent);')
    expect(themeCss).toContain('--accent-dark: var(--kind-svg-accent-hover);')
    expect(themeCss).toContain('--on-accent: var(--kind-svg-on-accent);')
    // the shell's accent appears only as the fallback, and no second amber remains
    expect(globalCss).not.toMatch(/var\(--accent(-dark|-soft)?\)/)
    expect(`${globalCss}${themeCss}`).not.toMatch(/--svg-amber/)
  })

  it('use the suite tokens, not the old alias layer', () => {
    const aliases =
      /--svg-((bg|fg|text)-\d|line|line-2|border|blue|blue-soft|red|green|ui-sans|ui-mono|top-height)(?![\w-])/
    expect(`${globalCss}${themeCss}`).not.toMatch(aliases)
  })

  it('give a disabled control no look of its own', () => {
    // docs/spec/shell.md, Disabled controls: one shared rule in tokens.css
    const disabledRules = [...globalCss.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter(([, selector]) =>
      /:disabled(?!\))|\.is-disabled|aria-disabled/.test(
        selector!.replace(/:not\(:disabled\)/g, ''),
      ),
    )
    expect(disabledRules.map(([rule]) => rule!.trim())).toEqual([])
    // hover paints enabled controls only
    expect(globalCss).not.toMatch(/\bbutton:hover\s*[,{]/)
  })

  it('style only classes the editor uses', () => {
    const sources = import.meta.glob<string>(['../**/*.{svelte,ts}', '!../**/*.test.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    const code = Object.values(sources).join('\n')
    // classes built from a value: is-tool-<tool>, ui-icon-<icon>, is-drop-<place>, is-<tone>
    const built = /^(is-tool-|ui-icon-|is-drop-|is-(info|warning|error)$)/
    // the shared File button and Quick access, which the blanket button rule leaves alone, and
    // the shared unit box, whose unit the fields' own padding must leave room for
    const shared = new Set([
      'gladoffice-file-menu-trigger',
      'gladoffice-quick-access-button',
      'gladoffice-unit-box',
      'gladoffice-unit-box-on',
      'gladoffice-unit',
    ])
    const classes = new Set(
      [...globalCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-zA-Z][\w-]*)/g)]
        .map((match) => match[1]!)
        .filter((name) => !/^\d/.test(name)),
    )
    const unused = [...classes].filter(
      (name) =>
        !built.test(name) &&
        !shared.has(name) &&
        !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(code),
    )
    expect(unused).toEqual([])
  })
})

/** Every rule of a stylesheet in source order: its selectors and declarations. */
function rules(css: string): { selectors: string[]; declarations: [string, string][] }[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...withoutComments.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: splitList(match[1]!.trim()).map((selector) => selector.replace(/\s+/g, ' ')),
    declarations: match[2]!
      .split(';')
      .map((declaration) => declaration.split(/:(.*)/s).map((part) => part.trim()))
      .filter(([name, value]) => name && value)
      .map(([name, value]) => [name!, value!.replace(/\s+/g, ' ')] as [string, string]),
  }))
}

/** The declarations of the rules for `selector` and its states (`:hover`, `.is-open`, ...). */
function declarationsFor(css: string, selector: string, names: string[]): [string, string][] {
  const states = new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([.:\\[].*)?$`)
  return rules(css)
    .filter((rule) =>
      rule.selectors.some((one) => states.test(one) && !one.includes(' ', selector.length)),
    )
    .flatMap((rule) => rule.declarations)
    .filter(([name]) => names.includes(name))
}

describe('the File row', () => {
  // docs/spec/shell.md, The File row: every other button in the row is 28 px tall
  const sizes = [
    'height',
    'min-height',
    'max-height',
    'block-size',
    'min-block-size',
    'max-block-size',
  ]
  // the menu buttons are the shared ones (packages/ui/src/menu-bar.css), 28 px too
  const rowButtons = ['.gladoffice-svg .mode-switch button', '.gladoffice-svg .export-button']

  it.each(rowButtons)('sizes %s to the control height', (selector) => {
    expect(declarationsFor(globalCss, selector, sizes)).toEqual([
      ['height', 'var(--control-height)'],
    ])
  })

  it('wraps the mode switch around its buttons without padding', () => {
    // a padded or fixed-height track would shrink the buttons below 28 px
    expect(
      declarationsFor(globalCss, '.gladoffice-svg .mode-switch', [
        ...sizes,
        'padding',
        'padding-block',
        'padding-top',
        'padding-bottom',
      ]),
    ).toEqual([])
  })

  it('leaves the row geometry to the shared class', () => {
    // packages/ui/src/file-menu.css owns it; no editor overrides it
    const geometry =
      /^(height|min-height|max-height|(min-|max-)?block-size|padding(-block|-top|-bottom)?|margin(-block|-top|-bottom)?|border(-width|-top|-bottom|-block)?(-width)?)$/
    for (const css of [globalCss, themeCss])
      for (const row of ['.gladoffice-svg .menu-bar', '.gladoffice-svg .gladoffice-file-row'])
        expect(
          rules(css)
            .filter((rule) => rule.selectors.includes(row))
            .flatMap((rule) => rule.declarations)
            .filter(([name]) => geometry.test(name)),
          row,
        ).toEqual([])
  })
})
