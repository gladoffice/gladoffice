// SPDX-License-Identifier: Apache-2.0
// Style prompts load each language's strings on demand (docs/spec/stylepick.md 8.1): the
// output for every language, purpose, kind and option is the one recorded before the split.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { stylePrompt, withExamples, type PromptExample } from '../src/prompt'
import type { FontSource, PromptKind, PromptPurpose } from '../src/prompt/style-prompt'
import { promptData } from '../tools/prompts/data'

const LANGS = ['en', 'zh', 'fr', 'es', 'ja', 'ko', 'de', 'zh-TW'] as const
const OWN = new Set(['en', 'zh', 'fr', 'es', 'ja', 'ko'])
const STYLES = ['memphis', 'ink-wash', 'pixel-8bit', 'prof-record-label']
const PURPOSES: PromptPurpose[] = ['template', 'user', 'ai']
const KINDS: (PromptKind | undefined)[] = [undefined, 'deck', 'poster', 'site', 'doc', 'social', 'card']
const SOURCES: (FontSource | undefined)[] = [undefined, 'gladoffice', 'google', 'download']
const EXAMPLES: PromptExample[] = [
  { kind: 'page', url: 'https://preview0.gladoffice.com/en/website-x.html' },
  { kind: 'picture', url: 'https://img0.gladoffice.com/memphis--still.webp' },
  { kind: 'preview', url: 'https://thumb0.gladoffice.com/poster-y.webp' },
]

describe('style prompt output', () => {
  it('style prompts are unchanged for every language, purpose, kind and option', async () => {
    const hashes: Record<string, string> = {}
    for (const lang of LANGS)
      for (const id of STYLES) {
        const file = { [id]: promptData(id, OWN.has(lang) ? (lang as 'en') : 'en') }
        const hash = createHash('sha256')
        for (const purpose of PURPOSES)
          for (const kind of KINDS)
            for (const plan of [false, true])
              for (const length of ['short', 'full'] as const)
                for (const source of SOURCES)
                  for (const examples of [undefined, EXAMPLES]) {
                    const text = await stylePrompt(file, id, {
                      lang,
                      purpose,
                      ...(kind ? { kind } : {}),
                      plan,
                      length,
                      ...(examples ? { examples } : {}),
                      ...(source ? { fonts: { source, base: 'https://fonts.test/' } } : {}),
                    })
                    hash.update(`${purpose}/${kind}/${plan}/${length}/${source}/${!!examples}\n`)
                    hash.update(text)
                  }
        const plain = await stylePrompt(file, id, { lang, purpose: 'user' })
        hash.update(await withExamples(plain, lang, EXAMPLES))
        hashes[`${lang} ${id}`] = hash.digest('hex').slice(0, 16)
      }
    expect(hashes).toMatchSnapshot()
  })
})
