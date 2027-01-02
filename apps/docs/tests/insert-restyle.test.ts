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

/** every selector, as its steps from the outermost in, each with its siblings */
function* selectors(): Generator<{ rule: string; selector: string; steps: string[] }> {
  for (const file of readdirSync(styles).filter((name) => name.endsWith('.css'))) {
    const css = readFileSync(join(styles, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, list] of css.matchAll(/([^{};]+)\{/g)) {
      if (list.trim().startsWith('@')) continue
      for (const selector of cut(list, /,/)) {
        const steps = cut(selector.replace(/\s*([+~])\s*/g, '$1'), /[\s>]/)
        yield { rule: `${file}: ${selector}`, selector, steps }
      }
    }
  }
}

/** every step that has siblings in it, as its row of compounds */
function* siblingRows(): Generator<{ rule: string; selector: string; row: string[] }> {
  for (const { rule, selector, steps } of selectors())
    for (const step of steps) {
      const row = cut(step, /[+~]/)
      if (row.length > 1) yield { rule, selector, row }
    }
}

it('no sibling rule restyles every paragraph or text run when a block is inserted', () => {
  const broad: string[] = []
  for (const { rule, row } of siblingRows())
    for (let i = 1; i < row.length; i++) if (!named(row[i - 1]) && !named(row[i])) broad.push(rule)
  expect(broad).toEqual([])
})

it('no sibling rule looks into the class attribute: removing any block with a class would try it', () => {
  const broad = [...siblingRows()].filter(({ row }) =>
    row.slice(0, -1).some((compound) => compound.includes('[class')),
  )
  expect(broad.map(({ rule }) => rule)).toEqual([])
})

it('no rule on the inline style of a box restyles every paragraph when the page writes its own', () => {
  const choices = (step: string) => cut(/^:is\((.*)\)$/.exec(step)?.[1] ?? step, /,/)
  const broad = [...selectors()].filter(
    ({ steps }) =>
      steps.slice(0, -1).some((step) => step.includes('[style')) &&
      !choices(steps.at(-1)!).every(named),
  )
  expect(broad.map(({ rule }) => rule)).toEqual([])
})

it('a sibling rule for a rare block is tried only in a document that has one', () => {
  const rare = /doc-vert-block|doc-protected-pageband|wrap-(?:square|tight|through)-/
  const open = [...siblingRows()].filter(
    ({ selector, row }) =>
      row.slice(0, -1).some((compound) => rare.test(compound)) &&
      !/^(?:\[data-(?:vertical-text|page-bands|side-pictures)\]|\.pv-content|\.split-doc)\s/.test(
        selector,
      ),
  )
  expect(open.map(({ rule }) => rule)).toEqual([])
})
