// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { loadPdfAgentPresets } from '../src/agent-panel-pdf-presets'
import { agentPanelPdfPresetEnglish } from '../src/agent-panel-pdf-preset-strings'

it.each(LANGS)(
  'loads all trusted PDF presets for %s without changing IDs or selection scope',
  async (lang) => {
    const presets = await loadPdfAgentPresets(lang)
    expect(presets.map((preset) => preset.id)).toEqual(Object.keys(agentPanelPdfPresetEnglish))
    expect(presets.filter((preset) => preset.requiresSelection).map((preset) => preset.id)).toEqual(
      ['pdf.explain', 'pdf.translate', 'pdf.rewrite', 'pdf.redact'],
    )
    expect(presets.every((preset) => preset.label.length > 0 && preset.prompt.length > 0)).toBe(
      true,
    )
  },
)

it('normalizes unknown input to English and never imports an arbitrary path', async () => {
  const presets = await loadPdfAgentPresets('../../untrusted')
  expect(presets[0]).toMatchObject({
    id: 'pdf.summarize',
    ...agentPanelPdfPresetEnglish['pdf.summarize'],
  })
})

it.each(LANGS)('loads the existing Ask AI entry label for %s', async (lang) => {
  const { loadPdfAgentEntryLabels } = await import('../src/agent-panel-pdf-presets')
  const module = await import(`../src/locales/${lang}.ts`)
  const existing = lang === 'en' ? module.en : module.default
  expect(await loadPdfAgentEntryLabels(lang)).toEqual({ ask: existing.askTitle })
})
