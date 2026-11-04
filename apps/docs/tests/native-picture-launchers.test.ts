// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { parseDocx } from '@gladoffice/docx-engine'
import {
  buildDocx,
  IMAGE_PARAGRAPH_XML,
  TINY_PNG_BASE64,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'
import '../../../packages/cutout/src/RemoveBackgroundDialog.svelte'

vi.mock('react', () => {
  throw new Error('Native picture launchers must not load React')
})
function button(root: ParentNode, key: StringKey) {
  const label = translate('en', key)
  const result = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (node) =>
      node.textContent?.trim() === label ||
      node.getAttribute('aria-label') === label ||
      node.dataset.tip === label,
  )
  expect(result, `Missing ${key}`).toBeDefined()
  return result!
}
function click(node: HTMLElement) {
  node.click()
  flushSync()
}
function fill(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}

it.each(['shell', 'editor'] as const)(
  'Picture launchers remain usable after resetting, saving and cancelling Crop (%s focus)',
  async (focus) => {
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 120
        naturalHeight = 80
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        set src(_value: string) {
          queueMicrotask(() => this.onload?.())
        }
      },
    )
    const view = await nativeRetirementDocs()
    const bytes = await buildDocx({
      bodyXml: IMAGE_PARAGRAPH_XML + '<w:p><w:r><w:t>Picture Format target</w:t></w:r></w:p>',
      extraRels:
        '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/picture.png"/>',
      binaryParts: [
        {
          path: 'word/media/picture.png',
          base64: TINY_PNG_BASE64,
          extension: 'png',
          contentType: 'image/png',
        },
      ],
    })
    expect(
      await view.controller.initializeDocument({
        file: { id: 'picture.docx', name: 'Picture.docx' },
        docxBytes: bytes,
        parsed: await parseDocx(bytes),
      }),
    ).toBe(true)
    const editor = view.controller.editor
    editor.commands.setNodeSelection(0)
    editor.view.focus()
    flushSync()
    const width = view.target.querySelector<HTMLInputElement>('input[aria-label="Width"]')!
    width.focus()
    fill(width, '3 in')
    width.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(editor.getAttributes('docProtected').imageWidthPx).toBe(288)
    click(button(view.target, 'ribbonResetSize'))
    await vi.waitFor(() => expect(editor.getAttributes('docProtected').imageWidthPx).toBe(120))
    const saved = await view.controller.serializeDocument()
    expect(
      view.controller.adoptSavedFile({ ...saved, id: 'picture.docx' }, { receipt: saved.receipt }),
    ).toBe(true)
    flushSync()
    expect(view.controller.hasUnsavedChanges).toBe(false)
    const savedDocument = editor.state.doc
    const savedSelection = editor.state.selection
    expect(
      (await parseDocx(saved.bytes)).blocks.find((block) => block.type === 'image'),
    ).toMatchObject({ imageWidthPx: 120, imageHeightPx: 80 })
    // Saving from the shell leaves focus outside the document before the first dialog.
    const saveControl = document.body.appendChild(document.createElement('button'))
    if (focus === 'shell') saveControl.focus()
    flushSync()
    for (const key of ['ribbonCrop', 'ribbonRemoveBg'] as const) {
      expect(button(view.target, key).disabled).toBe(false)
      click(button(view.target, key))
      const dialog = await vi.waitFor(() => {
        const modal =
          key === 'ribbonCrop'
            ? view.target.querySelector<HTMLElement>('.picture-dialog')
            : document.querySelector<HTMLElement>('[data-remove-background]')
        expect(modal).not.toBeNull()
        return modal!
      })
      if (key === 'ribbonCrop') expect(dialog.getAttribute('aria-label')).toBe(translate('en', key))
      else expect(dialog.querySelector('h2')?.textContent).toBe('Remove background')
      const cancel = button(dialog!, 'ribbonCancel')
      const restoreFocus = vi.spyOn(editor.view, 'focus')
      cancel.focus()
      click(cancel)
      // Native contenteditable focus can collapse NodeSelection in WebKit.
      // The editor view must restore its model selection before modal disposal.
      await vi.waitFor(() => expect(restoreFocus).toHaveBeenCalledExactlyOnceWith())
      restoreFocus.mockRestore()
      expect(view.target.querySelector('.picture-dialog')).toBeNull()
      expect(document.querySelector('[data-remove-background]')).toBeNull()
      expect(document.activeElement).toBe(editor.view.dom)
      expect(editor.state.doc).toBe(savedDocument)
      expect(editor.state.selection.eq(savedSelection)).toBe(true)
    }
    expect((await view.controller.serializeDocument()).bytes).toEqual(saved.bytes)
    expect(view.controller.hasUnsavedChanges).toBe(false)
  },
)
