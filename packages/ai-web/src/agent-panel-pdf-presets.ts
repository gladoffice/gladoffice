// SPDX-License-Identifier: Apache-2.0
import { normalizeLang } from '@gladoffice/i18n'
import type { AgentPanelLaunchPreset } from './agent-panel-launch'
import {
  agentPanelPdfPresetEnglish,
  type AgentPanelPdfPresetStrings,
} from './agent-panel-pdf-preset-strings'

const selectionOnly = new Set(['pdf.explain', 'pdf.translate', 'pdf.rewrite', 'pdf.redact'])

/** Only bundled translations may supply labels and prompts; identity and scope stay in code. */
export async function loadPdfAgentPresets(
  rawLanguage: string,
): Promise<readonly AgentPanelLaunchPreset[]> {
  const lang = normalizeLang(rawLanguage)
  const dictionary: AgentPanelPdfPresetStrings =
    lang === 'en'
      ? agentPanelPdfPresetEnglish
      : (
          (await import(`./agent-panel-pdf-preset-locales/${lang}.ts`)) as {
            default: AgentPanelPdfPresetStrings
          }
        ).default
  return Object.freeze(
    Object.keys(agentPanelPdfPresetEnglish).map((key) => {
      const id = key as keyof AgentPanelPdfPresetStrings
      return Object.freeze({
        id,
        label: dictionary[id].label,
        prompt: dictionary[id].prompt,
        requiresSelection: selectionOnly.has(id),
      })
    }),
  )
}

/** Reuse reviewed site terminology; entry labels never come from model or document data. */
export async function loadPdfAgentEntryLabels(rawLanguage: string): Promise<{ ask: string }> {
  const lang = normalizeLang(rawLanguage)
  const dictionary =
    lang === 'en'
      ? (await import('./locales/en')).en
      : ((await import(`./locales/${lang}.ts`)) as { default: { askTitle: string } }).default
  return { ask: dictionary.askTitle }
}
