// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8')

const SHEETS = ['reset.css', 'theme.css', 'editor.css']

describe('the artboard stylesheet', () => {
  it('gathers the reset, the theme and the editor styles', () => {
    const imports: string[] = []
    postcss.parse(read('styles.css')).walkAtRules('import', (at) => {
      imports.push(at.params.replace(/['"]/g, '').replace('./', ''))
    })
    expect(imports).toEqual(SHEETS)
  })

  it.each(SHEETS)('%s styles nothing outside .gladoffice-artboard', (name) => {
    const root = postcss.parse(read(name))
    const outside: string[] = []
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
})
