// SPDX-License-Identifier: MIT
// One author format, `<model> <effort>` (AUTHORING.md, File & identity), so the gallery's
// model filter lists each model once.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { authorProblem, loadCatalog, validateTemplate } from '../scripts/validate-core.mjs'

describe('template author format', () => {
  it('accepts a model and its effort', () => {
    for (const author of [
      'GPT 6 Astra xhigh',
      'GPT 6.1 Sol max',
      'GPT 5.6 Sol max',
      'Opus 5.5 xhigh',
      'Fable 5.1 max',
      'Kimi K3 max',
      'DeepSeek V4 Pro max',
      'Grok 4.6 high',
      'Opus 5.5 unknown',
    ])
      expect(authorProblem(author), author).toBeNull()
  })

  it('rejects punctuation, lower-case or hyphenated GPT names, notes and a missing effort', () => {
    for (const author of [
      'GPT-6 Astra xhigh',
      'gpt-6-astra xhigh',
      'GPT 6 astra xhigh',
      'GPT-6.1 Sol, max',
      'GPT 6 Astra (xhigh)',
      'GPT 6 Astra; copy reviewed by GPT 6.1 Sol',
      'GPT 6 Astra xhigh (configured)',
      'Opus 5.5',
      'Opus  5.5 max',
      'xhigh',
    ])
      expect(authorProblem(author), author).not.toBeNull()
  })

  it('is enforced by the validator', () => {
    const cat = loadCatalog()
    const dir = join(import.meta.dirname, '..', 'templates')
    const file = readdirSync(dir).find((f) => f.endsWith('.json'))!
    const t = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    expect(validateTemplate({ ...t, author: 'GPT-6 Astra' }, file, cat).join('\n')).toMatch(
      /author "GPT-6 Astra"/,
    )
  })

  it('holds for every template in the catalogue', () => {
    const dir = join(import.meta.dirname, '..', 'templates')
    const bad = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')).author as string)
      .filter((a) => authorProblem(a))
    expect([...new Set(bad)]).toEqual([])
  })
})
