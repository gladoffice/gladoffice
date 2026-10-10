// SPDX-License-Identifier: Apache-2.0
import {
  agentPanelPdfPresetEnglish,
  type AgentPanelPdfPresetStrings,
} from '../src/agent-panel-pdf-preset-strings'

const valid: AgentPanelPdfPresetStrings = agentPanelPdfPresetEnglish
void valid

// @ts-expect-error Every stable PDF preset ID is required.
const missing: AgentPanelPdfPresetStrings = {}
void missing

const extra = {
  ...agentPanelPdfPresetEnglish,
  // @ts-expect-error Unknown preset IDs are rejected.
  'pdf.unknown': { label: 'Unknown', prompt: 'Unknown' },
} satisfies AgentPanelPdfPresetStrings
void extra

// @ts-expect-error Labels and composer prompts must both be strings.
const invalid: AgentPanelPdfPresetStrings['pdf.summarize'] = { label: 'Summary', prompt: 1 }
void invalid

// @ts-expect-error A label alone is not a complete preset pair.
const incomplete: AgentPanelPdfPresetStrings['pdf.summarize'] = { label: 'Summary' }
void incomplete

const extraField = {
  label: 'Summary',
  prompt: 'Summarize',
  // @ts-expect-error A preset pair has only label and prompt fields.
  capability: 'read',
} satisfies AgentPanelPdfPresetStrings['pdf.summarize']
void extraField
