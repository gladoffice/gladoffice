// SPDX-License-Identifier: MIT
// One author format, `<model> <effort>` (AUTHORING.md, File & identity), so the gallery's
// model filter lists each model once.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { authorProblem, loadCatalog, validateTemplate } from '../scripts/validate-core.mjs'
import { readTemplates } from '../scripts/build-library.mjs'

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

  it('names the authoring model for every template, the video production line included', () => {
    expect(authorProblem('GladOffice')).not.toBeNull()
    expect(authorProblem('Opus 5.5 medium')).toBeNull()
    expect(authorProblem('GPT 6.2 Astra xhigh')).toBeNull()
  })

  it('accepts Claude Fable 5.2 alone as the author of the Fable video run', () => {
    expect(authorProblem('Claude Fable 5.2')).toBeNull()
    expect(authorProblem('Claude Fable 5.1')).not.toBeNull()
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

  it('accepts the old mark after the effort', () => {
    for (const author of ['Opus 4.8 max O', 'GPT 6 Astra max O', 'Fable 5 xhigh O'])
      expect(authorProblem(author), author).toBeNull()
    for (const author of ['O', 'Opus 4.8 O', 'Opus 4.8 max o', 'Opus 4.8 max O O'])
      expect(authorProblem(author), author).not.toBeNull()
  })

  it('allows the old mark only on templates made before the move', () => {
    const cat = loadCatalog()
    const dir = join(import.meta.dirname, '..', 'templates')
    const file = readdirSync(dir).find((f) => f.endsWith('.json'))!
    const t = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    const check = (created: string, author: string) =>
      validateTemplate({ ...t, created, author }, file, cat).join('\n')
    expect(check('2026-10-08T18:41:59Z', 'Opus 4.8 max O')).not.toMatch(/old mark/)
    // an old template polished by a later model names that model alone (2026-11-25)
    expect(check('2026-10-08T18:41:59Z', 'GPT 6.2 Astra xhigh')).not.toMatch(/old mark/)
    expect(check('2026-10-08T18:42:00Z', 'Opus 5.5 xhigh')).not.toMatch(/old mark/)
    expect(check('2026-10-08T18:42:00Z', 'Opus 5.5 xhigh O')).toMatch(/old mark/)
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
    const bad = (readTemplates() as unknown as { author: string }[])
      .map((t) => t.author)
      .filter((a) => authorProblem(a))
    expect([...new Set(bad)]).toEqual([])
  }, 120_000) // reads every template in the catalogue: under machine load 30 s is not enough
})
