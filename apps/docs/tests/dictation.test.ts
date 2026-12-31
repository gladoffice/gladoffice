// SPDX-License-Identifier: Apache-2.0
// Home › Dictate (docs/spec/stt.md, 9): the speech modules are stand-ins, no microphone opens.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createFront } from '@gladoffice/platform/front'
import { insertSpoken } from '../src/renderer/dictation-run'
import { dictation } from '../src/renderer/dictation.svelte'

interface Heard {
  onProgress: (share: number | null) => void
  onText: (text: string, spaced: boolean) => void
  signal: AbortSignal
}
const { openTranscribeDialog, dictate } = vi.hoisted(() => ({
  openTranscribeDialog: vi.fn(),
  dictate: vi.fn<(heard: Heard) => Promise<void>>(),
}))
vi.mock('@gladoffice/tts-ui/transcribe', () => ({ openTranscribeDialog }))
vi.mock('@gladoffice/tts-ui/dictation', () => ({ dictate }))

let editor: Editor
const paragraph = (text: string) => ({ type: 'docParagraph', content: [{ type: 'text', text }] })
const host = () => ({ lang: 'en', target: () => editor, onAlert: vi.fn(), onError: vi.fn() })

beforeEach(() => {
  localStorage.clear()
  openTranscribeDialog
    .mockReset()
    .mockResolvedValue({ model: 'base', language: 'de', traditional: false, chosen: 'de' })
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: { type: 'doc', content: [paragraph('One two')] },
  })
})
afterEach(() => {
  if (!editor.isDestroyed) editor.destroy()
  document.body.replaceChildren()
})

/** a dictation that goes on until it is stopped */
async function running() {
  let heard!: Heard
  dictate.mockReset().mockImplementation((options) => {
    heard = options
    return new Promise((resolve) => options.signal.addEventListener('abort', () => resolve()))
  })
  const h = host()
  const done = dictation.start(h, document.body)
  await vi.waitFor(() => expect(dictate).toHaveBeenCalled())
  return { h, heard, done }
}

it('dictated text goes in after the caret with its space, each phrase one undo step', () => {
  editor.commands.setTextSelection(4)
  insertSpoken(editor, 'and a half', true)
  expect(editor.getText()).toBe('One and a half two')
  insertSpoken(editor, 'more', true)
  expect(editor.getText()).toBe('One and a half more two')
  editor.commands.undo()
  expect(editor.getText()).toBe('One and a half two')
  editor.commands.undo()
  expect(editor.getText()).toBe('One two')
})

it('dictated text never replaces a selection, and has no space where none belongs', () => {
  editor.commands.setTextSelection({ from: 1, to: 4 })
  insertSpoken(editor, '一', false)
  expect(editor.getText()).toBe('One一 two')
  // all selected stays: the caret goes behind it
  editor.commands.selectAll()
  insertSpoken(editor, 'three', true)
  insertSpoken(editor, 'four', true)
  expect(editor.getText()).toBe('One一 two three four')
  editor.commands.setTextSelection(1)
  insertSpoken(editor, 'So', true)
  expect(editor.getText()).toBe('SoOne一 two three four')
})

it('Dictate shows its state, keeps the language chosen, and ends with Stop', async () => {
  const { h, heard, done } = await running()
  expect(dictation.on).toBe(true)
  expect(dictate.mock.calls[0]![0]).toMatchObject({ request: { model: 'base', language: 'de' } })
  heard.onProgress(0.254)
  expect(h.onAlert).toHaveBeenLastCalledWith(expect.stringContaining('25'))
  heard.onProgress(null)
  expect(h.onAlert).toHaveBeenLastCalledWith('Listening…')
  dictation.stop()
  await done
  expect(dictation.on).toBe(false)
  expect(h.onAlert).toHaveBeenLastCalledWith('')
  expect(h.onError).not.toHaveBeenCalled()

  openTranscribeDialog.mockResolvedValue(null)
  await dictation.start(h, document.body)
  expect(openTranscribeDialog).toHaveBeenLastCalledWith(expect.objectContaining({ language: 'de' }))
  expect(dictate).toHaveBeenCalledTimes(1)
})

it('what is heard after the document was closed or locked goes nowhere', async () => {
  const { heard, done } = await running()
  editor.setEditable(false)
  heard.onText('locked', true)
  editor.setEditable(true)
  dictation.drop()
  heard.onText('closed', true)
  await done
  expect(editor.getText()).toBe('One two')
})

it('Dictate ends when its tab goes behind, and the last words still come', async () => {
  const { signal, set } = createFront(true)
  const unwatch = dictation.stopBehind(signal)
  const { heard, done } = await running()
  set(false)
  expect(heard.signal.aborted).toBe(true)
  heard.onText('and three', true)
  await done
  expect(editor.getText()).toContain('and three')
  unwatch()
})

it('a microphone that is blocked says so', async () => {
  dictate.mockReset().mockRejectedValue(new DOMException('no', 'NotAllowedError'))
  const h = host()
  await dictation.start(h, document.body)
  expect(h.onError.mock.calls[0]![0].message).toMatch(/microphone/i)
  expect(dictation.on).toBe(false)
})
