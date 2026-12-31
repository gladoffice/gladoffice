// SPDX-License-Identifier: Apache-2.0
// The real engine and models (docs/spec/translate-offline.md), when the `translate` pack is there:
// packages/translate/files, or GLADOFFICE_TRANSLATE_DIR.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { translateTexts, type TranslatableText } from '@gladoffice/i18n/translate-texts'
import { describe, expect, it } from 'vitest'
import { deviceTranslator } from '../src/device'
import { nodeTranslator } from '../src/node'

const dir =
  process.env.GLADOFFICE_TRANSLATE_DIR ?? fileURLToPath(new URL('../files/', import.meta.url))

describe.runIf(existsSync(`${dir}/engine.wasm.gz`))('the real engine', () => {
  const device = nodeTranslator(dir)
  const plain = (words: string): TranslatableText => ({
    id: 'a',
    place: 'text',
    text: words,
    runs: [{ text: words }],
  })

  it('English becomes French, the bold words stay bold', async () => {
    const runs = [{ text: 'The ' }, { text: 'net income' }, { text: ' rose in the third quarter.' }]
    const marked = '<1>The </1><2>net income</2><3> rose in the third quarter.</3>'
    const { texts, failed } = await translateTexts([{ ...plain(marked), runs }], {
      lang: 'fr',
      translate: deviceTranslator(device, 'en'),
    })
    expect(failed).toEqual([])
    expect(texts.a).toMatch(/<2>[^<]*(?:résultat|bénéfice|revenu)[^<]*<\/2>/)
    expect(texts.a).toContain('troisième trimestre')
  })

  it('Chinese becomes French by way of English', async () => {
    const { texts } = await translateTexts([plain('公司的季度报告今天发布。')], {
      lang: 'fr',
      translate: deviceTranslator(device, 'zh'),
    })
    expect(texts.a).toMatch(/rapport/i)
  })

  it('an address, a field and a code are there after the translation, or the text is kept', async () => {
    const words =
      'Dear {{name}}, order AB-1234 at https://gladoffice.com/shop or info@gladoffice.com.'
    for (const lang of ['fr', 'de', 'es', 'zh']) {
      const { texts, failed } = await translateTexts([plain(words)], {
        lang,
        translate: deviceTranslator(device, 'en'),
      })
      if (failed.length) continue
      for (const token of [
        '{{name}}',
        'AB-1234',
        'https://gladoffice.com/shop',
        'info@gladoffice.com',
      ])
        expect(texts.a, lang).toContain(token)
    }
  })

  it('says which models are not there', async () => {
    expect(await device.availability(['en-fr'])).toEqual({ state: 'ready' })
    expect(await device.availability(['en-xx'])).toEqual({ state: 'missing' })
  })
})
