// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { format, LANGS } from '@gladoffice/i18n'
import { loadDocsAgentPresets } from '../src/ai/agent-presets'
import { TRANSLATE_LANGS } from '../src/ai/translate-langs'
import { translate } from '../src/i18n/locale'

describe('Docs dock presets', () => {
  it('Docs presets load the old prompts in every language and refuse unknown languages', async () => {
    const english = await loadDocsAgentPresets('en')
    const ids = english.map((preset) => preset.id)
    expect(ids).toEqual(
      expect.arrayContaining([
        'docs.summarize',
        'docs.polish',
        'docs.tidy',
        'docs.proofread',
        'docs.proofread-selection',
        'docs.comments',
        'docs.revisions',
        'docs.synonyms',
        'docs.translate:fr',
        'docs.translate-selection:zh-TW',
        'docs.translate-replace:vi',
      ]),
    )
    expect(ids).toHaveLength(8 + 3 * TRANSLATE_LANGS.length)
    expect(ids.some((id) => id.endsWith(':xx'))).toBe(false)
    for (const lang of LANGS) {
      const presets = await loadDocsAgentPresets(lang)
      expect(presets.map((preset) => preset.id)).toEqual(ids)
      const byId = (id: string) => presets.find((preset) => preset.id === id)!
      const t = (key: Parameters<typeof translate>[1], params?: Record<string, string>) =>
        translate(lang, key, params)
      expect(byId('docs.summarize')).toMatchObject({
        label: t('aiSummarizeBtn'),
        prompt: t('aiSummarizePrompt'),
        requiresSelection: false,
      })
      // the dock's chips: Summarize, Polish and Format (Tidy) send the whole document
      for (const [id, label, prompt] of [
        ['docs.polish', 'aiPolishBtn', 'aiPolishPrompt'],
        ['docs.tidy', 'aiTidyBtn', 'aiTidyPrompt'],
      ] as const)
        expect(byId(id)).toMatchObject({
          label: t(label),
          prompt: t(prompt),
          requiresSelection: false,
        })
      expect(byId('docs.proofread').prompt).toBe(t('ribbonEditorPrompt'))
      expect(byId('docs.comments').prompt).toBe(t('ribbonAiCommentsPrompt'))
      expect(byId('docs.revisions').prompt).toBe(t('ribbonAiRevisionsPrompt'))
      expect(byId('docs.tidy').prompt).toBe(t('aiTidyPrompt'))
      expect(byId('docs.translate:fr').prompt).toBe(
        t('ribbonTranslatePrompt', { lang: t('ribbonLangFrench') }),
      )
      expect(byId('docs.translate-selection:ja')).toMatchObject({
        prompt: t('ribbonTranslateSelectionPrompt', { lang: t('ribbonLangJapanese') }),
        requiresSelection: true,
      })
      // The context menu variants embed the selection, which the launcher fills in.
      expect(byId('docs.translate-replace:de')).toMatchObject({
        prompt: format(t('appTranslateSelectionPrompt', { lang: t('appLangGerman') }), {
          text: '{text}',
        }),
        requiresSelection: true,
        selectionText: true,
      })
      expect(byId('docs.synonyms')).toMatchObject({ requiresSelection: true, selectionText: true })
      expect(byId('docs.synonyms').prompt).toContain('{text}')
    }
    expect((await loadDocsAgentPresets('../../etc')).map((preset) => preset.prompt)).toEqual(
      english.map((preset) => preset.prompt),
    )
  })
})
