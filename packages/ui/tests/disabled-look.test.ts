// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Disabled controls: one shared rule dims every disabled control.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const css = readFileSync(resolve(root, 'packages/ui/src/tokens.css'), 'utf8')

/** Upstream engine packages (AGENTS.md) and generated files are not ours to sweep. */
const SKIP =
  /^packages\/(?:docx-engine|pptx-engine|pptx-render|pptx-ops|xlsx-gateway|xlsx-wasm|pdf2docx|html2docx|file-parse|font-metrics|zip-gate)\/|^packages\/artboard\/src\/styles\.css$|^apps\/styles-site\//

it('a disabled control is dimmed by one shared rule', () => {
  expect(css).toMatch(/--disabled-opacity: 0\.4;/)
  // outside the cascade layers, so it wins over Tailwind's layered utilities
  const rule =
    /\n(:where\([^{]*\):is\(:disabled, \[aria-disabled='true'\]\)) \{\s*opacity: var\(--disabled-opacity\);/.exec(
      css,
    )
  expect(rule).not.toBeNull()
  for (const selector of [
    'button',
    "[role='button']",
    "[role='menuitem']",
    "[role='tab']",
    'select',
  ])
    expect(rule![1]).toContain(selector)
  const layer = css.indexOf('@layer gladoffice-base {')
  const layerEnd = css.indexOf('\n}\n', layer)
  expect(css.indexOf(rule![1])).toBeGreaterThan(layerEnd)

  // Components keep no disabled opacity of their own: one look everywhere (the artboard
  // restates the token above Tailwind's reset).
  const files = execFileSync(
    'git',
    [
      'ls-files',
      'apps/*.css',
      'apps/*.svelte',
      'apps/*.tsx',
      'packages/*.css',
      'packages/*.svelte',
      'packages/*.tsx',
    ],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\n')
    .filter((file) => file && !SKIP.test(file))
  const own: string[] = []
  for (const file of files) {
    const source = readFileSync(resolve(root, file), 'utf8')
    if (/\b(?:aria-)?disabled:opacity-/.test(source))
      own.push(`${file}: Tailwind disabled:opacity-*`)
    for (const [, selector, body] of source.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      const last = selector!.split(',').map((part) => part.trim())
      if (
        /\bopacity\s*:(?!\s*var\(--disabled-opacity\))/.test(body!) &&
        last.some((part) => /(?::disabled|\[aria-disabled='true'\])$/.test(part))
      )
        own.push(`${file}: ${last.join(', ')}`)
    }
  }
  expect(own).toEqual([])
})
