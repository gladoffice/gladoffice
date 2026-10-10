// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi, beforeAll } from 'vitest'
import { flushSync, tick } from 'svelte'
import { closeHistory } from '@tiptap/pm/history'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { beginForeignPaste, takePastePayload } from '@gladoffice/docs-core/editor/paste-options'
import { mockClipboard } from './helpers/clipboard'
import {
  act,
  nativeRoot,
  nativeRootEnvironment,
  preloadNativeRoot,
  NATIVE_ROOT_PRELOAD_MS,
} from './helpers/native-test-ui'
beforeAll(preloadNativeRoot, NATIVE_ROOT_PRELOAD_MS)

vi.mock('react', () => {
  throw new Error('Native clipboard acceptance must not load React')
})
beforeEach(nativeRootEnvironment)
afterEach(() => {
  beginForeignPaste('')
  takePastePayload()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function button(root: ParentNode, key: StringKey) {
  const label = translate('en', key)
  const result = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (node) => node.getAttribute('aria-label') === label || node.textContent?.trim() === label,
  )
  expect(result, `Missing ${key}`).toBeDefined()
  return result!
}

it('Docs native Paste Special keeps paste options through text and source reapply with undo', async () => {
  const view = await nativeRoot()
  const editor = view.controller.editor
  const read = vi.fn(async () => ({
    html: '<p><strong><span style="font-family: Arial">Captured clipboard</span></strong></p>',
    text: 'Captured clipboard',
    image: null,
  }))
  mockClipboard(read)
  // The text clipboard contains no file items for the root's image-paste lane.
  Object.defineProperty(DataTransfer.prototype, 'items', { get: () => [] })
  // jsdom has no layout; only chip coordinates are supplied, not editor commands.
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({
    left: 10,
    right: 20,
    top: 20,
    bottom: 40,
  })
  act(() => {
    editor.commands.insertContent('Original clipboard target')
    editor.commands.selectAll()
    editor.view.dispatch(closeHistory(editor.state.tr))
  })
  const original = editor.getJSON()
  act(() =>
    view.container.querySelector<HTMLButtonElement>('[data-testid="ribbon-paste-menu"]')!.click(),
  )
  act(() => button(view.container, 'ribbonPasteSpecial').click())
  await vi.waitFor(() => expect(document.querySelector('input[value="html"]')).not.toBeNull())
  const dialog = document.querySelector<HTMLElement>('.paste-special-dialog')!
  expect(dialog.querySelector<HTMLInputElement>('input[value="html"]')!.checked).toBe(true)
  act(() => button(dialog, 'ribbonOk').click())
  await tick()
  flushSync()
  expect(document.querySelector('.paste-special-dialog')).toBeNull()
  expect(editor.getText()).toBe('Captured clipboard')
  expect(editor.getHTML()).toContain('<strong>')
  const source = editor.getJSON()
  const chip = () => view.container.querySelector<HTMLElement>('[data-testid="paste-options-chip"]')
  expect(chip(), 'The native root must retain the chip after the paste transaction').not.toBeNull()
  read.mockRejectedValue(new Error('Reapplying must use the captured clipboard'))

  async function choose(key: StringKey) {
    expect(chip()).not.toBeNull()
    act(() => button(chip()!, 'appPasteOptions').click())
    act(() => button(chip()!, key).click())
    await tick()
    flushSync()
    expect(editor.getText()).toBe('Captured clipboard')
    expect(chip(), 'Reapplying must retain the same paste session').not.toBeNull()
  }
  await choose('appPasteTextOnly')
  expect(editor.getHTML()).not.toContain('<strong>')
  const text = editor.getJSON()
  await choose('appPasteKeepSource')
  expect(editor.getJSON()).toEqual(source)
  expect(read).toHaveBeenCalledOnce()

  for (const expected of [text, source, original]) {
    const undo = button(view.container, 'appUndo')
    expect(undo.disabled).toBe(false)
    act(() => undo.click())
    await tick()
    expect(editor.getJSON()).toEqual(expected)
    expect(chip()).toBeNull()
  }
})
