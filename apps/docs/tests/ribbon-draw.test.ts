// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { Editor } from '@tiptap/core'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { mountNativeRibbon, stubRibbonResizeObserver } from './helpers/native-ribbon'

const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function setup(protectedDocument = false) {
  stubRibbonResizeObserver()
  const editor = new Editor({
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  disposers.push(() => editor.destroy())
  const tool = vi.fn()
  const clear = vi.fn()
  const ribbon = mountNativeRibbon(editor, 'en', {
    inkCount: 2,
    isProtected: protectedDocument,
    onInkTool: tool,
    onInkClearAll: clear,
  })
  disposers.push(ribbon.dispose)
  const render = (inkTool: 'select' | 'pen' = 'select') => ribbon.render({ inkTool })
  const button = (key: StringKey) =>
    [...ribbon.container.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === translate('en', key),
    )!
  render()
  flushSync(() => button('ribbonTabDraw').click())
  return { editor, tool, clear, button, render }
}
it.each(['read-only', 'protected'] as const)(
  'Docs Draw refuses ink changes in the %s ribbon',
  (mode) => {
    const ui = setup(mode === 'protected')
    if (mode === 'read-only') {
      ui.editor.setEditable(false)
      ui.render()
    }
    expect(ui.button('ribbonPen').disabled).toBe(true)
    expect(ui.button('ribbonClearAll').disabled).toBe(true)
    flushSync(() => ui.button('ribbonClearAll').click())
    expect(ui.clear).not.toHaveBeenCalled()
  },
)
it('Docs leaving Draw returns to text selection', () => {
  const ui = setup()
  flushSync(() => ui.button('ribbonPen').click())
  expect(ui.tool).toHaveBeenLastCalledWith('pen')
  ui.render('pen')
  ui.tool.mockClear()
  flushSync(() => ui.button('ribbonTabHome').click())
  expect(ui.tool).toHaveBeenLastCalledWith('select')
})
