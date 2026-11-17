// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the shared focus ring, form controls, File trigger
// and UI font.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const tokens = read('../src/tokens.css')

/** a selector list split at its top-level commas */
function topLevel(list: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(') depth++
    else if (list[i] === ')') depth--
    else if (list[i] === ',' && depth === 0) {
      parts.push(list.slice(start, i))
      start = i + 1
    }
  }
  parts.push(list.slice(start))
  return parts
}

it('the shared focus ring is 2px of the accent, offset 2', () => {
  const layer = tokens.slice(tokens.indexOf('@layer gladoffice-base'))
  const rule = layer.match(/:where\(([^{]*)\):focus-visible\s*\{([^}]*)\}/)
  expect(rule, 'a zero-specificity :focus-visible rule in the base layer').toBeTruthy()
  for (const control of ['button', 'a[href]', 'input', 'select', 'textarea', "[role='tab']"])
    expect(rule![1]).toContain(control)
  expect(rule![2]).toContain('outline: 2px solid var(--accent)')
  expect(rule![2]).toContain('outline-offset: 2px')
  // the shell's own variant is gone
  const shell = read('../../../apps/web/src/styles.css')
  expect(shell).not.toMatch(/button:focus-visible,\s*input:focus-visible/)
})

it('the form controls carry zero specificity and inherit the font', () => {
  const css = read('../src/form-controls.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim())
  expect(selectors.length).toBeGreaterThan(5)
  for (const selector of selectors)
    for (const part of topLevel(selector))
      expect(part.trim(), selector).toMatch(
        /^:where\(\.gladoffice-form\)(\s+:where\(|\s*$|\s*\{|$)/,
      )
  expect(css).toMatch(/font: inherit/)
  expect(css).toMatch(/select:not\(\[multiple\], \[size\]\)\)\s*\{[^}]*appearance: none/)
  expect(css).toContain('::-webkit-inner-spin-button')
  expect(css).toContain('::-webkit-slider-thumb')
  expect(css).toContain('::-moz-range-thumb')
  expect(css).toMatch(/input\[type='radio'\]\)\s*\{[^}]*appearance: none/)
  expect(css).toContain('accent-color: var(--accent)')
  expect(read('../package.json')).toContain('"./form-controls.css": "./src/form-controls.css"')
  // loaded beside the tokens wherever they are, so the stylesheet adds no request
  for (const entry of [
    '../../../apps/web/src/main.ts',
    '../../../apps/docs/src/web/mount.ts',
    '../../../apps/sheets/src/web/index.ts',
    '../../../apps/pdf/src/web/index.ts',
  ])
    expect(read(entry), entry).toMatch(
      /import '@gladoffice\/ui\/tokens\.css';?\n(?:\/\/.*\n)*import '@gladoffice\/ui\/form-controls\.css';?\nimport '@gladoffice\/ui\/menu-select\.css'/,
    )
})

it('the File trigger outranks blanket button rules', () => {
  // a selector wrapped before its `>` reads as one line
  const css = read('../src/file-menu.css').replace(/\n\s*>/g, ' >')
  const doubled =
    '.gladoffice-file-menu.gladoffice-file-menu > .gladoffice-file-menu-trigger.gladoffice-file-menu-trigger'
  expect(css).toContain(`${doubled} {\n  background: var(--file-menu-background);`)
  expect(css).toContain(
    `${doubled}:is(:hover, .open) {\n  background: var(--file-menu-background-hover);`,
  )
  // Image's blanket hover rule leaves the trigger alone, and Image sets its kind colour.
  const image = read('../../image-editor/src/ImageEditor.svelte')
  expect(image).toContain(
    'button:hover:not(:disabled, .gladoffice-file-menu-trigger, .gladoffice-quick-access-button)',
  )
  expect(image).toContain('--accent: var(--kind-image-accent')
})

it('the UI font is one token', () => {
  expect(tokens).toContain('--gs-font-sans: var(--font-ui);')
  expect(read('../src/file-menu.css')).toContain('--file-menu-font: var(--font-ui);')
  expect(read('../../../apps/web/src/styles.css')).toContain('font-family: var(--font-ui);')
  expect(read('../../../apps/web/src/topbar.css')).toContain('font-family: var(--font-ui);')
})
