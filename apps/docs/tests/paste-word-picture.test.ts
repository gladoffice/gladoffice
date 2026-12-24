// SPDX-License-Identifier: Apache-2.0
// Pasting into the mounted Docs editor (docs/spec/docs-native-clipboard.md, Word's pictures).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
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
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 100
      naturalHeight = 100
      onload = () => {}
      set src(_value: string) {
        queueMicrotask(() => this.onload())
      }
    },
  )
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
