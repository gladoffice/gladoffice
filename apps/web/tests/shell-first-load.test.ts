// SPDX-License-Identifier: Apache-2.0
// What the shell's first JavaScript leaves to a later load (docs/spec/quality.md, Budgets).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { en } from '../src/i18n/en'
import { enLate } from '../src/i18n/en-late'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src')
const PLATFORM = resolve(SRC, '../../../packages/platform/src')

/** The files `entry` and what it imports load at once; the platform's own, by their names. */
function staticGraph(entry: string): Set<string> {
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(
      /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
    )) {
      const own = /^@gladoffice\/platform(?:\/(.+))?$/.exec(spec!)
      const base = own ? join(PLATFORM, own[1] ?? 'index') : resolve(dirname(file), spec!)
      const found = ['', '.ts', '.svelte.ts'].find(
        (end) => existsSync(base + end) && statSync(base + end).isFile(),
      )
      if (found !== undefined && /\.(?:ts|svelte)$/.test(base + found)) visit(base + found)
    }
  }
  visit(entry)
  return new Set([...seen].map((file) => relative(SRC, file).replaceAll('\\', '/')))
}

describe('first load of the shell', () => {
  const first = staticGraph(join(SRC, 'main.ts'))
  const platform = '../../../packages/platform/src'

  it('holds saving and the notices, and no part that loads later', () => {
    for (const part of [
      'lib/workspace/save.ts',
      'lib/error-message.ts',
      'components/Notices.svelte',
      `${platform}/desktop.ts`,
    ])
      expect(first.has(part), part).toBe(true)
    for (const part of [
      'i18n/en-late.ts',
      'package-formats.ts',
      `${platform}/desktop-network.ts`,
    ]) {
      expect(existsSync(join(SRC, part)), part).toBe(true)
      expect(first.has(part), part).toBe(false)
    }
  })

  it('a part that says late English imports it, and no first part says any', () => {
    // en-late.ts has added its words to `en` by now: the source says which are its own
    const source = readFileSync(join(SRC, 'i18n/en.ts'), 'utf8')
    expect(Object.keys(en).length).toBeGreaterThan(Object.keys(enLate).length)
    expect(Object.keys(enLate).filter((key) => source.includes(`\n  ${key}:`))).toEqual([])
    const late = Object.keys(enLate)
    const wrong: string[] = []
    let checked = 0
    for (const file of readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
      const path = file.replaceAll('\\', '/')
      if (!/\.(?:ts|svelte)$/.test(path) || /(?:^|\/)(?:i18n|locales|vendor)\//.test(path)) continue
      const source = readFileSync(join(SRC, path), 'utf8')
      const says =
        [...source.matchAll(/['"`](\w+)['"`]/g)].some(([, key]) => Object.hasOwn(enLate, key!)) ||
        [...source.matchAll(/`(\w+_)\$\{/g)].some(([, start]) =>
          late.some((key) => key.startsWith(start!)),
        )
      if (!says) continue
      checked++
      if (first.has(path) || !/^\s*import .*'[./]+\/i18n\/en-late'$/m.test(source)) wrong.push(path)
    }
    expect(checked).toBeGreaterThan(20)
    expect(wrong).toEqual([])
  })

  it('the lock code’s chunk and the notice of a newer file need no late English', () => {
    for (const part of [
      'lib/workspace/file-lock.ts',
      'lib/workspace/copy-limit.ts',
      'import-report.ts',
      'components/ImportStrip.svelte',
      'components/OpenElsewhereStrip.svelte',
      'components/EditorChoiceStrip.svelte',
      'components/TabMenu.svelte',
      'components/TabPlayback.svelte',
      'components/NewerFileNotice.svelte',
    ])
      expect(staticGraph(join(SRC, part)).has('i18n/en-late.ts'), part).toBe(false)
  })

  it('the palette, the shell’s questions and the folder formats load right after the first paint', () => {
    const main = readFileSync(join(SRC, 'main.ts'), 'utf8')
    const afterPaint = main.slice(main.indexOf('setTimeout(() => {'), main.indexOf('}, 500)'))
    // one chunk of the three (shared-helpers.test.ts), which brings the late English
    expect(afterPaint).toContain("import('./components/CommandPalette.svelte')")
    expect(staticGraph(join(SRC, 'components/CommandPalette.svelte')).has('i18n/en-late.ts')).toBe(
      true,
    )
  })
})
