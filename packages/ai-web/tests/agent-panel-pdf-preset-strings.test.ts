// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { agentPanelPdfPresetEnglish } from '../src/agent-panel-pdf-preset-strings'
it('defines nine stable PDF preset label and prompt pairs', () => {
  expect(Object.keys(agentPanelPdfPresetEnglish)).toEqual([
    'pdf.summarize',
    'pdf.key-points',
    'pdf.review-summary',
    'pdf.process-notes',
    'pdf.fill-form',
    'pdf.explain',
    'pdf.translate',
    'pdf.rewrite',
    'pdf.redact',
  ])
  for (const value of Object.values(agentPanelPdfPresetEnglish)) {
    expect(Object.keys(value)).toEqual(['label', 'prompt'])
    expect(value.label.trim()).not.toBe('')
    expect(value.prompt.trim()).not.toBe('')
  }
})
