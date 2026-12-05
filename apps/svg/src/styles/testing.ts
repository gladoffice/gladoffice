// SPDX-License-Identifier: Apache-2.0
// Reading the editor stylesheet in unit tests.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The editor stylesheet (or its tokens, `theme.css`) without comments. */
export function editorCss(name = './global.css'): string {
  // a URL built from a variable, so the bundler leaves it alone
  return readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
}

/** The stylesheet without its at-rule blocks, and the body of each at-rule block. */
export function split(source: string): {
  plain: string
  blocks: { prelude: string; body: string }[]
} {
  let plain = ''
  const blocks: { prelude: string; body: string }[] = []
  let index = 0
  while (index < source.length) {
    const at = source.indexOf('@', index)
    if (at < 0) {
      plain += source.slice(index)
      break
    }
    plain += source.slice(index, at)
    const open = source.indexOf('{', at)
    let depth = 1
    let end = open + 1
    while (depth > 0 && end < source.length) {
      if (source[end] === '{') depth += 1
      else if (source[end] === '}') depth -= 1
      end += 1
    }
    blocks.push({ prelude: source.slice(at, open).trim(), body: source.slice(open + 1, end - 1) })
    index = end
  }
  return { plain, blocks }
}

/** The last value `property` takes in a rule whose selector list holds `selector`. */
export function last(source: string, selector: string, property: string): string | undefined {
  let value: string | undefined
  for (const match of source.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(',').map((one) => one.trim().replace(/\s+/g, ' '))
    if (!selectors.includes(selector)) continue
    for (const declaration of match[2]!.split(';')) {
      const [name, ...rest] = declaration.split(':')
      if (name?.trim() === property) value = rest.join(':').trim()
    }
  }
  return value
}
