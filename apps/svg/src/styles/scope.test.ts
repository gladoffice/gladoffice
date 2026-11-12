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
      // the shared File row's own hook (packages/ui/src/file-menu.css) is the one exception
      expect(
        properties.filter((name) => !name!.startsWith('--svg-') && name !== '--file-row-gap'),
      ).toEqual([])
    }
  })

  it('take the accent from the SVG kind colour', () => {
    // docs/spec/svg-editor.md, Look
    expect(themeCss).toContain('--svg-accent: var(--kind-svg-accent,')
    expect(themeCss).toContain('--svg-accent-hover: var(--kind-svg-accent-hover,')
    expect(themeCss).toContain('--svg-on-accent: var(--kind-svg-on-accent,')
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
    const classes = new Set(
      [...globalCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-zA-Z][\w-]*)/g)]
        .map((match) => match[1]!)
        .filter((name) => !/^\d/.test(name)),
    )
    const unused = [...classes].filter(
      (name) => !built.test(name) && !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(code),
    )
    expect(unused).toEqual([])
  })
})
