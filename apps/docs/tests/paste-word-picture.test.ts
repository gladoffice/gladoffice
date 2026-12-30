// SPDX-License-Identifier: Apache-2.0
// Pasting into the mounted Docs editor (docs/spec/docs-native-clipboard.md, Remote pictures
// and Paste buttons).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import { focusTextboxEditorAt, insertTextboxAt } from '../src/renderer/insert-actions'
import { mockClipboard, picturesLoad } from './helpers/clipboard'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
// as Word copies one picture: a paragraph around its own temporary file, and the bitmap
const WORD =
  '<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=Generator content="Microsoft Word 15"></head>' +
  '<body><!--StartFragment--><p class=MsoNormal><span><img width=200 height=100 ' +
  'src="file:///C:/Users/me/AppData/Local/Temp/msohtmlclip1/01/clip_image002.png"></span>' +
  '<o:p></o:p></p><!--EndFragment--></body></html>'

it.each(['', 'Typed '])('a picture copied from Word pastes on a line with "%s"', async (typed) => {
  picturesLoad()
  const { controller } = await nativeRetirementDocs()
  const { editor } = controller
  if (typed) editor.commands.insertContent(typed)
  const file = new File([PNG], 'image.png', { type: 'image/png' })
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string) => (type === 'text/html' ? WORD : ''),
      types: ['text/html', 'Files'],
      files: [file],
      items: [{ kind: 'file', type: file.type, getAsFile: () => file }],
    },
  })
  editor.view.dom.dispatchEvent(event)
  await vi.waitFor(() => {
    flushSync()
    expect(JSON.stringify(editor.getJSON())).toContain('data:image/png')
  })
})

it('ribbon Paste puts a bitmap in the text box', async () => {
  picturesLoad()
  const { controller, target } = await nativeRetirementDocs()
  const { editor } = controller
  focusTextboxEditorAt(editor, insertTextboxAt(editor)!)
  flushSync()
  const image = new Blob([PNG], { type: 'image/png' })
  mockClipboard(async () => ({ html: '', text: '', image }))
  target.querySelector<HTMLButtonElement>('[data-command="home.paste"]')!.click()
  await vi.waitFor(() =>
    expect(target.querySelector('.doc-textbox-editor img[src^="data:image/png"]')).toBeTruthy(),
  )
})

it('the ribbon’s Paste names the paste keys when the clipboard may not be read', async () => {
  const refused = vi.fn(() => Promise.reject(new DOMException('denied', 'NotAllowedError')))
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { read: refused, readText: refused },
  })
  const said: string[] = []
  const { target } = await nativeRetirementDocs()
  setToastEmitter((toast) => said.push(toast.text))
  target.querySelector<HTMLButtonElement>('[data-command="home.paste"]')!.click()
  await vi.waitFor(() =>
    expect(said).toEqual([expect.stringMatching(/^Press .+ to paste here\.$/)]),
  )
  setToastEmitter(null)
})
