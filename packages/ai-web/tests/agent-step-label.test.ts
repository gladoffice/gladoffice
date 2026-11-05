// SPDX-License-Identifier: Apache-2.0
// The dock's step rows (docs/spec/ai.md, The dock): an export reads as one, never as a look.
import { expect, it, vi } from 'vitest'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: { get: vi.fn(), set: vi.fn() } } }))
import { agentStepLabel } from '../src/agent-panel'
import { agentPanelEnglish } from '../src/agent-panel-strings'

const t = (key: keyof typeof agentPanelEnglish) => agentPanelEnglish[key]
const row = (name: string, summary = name, isError = false) => ({
  call: { id: 'c', name, input: {} },
  execution: { output: '{}', summary, ...(isError ? { isError: true } : {}) },
})

it('a workspace call that writes a file says so in its step row', () => {
  expect(agentStepLabel(row('document_export'), t, String)).toBe('Wrote a file')
  expect(agentStepLabel(row('document_save_as'), t, String)).toBe('Wrote a file')
  expect(agentStepLabel(row('tabs_list'), t, String)).toBe('Looked at the document')
  expect(agentStepLabel(row('document_export', 'document_export', true), t, String)).toBe('Step failed')
})

it('a review step row is labelled Review', () => {
  expect(agentStepLabel(row('review', ''), t, String)).toBe(agentPanelEnglish.stepReview)
  // running too
  expect(agentStepLabel({ call: { id: 'r', name: 'review', input: {} } }, t, String)).toBe(
    agentPanelEnglish.stepReview,
  )
})
