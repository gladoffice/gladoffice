// SPDX-License-Identifier: Apache-2.0
// Context-menu items that hand over to the host (Paragraph…, Hyperlink…, Update Field,
// Edit image in a new tab): a click calls exactly the host's command and closes the menu;
// read-only documents keep them off (docs/testing/coverage.md, part d).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import type { Lang } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { mockClipboard } from './helpers/clipboard'
import ContextMenu from '../src/web-svelte/ContextMenu.svelte'
import type { EditorContextMenuProps } from '../src/renderer/context-menu-props'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

function makeEditor(content: JSONContent[]) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: { type: 'doc', content },
  })
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}

function render(editor: Editor, extra: Partial<EditorContextMenuProps> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const close = vi.fn()
  const props = createComponentProps({
    editor,
    menu: { x: 20, y: 20 },
    lang: 'en',
    onClose: close,
    onFontDialog: vi.fn(),
    onParagraphDialog: vi.fn(),
    onLink: vi.fn(),
    onNewComment: vi.fn(),
    onViewImage: vi.fn(),
    onSaveImageAs: vi.fn(),
    onRemoveBackground: vi.fn(),
    onEditPicture: vi.fn(),
    onAiPreset: vi.fn(),
    ...extra,
  } as EditorContextMenuProps & { lang: Lang })
  const instance = flushSync(() => mount(ContextMenu, { target, props }))
  cleanups.push(async () => {
    await unmount(instance)
    target.remove()
  })
  return { target, props, close }
}

const item = (target: HTMLElement, id: string) => {
  const found = target.querySelector<HTMLButtonElement>(`[data-command="context.${id}"]`)
  if (!found) throw new Error(`Missing context-menu item ${id}`)
  return found
}

const text = (value: string): JSONContent => ({
  type: 'docParagraph',
  content: [{ type: 'text', text: value }],
})

it('a confirmed context picture paste keeps a newer selection', async () => {
  const editor = makeEditor([text('Before'), text('After')])
  const image = new Blob(['x'], { type: 'image/png' })
  mockClipboard(async () => ({ html: '', text: ' ', image }))
  const decoded = new Image()
  vi.stubGlobal('Image', function () {
    return decoded
  })
  item(render(editor).target, 'paste').click()
  await vi.waitFor(() => expect(decoded.src).toContain('data:image/png'))
  editor.commands.setTextSelection({ from: 9, to: 14 })
  decoded.dispatchEvent(new Event('load'))
  await vi.waitFor(() => expect(editor.state.doc.firstChild!.attrs.blockType).toBe('image'))
  editor.commands.insertContent('Changed')
  expect(editor.state.doc.textContent).toBe('BeforeChanged')
})

it.each([
  ['paragraph', 'onParagraphDialog'],
  ['link', 'onLink'],
] as const)('context %s calls the host dialog once and closes the menu', (id, callback) => {
  const editor = makeEditor([text('Plain paragraph')])
  editor.commands.setTextSelection(3)
  const host = vi.fn()
  const view = render(editor, { [callback]: host })
  expect(item(view.target, id).disabled).toBe(false)
  flushSync(() => item(view.target, id).click())
  expect(host).toHaveBeenCalledOnce()
  expect(view.close).toHaveBeenCalledOnce()
  expect(editor.state.doc.textContent).toBe('Plain paragraph')
})

it('context updateField calls the host field update once on a field and is off read-only', () => {
  const editor = makeEditor([
    {
      type: 'docParagraph',
      content: [
        { type: 'text', text: 'Page ' },
        { type: 'text', text: '7', marks: [{ type: 'instrField', attrs: { instr: 'PAGE' } }] },
      ],
    },
  ])
  const onUpdateFields = vi.fn()
  const view = render(editor, { menu: { x: 10, y: 10, pos: 6 }, onUpdateFields })
  flushSync(() => item(view.target, 'updateField').click())
  expect(onUpdateFields).toHaveBeenCalledOnce()
  expect(view.close).toHaveBeenCalledOnce()
  const blocked = render(editor, { menu: { x: 10, y: 10, pos: 6 }, onUpdateFields, canEdit: false })
  expect(item(blocked.target, 'updateField').disabled).toBe(true)
})

it('context editPictureInTab calls the host linked-tab command on a picture', () => {
  const src = 'data:image/png;base64,AAAA'
  const editor = makeEditor([
    { type: 'docProtected', attrs: { blockType: 'image', imageDataUrl: src } },
    text('After'),
  ])
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
  const onEditPictureInTab = vi.fn()
  const view = render(editor, { menu: { x: 5, y: 5, imageSrc: src }, onEditPictureInTab })
  flushSync(() => item(view.target, 'editPictureInTab').click())
  expect(onEditPictureInTab).toHaveBeenCalledOnce()
  expect(view.close).toHaveBeenCalledOnce()
  const without = render(editor, { menu: { x: 5, y: 5, imageSrc: src } })
  expect(without.target.querySelector('[data-command="context.editPictureInTab"]')).toBeNull()
})
