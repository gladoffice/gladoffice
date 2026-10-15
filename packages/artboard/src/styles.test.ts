// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ESM build script, no type declarations
import { build, scopeSelector } from '../tools/build-css.mjs'

const css = readFileSync(fileURLToPath(new URL('./styles.css', import.meta.url)), 'utf8')

describe('the artboard stylesheet', () => {
  it('styles nothing outside .gladoffice-artboard', () => {
    const outside: string[] = []
    const root = postcss.parse(css)
    root.walkRules((rule) => {
      if (rule.parent?.type === 'atrule' && /keyframes$/.test((rule.parent as postcss.AtRule).name))
        return
      for (const sel of rule.selectors)
        if (!sel.startsWith('.gladoffice-artboard')) outside.push(sel)
    })
    const globals: string[] = []
    root.walkAtRules((at) => {
      if (['font-face', 'property', 'layer', 'import'].includes(at.name))
        globals.push(`@${at.name}`)
      if (/keyframes$/.test(at.name) && !/^(ab|artboard)-/.test(at.params)) globals.push(at.params)
    })
    expect(outside).toEqual([])
    expect(globals).toEqual([])
  })

  it('maps document-level selectors onto the root class', () => {
    expect(scopeSelector(':root, :host')).toBe('.gladoffice-artboard')
    expect(scopeSelector('html')).toBe('.gladoffice-artboard')
    expect(scopeSelector('.flex')).toBe('.gladoffice-artboard .flex')
    expect(scopeSelector(".gladoffice-artboard[data-theme='dark']")).toBe(
      ".gladoffice-artboard[data-theme='dark']",
    )
  })

  it('is up to date with the components (bun run build:css)', { timeout: 60_000 }, () => {
    expect(build() === css).toBe(true)
  })
})
