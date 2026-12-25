// SPDX-License-Identifier: Apache-2.0
// A website template opens clean: the document made from it reads back with no value reset
// (docs/format/glad.md, Resets are named). Every website template is too slow for one unit
// file, so a spread sample plus the ones a trial found.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Template } from '../types'
import { docFromTemplate } from '../utils/factory'
import { newNotes } from './glad-files'
import { readGlad, writeGlad } from './glad-package'

const TEMPLATES = join(__dirname, '../../../templates/templates')
const FOUND = ['website-translation-day-izmir-g33686.json']
const SAMPLE = 40
const PIXEL =
  '"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=="'

function sample(): string[] {
  const all = readdirSync(TEMPLATES)
    .filter((f) => f.startsWith('website-') && f.endsWith('.json'))
    .sort()
  const step = Math.max(1, Math.floor(all.length / SAMPLE))
  return [...new Set([...FOUND, ...all.filter((_, i) => i % step === 0)])]
}

describe('website templates', () => {
  it('a website template reads back with no value_reset', async () => {
    const found: string[] = []
    for (const file of sample()) {
      // the library pictures stand in as one embedded pixel, as `design create` embeds them
      const text = readFileSync(join(TEMPLATES, file), 'utf8').replace(/"asset:[^"]*"/g, PIXEL)
      const t = JSON.parse(text) as Template
      const notes = newNotes()
      await readGlad(await writeGlad(docFromTemplate(t), undefined, notes), notes)
      found.push(...(notes.resets ?? []).map((r) => `${file}: ${r}`))
    }
    expect(found).toEqual([])
  }, 120_000)
})
