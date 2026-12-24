// SPDX-License-Identifier: Apache-2.0
// Univer's language detection is left out of the build (editors/spreadsheet.md, First open).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const univer = resolve(
  dirname(createRequire(import.meta.url).resolve('@univerjs/engine-render')),
  '../../..',
)
const source = (name: string) => readFileSync(join(univer, name, 'lib/es/index.js'), 'utf8')
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0

describe('the build leaves out the language detection of Univer', () => {
  it('text layout uses the language only to hyphenate', () => {
    const render = source('engine-render')
    expect(count(render, /\bfranc\(/g)).toBe(1)
    expect(count(render, /languageDetector\.detect\(/g)).toBe(1)
    expect(render).toContain('const lang = languageDetector.detect(content);')
    expect(render).toContain('if (lang !== "unknown" && needHyphen)')
    expect(render).toContain('und: "unknown"')
  })

  it('no text of a workbook turns hyphenation on', () => {
    // only the document Univer makes from an empty snapshot does; every Sheets editor and cell
    // hands over its own
    const turnedOn = readdirSync(univer).flatMap((name) => {
      const es = join(univer, name, 'lib/es')
      if (!existsSync(es)) return []
      return readdirSync(es, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.js'))
        .filter((file) => /autoHyphenation: /.test(readFileSync(join(es, file), 'utf8')))
        .map((file) => `${name}/${file}`)
    })
    expect(turnedOn).toEqual(['core/index.js'])
    expect(count(source('core'), /autoHyphenation: /g)).toBe(1)
    expect(count(source('core'), /getEmptySnapshot\$1\(\)/g)).toBe(1)
    const sheets = resolve(import.meta.dirname, '../../sheets/src')
    for (const file of readdirSync(sheets, { recursive: true, encoding: 'utf8' }))
      if (/\.(?:ts|tsx|svelte)$/.test(file))
        expect(readFileSync(join(sheets, file), 'utf8'), file).not.toContain('autoHyphenation')
  })
})
