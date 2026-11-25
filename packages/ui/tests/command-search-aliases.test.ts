// SPDX-License-Identifier: Apache-2.0
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// docs/spec/command-search.md, Search quality: aliases/<editor>/<lang>.ts, keyed by command id.
// Each editor's own test checks that every key is one of its command ids.
const root = join(import.meta.dirname, '../src/command-search/aliases')
// `formats` is every editor's: the "Save as <type>" entries' aliases (English only)
const editors = [
  'artboard',
  'audio',
  'code',
  'docs',
  'formats',
  'image',
  'music',
  'pdf',
  'sheets',
  'svg',
]

it('every alias key is a command id and the alias files have no empty entries', async () => {
  const found = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory())
  // one folder per editor with command search, each with its English file
  for (const folder of found) expect(editors).toContain(folder.name)
  for (const folder of found) {
    const langs = readdirSync(join(root, folder.name)).map((file) => file.replace(/\.ts$/, ''))
    expect(langs).toContain('en')
    for (const lang of langs) {
      const table: Record<string, string> = (await import(join(root, folder.name, `${lang}.ts`)))
        .default
      for (const [id, aliases] of Object.entries(table)) {
        expect(id.trim(), `${folder.name}/${lang}`).toBe(id)
        expect(id).not.toBe('')
        const words = aliases.split(/[,，、;；]/).map((word) => word.trim())
        expect(words.every(Boolean), `${folder.name}/${lang} ${id}: "${aliases}"`).toBe(true)
      }
    }
  }
}, 30_000)
