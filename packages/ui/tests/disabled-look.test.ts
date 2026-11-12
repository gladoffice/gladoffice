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

/** Every tracked stylesheet and component of ours. */
function ownFiles(): string[] {
  return execFileSync(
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
}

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
  const own: string[] = []
  for (const file of ownFiles()) {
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

it('a disabled control shows not-allowed by one shared rule, a busy one wait', () => {
  // `!important` in the first cascade layer: it beats every unlayered and later-layered
  // cursor, whatever its specificity, so no component restates it
  const start = css.indexOf('@layer gladoffice-base {')
  const layer = css.slice(start, css.indexOf('\n}\n', start))
  const notAllowed =
    /\n {2}(:where\([^{]*\):not\(\[aria-busy='true'\]\)) \{\s*cursor: not-allowed !important;/.exec(
      layer,
    )
  expect(notAllowed).not.toBeNull()
  const busy = /\n {2}(:where\([^{]*\)\[aria-busy='true'\]) \{\s*cursor: wait !important;/.exec(
    layer,
  )
  expect(busy).not.toBeNull()
  for (const rule of [notAllowed![1], busy![1]])
    for (const selector of ['button:disabled', "[aria-disabled='true']"])
      expect(rule).toContain(selector)

  // Components keep no disabled cursor of their own, not even not-allowed: a selector whose
  // last part is disabled sets no cursor (one marked busy is not disabled-only).
  const disabledLast =
    /(?::disabled|\[disabled\]|\[aria-disabled=(['"])true\1\])(?::hover|:active|:focus(?:-visible|-within)?)*\)*$/
  const own: string[] = []
  for (const file of ownFiles()) {
    if (file === 'packages/ui/src/tokens.css') continue // the shared rule itself
    const source = readFileSync(resolve(root, file), 'utf8')
    for (const [utility] of source.matchAll(/\b(?:aria-)?disabled:cursor-[\w-]+/g))
      own.push(`${file}: Tailwind ${utility}`)
    for (const [, selector, body] of source.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      const parts = selector!
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(',')
        .map((part) => part.trim())
      const enabledOnly = (part: string) => part.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '')
      if (
        /(?:^|[;\s])cursor\s*:/.test(body!) &&
        parts.some((part) => disabledLast.test(enabledOnly(part)))
      )
        own.push(`${file}: ${parts.join(', ')}`)
    }
  }
  expect(own).toEqual([])
})
