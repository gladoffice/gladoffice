// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { DocSelectionRenderService } from '@univerjs/docs-ui'
import { installEditorFocusGuard } from '../src/web/editor-focus-guard'

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function selectionService() {
  const input = document.body.appendChild(document.createElement('textarea'))
  // The public focus method only needs its input; rendering a canvas is unnecessary.
  const service = Object.create(DocSelectionRenderService.prototype) as DocSelectionRenderService
  Object.defineProperty(service, '_input', { value: input })
  return { service, input }
}

it('Sheets cell focus stays inside the active editor window', () => {
  const { service, input } = selectionService()
  const active = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  cleanup.push(installEditorFocusGuard())
  service.focus()
  expect(document.activeElement).not.toBe(input)
  active.mockReturnValue(true)
  service.focus()
  expect(document.activeElement).toBe(input)
})

it('Sheets disposal restores the original selection focus method', () => {
  const original = DocSelectionRenderService.prototype.focus
  const dispose = installEditorFocusGuard()
  expect(DocSelectionRenderService.prototype.focus).not.toBe(original)
  dispose()
  expect(DocSelectionRenderService.prototype.focus).toBe(original)
})
