// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import FontDialog from '../src/web-svelte/FontDialog.svelte'
import ParagraphDialog from '../src/web-svelte/ParagraphDialog.svelte'
import { renderNative } from './helpers/native-component'

vi.mock('react', () => {
  throw new Error('Native format dialogs must not import React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  document.body.replaceChildren()
})
function setup(kind: 'font' | 'paragraph') {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: ['First', 'Second'].map((text) => ({
        type: 'docParagraph',
        content: [{ type: 'text', text }],
      })),
    },
  })
  editor.commands.setTextSelection({ from: 1, to: 6 })
  const original = editor.state.doc.toJSON()
  disposers.push(() => editor.destroy())
  const onClose = vi.fn()
  const view = renderNative(kind === 'font' ? FontDialog : ParagraphDialog, {
    editor,
    onClose,
    lang: 'en',
    canEdit: true,
  })
  disposers.push(view.unmount)
  return { editor, container: view.container, original, onClose }
}
function click(element: HTMLElement) {
  flushSync(() => element.click())
}
for (const kind of ['font', 'paragraph'] as const) {
  it(`${kind === 'font' ? 'Font' : 'Paragraph'} dialog rejects a changed selection instead of formatting another paragraph`, () => {
    const { editor, container, original } = setup(kind)
    if (kind === 'font') {
      const label = [...container.querySelectorAll('label')].find((label) =>
        label.textContent?.includes('Small caps'),
      )!
      click(label.querySelector('input')!)
    } else {
      click(container.querySelector('.gs-dd-btn')!)
      click(container.querySelector('.gs-dd-item[data-value="center"]')!)
    }
    flushSync(() => editor.commands.setTextSelection({ from: 8, to: 14 }))
    click(container.querySelector('.gladoffice-dialog-primary')!)
    expect(editor.state.doc.toJSON()).toEqual(original)
  })
}

it('Paragraph dialog batches alignment, spacing and outline into one isolated undo step', () => {
  const { editor, container, original } = setup('paragraph')
  const pick = (label: string, value: string) => {
    click(container.querySelector(`.gs-dd-btn[aria-label="${label}"]`)!)
    click(container.querySelector(`.gs-dd-item[data-value="${value}"]`)!)
  }
  pick('Alignment', 'center')
  pick('Line spacing', 'double')
  pick('Outline level', '3')
  let transactions = 0
  editor.on('transaction', ({ transaction }) => {
    if (transaction.docChanged) transactions++
  })
  click(container.querySelector('.gladoffice-dialog-primary')!)
  expect(editor.state.doc.firstChild!.type.name).toBe('docHeading')
  expect(transactions).toBe(1)
  editor.commands.undo()
  expect(editor.state.doc.toJSON()).toEqual(original)
})
