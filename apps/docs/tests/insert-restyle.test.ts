// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-document-runtime.md, Long documents: what Chromium restyles when a block comes in.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const styles = join(dirname(fileURLToPath(import.meta.url)), '../src/renderer')

/** `text` cut at the characters of `at` that stand outside brackets */
function cut(text: string, at: RegExp): string[] {
  const parts = ['']
  let depth = 0
  for (const char of text) {
    if ('(['.includes(char)) depth++
    if (')]'.includes(char)) depth--
    if (depth === 0 && at.test(char)) parts.push('')
    else parts[parts.length - 1] += char
  }
  return parts.map((part) => part.trim()).filter(Boolean)
}

/** a tag name alone, or a choice of tag names: no class, id or attribute the browser can look up */
const named = (compound: string) =>
  /[.#[]/.test(compound.replace(/:not\([^)]*\)/g, '')) &&
  !/:is\((?:[^.#[()]*,)*[^.#[(),]*\)/.test(compound)

it('no sibling rule restyles every paragraph or text run when a block is inserted', () => {
  const broad: string[] = []
  for (const file of readdirSync(styles).filter((name) => name.endsWith('.css'))) {
    const css = readFileSync(join(styles, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, list] of css.matchAll(/([^{};]+)\{/g)) {
      if (list.trim().startsWith('@')) continue
      for (const selector of cut(list, /,/)) {
        const steps = cut(selector.replace(/\s*([+~])\s*/g, '$1'), /[\s>]/)
        for (const step of steps) {
          const row = cut(step, /[+~]/)
          for (let i = 1; i < row.length; i++)
            if (!named(row[i - 1]) && !named(row[i])) broad.push(`${file}: ${selector}`)
        }
      }
    }
  }
  expect(broad).toEqual([])
})
