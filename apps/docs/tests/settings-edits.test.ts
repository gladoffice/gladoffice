// SPDX-License-Identifier: Apache-2.0
// Data safety (docs/spec/quality.md): the shell copies a tab only after a reported edit,
// so a change outside the body text must be reported each time, not only once.
import { expect, it, vi } from 'vitest'
import { createSettingsEditReporter } from '../src/renderer/settings-edits'

it('every Docs setting change is reported as an edit', () => {
  const report = vi.fn()
  const seen = createSettingsEditReporter(report)
  const doc = {}
  const sections = [{ pageColor: 'FFFFFF' }]
  seen(doc, ['FFFFFF', sections], false)
  // the first change makes the document unsaved
  seen(doc, ['FFEEDD', sections], true)
  expect(report).toHaveBeenCalledExactlyOnceWith('section')
  // later changes while it is already unsaved are edits too
  seen(doc, ['DDEEFF', sections], true)
  seen(doc, ['DDEEFF', [{ pageColor: 'DDEEFF' }]], true)
  expect(report).toHaveBeenCalledTimes(3)
  // the same values again (a re-render, the dirty mark changing) are not
  seen(doc, ['DDEEFF', sections], true)
  report.mockClear()
  seen(doc, ['DDEEFF', sections], true)
  expect(report).not.toHaveBeenCalled()
  // back at the saved values the document is clean, but it did change
  seen(doc, ['FFFFFF', sections], false)
  expect(report).toHaveBeenCalledExactlyOnceWith('section')
})

it('a document opened in place of another is not an edit', () => {
  const report = vi.fn()
  const seen = createSettingsEditReporter(report)
  seen({}, ['FFFFFF'], true)
  seen({}, ['000000'], true)
  // and a change while clean (a save just landed) is not either
  const doc = {}
  seen(doc, ['000000'], false)
  seen(doc, ['111111'], false)
  expect(report).not.toHaveBeenCalled()
})
