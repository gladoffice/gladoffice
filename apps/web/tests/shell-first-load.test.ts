// SPDX-License-Identifier: Apache-2.0
// What the shell's first JavaScript leaves to a later load (docs/spec/quality.md, Budgets).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { en } from '../src/i18n/en'
import { enLate } from '../src/i18n/en-late'
import { LATE_PACKAGE_FORMATS } from '../src/late-package-formats'
import { PACKAGE_FORMATS } from '../src/package-formats'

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
      'lib/new-link.svelte.ts',
      'late-package-formats.ts',
      'components/Notices.svelte',
      `${platform}/desktop.ts`,
    ])
      expect(first.has(part), part).toBe(true)
    for (const part of [
      'i18n/en-late.ts',
      'package-formats.ts',
      'lib/open-link.ts',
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
    expect(checked).toBeGreaterThan(10)
    expect(wrong).toEqual([])
  })

  it('saving, its questions and the notices need no late English', () => {
    for (const part of [
      'lib/workspace/file-lock.ts',
      'lib/workspace/copy-limit.ts',
      'lib/workspace/close-window.ts',
      'lib/linked-tabs.svelte.ts',
      'versions/actions.ts',
      'git-folder/shell.ts',
      'git-folder/to-folder.ts',
      'import-report.ts',
      'components/CommandPalette.svelte', // one chunk with Dialogs
      'components/Dialogs.svelte',
      'components/VersionHistoryDialog.svelte',
      'components/LinkedChip.svelte',
      'components/FontNotice.svelte',
      'components/FontNoticeDetails.svelte',
      'components/ImportStrip.svelte',
      'components/OpenElsewhereStrip.svelte',
      'components/EditorChoiceStrip.svelte',
      'components/TabMenu.svelte',
      'components/TabPlayback.svelte',
      'components/NewerFileNotice.svelte',
    ])
      expect(staticGraph(join(SRC, part)).has('i18n/en-late.ts'), part).toBe(false)
  })

  it("the command palette, fetched on every visit, leaves the tools' names to its opening", () => {
    const palette = [...staticGraph(join(SRC, 'components/CommandPalette.svelte'))]
    expect(palette).toContain('page-cards.ts')
    expect(palette.filter((file) => file.startsWith('tools/'))).toEqual([])
  })

  it('the first load knows every folder kind that has a codec', async () => {
    expect(Object.keys(LATE_PACKAGE_FORMATS)).toEqual(Object.keys(PACKAGE_FORMATS))
    for (const [type, load] of Object.entries(PACKAGE_FORMATS))
      expect(await LATE_PACKAGE_FORMATS[type]!()).toBe(await load())
  }, 60_000)
})
