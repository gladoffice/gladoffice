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
      'Claude Opus 5.5 xhigh',
      'Claude Fable 5.1 max',
      'Kimi K3 max',
      'DeepSeek V4 Pro max',
      'Grok 4.6 high',
      'GPT 6 Astra unknown',
    ])
      expect(authorProblem(author), author).toBeNull()
  })

  it('names the authoring model for every template, the video production line included', () => {
    expect(authorProblem('GladOffice')).not.toBeNull()
    expect(authorProblem('Claude Opus 5.5 medium')).toBeNull()
    expect(authorProblem('GPT 6.2 Astra xhigh')).toBeNull()
  })

  it('names a Claude model in full, with its effort', () => {
    for (const author of ['Claude Fable 5.2 medium', 'Claude Sonnet 5.5 high'])
      expect(authorProblem(author), author).toBeNull()
    for (const author of [
      'Claude Fable 5.2',
      'Fable 5.2 medium',
      'Opus 5.5 xhigh',
      'Claude Opus 5.5 unknown',
      'Claude',
    ])
      expect(authorProblem(author), author).not.toBeNull()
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

  it('rejects the old mark " O"', () => {
    for (const author of [
      'Claude Opus 4.8 max O',
      'GPT 6 Astra max O',
      'Claude Fable 5 xhigh O',
      'O',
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
    const bad = (readTemplates() as unknown as { author: string }[])
      .map((t) => t.author)
      .filter((a) => authorProblem(a))
    expect([...new Set(bad)]).toEqual([])
  }, 120_000) // reads every template in the catalogue: under machine load 30 s is not enough
})
