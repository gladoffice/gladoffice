// SPDX-License-Identifier: Apache-2.0
import { readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import {
  loadSheetsAgentPresets,
  SHEETS_TRANSLATE_LANGUAGES,
} from '../src/agent-panel-sheets-presets'
import { agentPanelSheetsPresetEnglish } from '../src/agent-panel-sheets-preset-strings'

it('Sheets presets keep the old prompts in every language', async () => {
  expect(
    readdirSync(new URL('../src/agent-panel-sheets-preset-locales', import.meta.url)).sort(),
  ).toEqual(
    LANGS.filter((lang) => lang !== 'en')
      .map((lang) => `${lang}.ts`)
      .sort(),
  )
  const english = await loadSheetsAgentPresets('en')
  const ids = english.map((preset) => preset.id)
  expect(ids).toEqual([
    'sheets.check',
    'sheets.analyze',
    ...SHEETS_TRANSLATE_LANGUAGES.map((language) => `sheets.translate:${language}`),
  ])
  expect(english[0].prompt).toBe(agentPanelSheetsPresetEnglish['sheets.check'].prompt)
  expect(english.find((preset) => preset.id === 'sheets.translate:Deutsch')?.prompt).toBe(
    'Translate the text in the selected range into Deutsch and write the translations back to the same cells.',
  )
  for (const lang of LANGS) {
    const presets = await loadSheetsAgentPresets(lang)
    expect(presets.map((preset) => preset.id)).toEqual(ids)
    for (const preset of presets) {
      expect(preset.prompt.trim()).not.toBe('')
      expect(preset.prompt).not.toContain('{language}')
      expect(preset.requiresSelection).toBe(false)
    }
  }
  const chinese = await loadSheetsAgentPresets('zh')
  expect(chinese[1].prompt).toBe('分析这个表格的数据,总结关键发现、趋势和异常')
  expect((await loadSheetsAgentPresets('../x')).map((preset) => preset.prompt)).toEqual(
    english.map((preset) => preset.prompt),
  )
}, 30_000)
