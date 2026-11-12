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
      expect(properties.filter((name) => !name!.startsWith('--svg-'))).toEqual([])
    }
  })
})
