// SPDX-License-Identifier: Apache-2.0
// Coverage map part b (docs/testing/coverage.md): Insert tab commands checked in the document and
// in the saved DOCX: Simple and Draw Text Box, Picture after a successful pick, and Comment.
import { expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { parseDocx } from '@gladoffice/docx-engine'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import Insert from '../src/web-svelte/Insert.svelte'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

type View = Awaited<ReturnType<typeof nativeRetirementDocs>>
const en = (key: StringKey) => translate('en', key)
function click(node: HTMLElement) {
  node.click()
  flushSync()
}
function button(root: ParentNode, key: StringKey) {
  const label = en(key)
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (node) => node.textContent?.trim() === label || node.getAttribute('aria-label') === label,
  )
  expect(found, `Missing ${key}`).toBeDefined()
  return found!
}
async function openInsert(text = 'Alpha paragraph') {
  const view = await nativeRetirementDocs()
  view.controller.editor.commands.insertContent(text)
  flushSync()
  click(view.target.querySelector<HTMLElement>('[data-ribbon-tab="insert"]')!)
  return view
}
async function savedXml(view: View) {
  const { bytes } = await view.controller.serializeDocument()
  return {
    parsed: await parseDocx(bytes),
    documentXml: strFromU8(unzipSync(bytes)['word/document.xml']!),
  }
}
const textboxes = (editor: Editor) => {
  const found: unknown[] = []
  editor.state.doc.forEach((node) => {
    if (Array.isArray(node.attrs.textboxes)) found.push(...node.attrs.textboxes)
  })
  return found
}

it('Insert › Text Box › Simple Text Box inserts an empty text box that saves as a wps text box, one undo step', async () => {
  const view = await openInsert()
  const editor = view.controller.editor
  click(button(view.target, 'ribbonTextBox'))
  click(button(view.target, 'ribbonTextBoxSimple'))
  expect(textboxes(editor)).toHaveLength(1)
  const { parsed, documentXml } = await savedXml(view)
  expect(documentXml).toContain('<wps:txbx>')
  expect(parsed.blocks.flatMap((block) => block.textboxes ?? [])).toHaveLength(1)
  editor.commands.undo()
  flushSync()
  expect(textboxes(editor)).toHaveLength(0)
})

it('Insert › Text Box › Draw Text Box places a text box where the user clicks', async () => {
  const view = await openInsert()
  const editor = view.controller.editor
  click(button(view.target, 'ribbonTextBox'))
  click(button(view.target, 'ribbonTextBoxDraw'))
  const dom = editor.view.dom as HTMLElement
  expect(dom.classList.contains('doc-shape-drawing')).toBe(true)
  // jsdom has no layout: the gesture anchors at the end of the first paragraph
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 3, inside: -1 })
  dom.dispatchEvent(
    new MouseEvent('mousedown', { button: 0, clientX: 40, clientY: 40, bubbles: true }),
  )
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: 140, clientY: 100, bubbles: true }))
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: 140, clientY: 100, bubbles: true }))
  flushSync()
  expect(dom.classList.contains('doc-shape-drawing')).toBe(false)
  const boxes = textboxes(editor) as { widthPx: number; heightPx: number }[]
  expect(boxes).toHaveLength(1)
  // the dragged 100 x 60 px rectangle is the box's size, in page pixels at the canvas zoom
  const zoomed = document.querySelector<HTMLElement>('.doc-zoom')
  const zoom = zoomed ? parseFloat(getComputedStyle(zoomed).zoom || '1') || 1 : 1
  expect(Math.round(boxes[0]!.widthPx * zoom)).toBe(100)
  expect(Math.round(boxes[0]!.heightPx * zoom)).toBe(60)
  const { documentXml } = await savedXml(view)
  expect(documentXml).toContain('<wps:txbx>')
})

it('Insert › Image inserts the picked picture into the document, one undo step', async () => {
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 40
      naturalHeight = 20
      onload = () => {}
      set src(_value: string) {
        queueMicrotask(() => this.onload())
      }
    },
  )
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: '<p>Alpha paragraph</p>',
  })
  const props: ComponentProps<typeof Insert> = createComponentProps({
    editor,
    lang: 'en',
    hasDoc: true,
    dropdown: null,
    setDropdown: (updater: (previous: string | null) => string | null) => {
      props.dropdown = updater(props.dropdown)
    },
    header: null,
    footer: null,
    onHeader: vi.fn(),
    onFooter: vi.fn(),
    onPageNumFormat: vi.fn(),
    onInsertField: vi.fn(),
    onHfEdit: vi.fn(),
    canComment: true,
    onNewComment: vi.fn(),
    isProtected: false,
    commentsAllowed: false,
    onTableInserted: vi.fn(),
    pickImage: vi.fn(async () => ({ name: 'Dot', mime: 'image/png', base64: 'iVBORw0KGgo=' })),
    onError: vi.fn(),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Insert, { target, props })
  try {
    flushSync()
    click(button(target, 'ribbonPicture'))
    let picture: Record<string, unknown> | null = null
    await vi.waitFor(() => {
      editor.state.doc.forEach((node) => {
        if (node.attrs.blockType === 'image') picture = node.attrs
      })
      expect(picture).not.toBeNull()
    })
    expect(picture).toMatchObject({
      imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      imageWidthPx: 40,
      imageHeightPx: 20,
    })
    expect(String(picture!.label)).toContain('Dot')
    expect(props.onError).not.toHaveBeenCalled()
    editor.commands.undo()
    let left = 0
    editor.state.doc.forEach((node) => {
      if (node.attrs.blockType === 'image') left++
    })
    expect(left).toBe(0)
  } finally {
    await unmount(component)
    editor.destroy()
    target.remove()
  }
})

it('Insert › Comment starts a comment on the selection that saves into the DOCX', async () => {
  const view = await openInsert()
  view.controller.editor.commands.setTextSelection({ from: 1, to: 6 })
  flushSync()
  click(button(view.target, 'ribbonComment'))
  let composer: HTMLTextAreaElement | null = null
  await vi.waitFor(() => {
    composer = view.target.querySelector<HTMLTextAreaElement>('.comment-compose textarea')
    expect(composer).not.toBeNull()
  })
  composer!.value = 'Check this word'
  composer!.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  click(view.target.querySelector<HTMLButtonElement>('.comment-compose .primary')!)
  await tick()
  const { parsed, documentXml } = await savedXml(view)
  expect(parsed.comments.map((comment) => comment.text)).toContain('Check this word')
  expect(documentXml).toMatch(/<w:commentRangeStart [^>]*\/>(?:(?!<w:commentRangeEnd)[\s\S])*Alpha/)
})
