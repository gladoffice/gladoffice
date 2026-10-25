// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AUTHORED_PROMPT_LANGS } from '../src/core/i18n'
import { KEYWORD_DIR, checkKeywords, loadKeywords } from '../tools/lib/keywords'

const EN = Array.from({ length: 10 }, (_, i) => `word ${i}`)
let root = ''
afterEach(() => rmSync(root, { recursive: true, force: true }))

function setup(zhStyle: unknown) {
  if (root) rmSync(root, { recursive: true, force: true })
  root = mkdtempSync(join(tmpdir(), 'kw-'))
  mkdirSync(join(root, KEYWORD_DIR), { recursive: true })
  const write = (lang: string, v: unknown) =>
    writeFileSync(join(root, KEYWORD_DIR, `${lang}.json`), JSON.stringify(v))
  write('en', { tags: { 'era-nostalgic': ['retro', 'vintage'] }, styles: { a: EN } })
  for (const lang of AUTHORED_PROMPT_LANGS.filter((l) => l !== 'en'))
    write(lang, {
      tags: { 'era-nostalgic': { tr: ['怀旧', '复古'], extra: [] } },
      styles: { a: lang === 'zh' ? zhStyle : { tr: EN, extra: [] } },
    })
}

const run = () => {
  const errors: string[] = []
  checkKeywords(root, ['a'], ['era-nostalgic'], (w, m) => errors.push(`${w}: ${m}`))
  return errors
}

describe('keywords (B42)', () => {
  it('accepts aligned translations with local extras', () => {
    setup({ tr: EN.map((w) => `词${w.slice(-1)}`), extra: ['土味'] })
    expect(run()).toEqual([])
    expect(loadKeywords('zh', root)?.tags['era-nostalgic']).toEqual({
      tr: ['怀旧', '复古'],
      extra: [],
    })
  })

  it('rejects misaligned tr, duplicates and CJK spacing', () => {
    setup({ tr: [...EN.slice(0, 9), '用 Vitest'], extra: ['word 1'] })
    expect(run().join('\n')).toMatch(/space between CJK/)
    setup({ tr: EN.slice(0, 9), extra: [] })
    expect(run().join('\n')).toMatch(/tr has 9 words, en has 10/)
    setup({ tr: EN, extra: ['WORD 1'] })
    expect(run().join('\n')).toMatch(/duplicate WORD 1/)
  })
})
