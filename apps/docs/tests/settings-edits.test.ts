// SPDX-License-Identifier: Apache-2.0
// One save contract (docs/spec/agent-rpc.md) and Data safety (docs/spec/quality.md): every
// change outside the body text is a change, each time, a change back to the saved value too.
import { expect, it, vi } from 'vitest'
import { createSettingsEditReporter } from '../src/renderer/settings-edits'

it('every Docs setting change is reported as an edit', () => {
  const report = vi.fn()
  const seen = createSettingsEditReporter(report)
  const doc = {}
  const sections = [{ pageColor: 'FFFFFF' }]
  seen(doc, ['FFFFFF', sections])
  seen(doc, ['FFEEDD', sections])
  expect(report).toHaveBeenCalledTimes(1)
  seen(doc, ['DDEEFF', sections])
  seen(doc, ['DDEEFF', [{ pageColor: 'DDEEFF' }]])
  expect(report).toHaveBeenCalledTimes(3)
  // back to the values the file was saved with (Codex r11 P1.2): a change all the same
  seen(doc, ['FFFFFF', sections])
  expect(report).toHaveBeenCalledTimes(4)
  // the same values again (a re-render) are not
  report.mockClear()
  seen(doc, ['FFFFFF', sections])
  expect(report).not.toHaveBeenCalled()
})

it('a document opened in place of another is not an edit', () => {
  const report = vi.fn()
  const seen = createSettingsEditReporter(report)
  seen({}, ['FFFFFF'])
  seen({}, ['000000'])
  expect(report).not.toHaveBeenCalled()
})
