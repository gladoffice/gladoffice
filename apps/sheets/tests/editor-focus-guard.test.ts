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

function menuItem(panelClass?: string): HTMLButtonElement {
  const menu = document.body.appendChild(document.createElement('div'))
  menu.setAttribute('role', 'menu')
  if (panelClass) menu.className = panelClass
  const item = menu.appendChild(document.createElement('button'))
  item.setAttribute('role', 'menuitem')
  item.focus()
  return item
}

it('Sheets cell focus leaves the open File menu its focused item', () => {
  // Univer's late start-up selection sync, a moment after the File menu opened (shell.md)
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  cleanup.push(installEditorFocusGuard())
  const item = menuItem('gladoffice-file-menu-panel')
  service.focus()
  expect(document.activeElement).toBe(item)
  // Univer's own menus (the sheet switcher runs its command before it closes) and any other
  // control are the grid's to take back
  item.parentElement!.remove()
  menuItem()
  service.focus()
  expect(document.activeElement).toBe(input)
  const trigger = document.body.appendChild(document.createElement('button'))
  trigger.focus()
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
