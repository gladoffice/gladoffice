// SPDX-License-Identifier: Apache-2.0
import { format, normalizeLang } from '@gladoffice/i18n'
import type { AgentPanelLaunchPreset } from './agent-panel-launch'
import {
  agentPanelSheetsPresetEnglish,
  type AgentPanelSheetsPresetStrings,
} from './agent-panel-sheets-preset-strings'

/** Review > Translate targets, shown in their native names (never localized). */
export const SHEETS_TRANSLATE_LANGUAGES = [
  'English',
  '简体中文',
  '繁體中文',
  '日本語',
  '한국어',
  'Español',
  'Français',
  'Deutsch',
  'Português',
  'Русский',
  'العربية',
] as const

/** Only bundled translations may supply labels and prompts; identity and scope stay in code. */
export async function loadSheetsAgentPresets(
  rawLanguage: string,
): Promise<readonly AgentPanelLaunchPreset[]> {
  const lang = normalizeLang(rawLanguage)
  const dictionary: AgentPanelSheetsPresetStrings =
    lang === 'en'
      ? agentPanelSheetsPresetEnglish
      : (
          (await import(`./agent-panel-sheets-preset-locales/${lang}.ts`)) as {
            default: AgentPanelSheetsPresetStrings
          }
        ).default
  const preset = (id: string, label: string, prompt: string): AgentPanelLaunchPreset =>
    Object.freeze({ id, label, prompt, requiresSelection: false })
  return Object.freeze([
    preset('sheets.check', dictionary['sheets.check'].label, dictionary['sheets.check'].prompt),
    preset(
      'sheets.analyze',
      dictionary['sheets.analyze'].label,
      dictionary['sheets.analyze'].prompt,
    ),
    // The selected range is attached by the editor; the prompt names it as before.
    ...SHEETS_TRANSLATE_LANGUAGES.map((language) =>
      preset(
        `sheets.translate:${language}`,
        language,
        format(dictionary['sheets.translate'].prompt, { language }),
      ),
    ),
  ])
}
