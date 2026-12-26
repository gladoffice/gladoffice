// SPDX-License-Identifier: Apache-2.0
// Coverage map part b (docs/testing/coverage.md): Insert tab commands checked in the document and
// in the saved DOCX: Simple and Draw Text Box, Picture after a successful pick, Comment and Field.
import { expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { htmlLang } from '@gladoffice/i18n'
import { parseDocx } from '@gladoffice/docx-engine'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import Insert from '../src/web-svelte/Insert.svelte'
import { linkHost } from '../src/web-svelte/link-host'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

type View = Awaited<ReturnType<typeof nativeRetirementDocs>>
function click(node: HTMLElement) {
  node.click()
  flushSync()
}
/** a control by its coverage id (data-command) and value, or a menu opener (data-opens) */
function button(root: ParentNode, command: string, value?: string, attribute = 'data-command') {
  const found = root.querySelector<HTMLButtonElement>(
    `[${attribute}="${command}"]${value === undefined ? '' : `[data-value="${value}"]`}`,
  )
  expect(found, `Missing ${command} ${value ?? ''}`).not.toBeNull()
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
  click(button(view.target, 'insert.textBox', undefined, 'data-opens'))
  click(button(view.target, 'insert.text-box-simple'))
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
  click(button(view.target, 'insert.textBox', undefined, 'data-opens'))
  click(button(view.target, 'insert.textBox', 'draw'))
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
    onPageNumFormat: vi.fn(),
    onInsertField: vi.fn(),
    onHfAction: vi.fn(),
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
    // Insert › Picture › Upload image (docs/spec/docs-insert-ui.md, Picture); without the
    // shell's libraries the menu has only Upload image
    click(button(target, 'insert.Picture'))
    flushSync()
    expect(target.querySelector('[data-command="insert.Picture.imageLibrary"]')).toBeNull()
    editor.commands.setTextSelection(6)
    click(button(target, 'insert.Picture.upload'))
    editor.commands.setTextSelection(16)
    editor.commands.insertContent('!')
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
    expect(editor.state.doc.firstChild!.textContent).toBe('Alpha')
    expect(editor.state.selection.$from.parent.textContent).toBe(' paragraph!')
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

it("Insert › Image's Image library and SVG library open the shell's libraries to insert here", async () => {
  const openLibrary = vi.fn()
  linkHost.openLibrary = openLibrary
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
    onPageNumFormat: vi.fn(),
    onInsertField: vi.fn(),
    onHfAction: vi.fn(),
    canComment: true,
    onNewComment: vi.fn(),
    isProtected: false,
    commentsAllowed: false,
    onTableInserted: vi.fn(),
    pickImage: vi.fn(async () => null),
    onError: vi.fn(),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Insert, { target, props })
  try {
    flushSync()
    for (const [row, library] of [
      ['insert.Picture.imageLibrary', 'pictures'],
      ['insert.Picture.svgLibrary', 'svg-assets'],
    ] as const) {
      click(button(target, 'insert.Picture'))
      flushSync()
      click(button(target, row))
      expect(openLibrary).toHaveBeenLastCalledWith(library, { insert: true })
    }
    // the menu has no SVG assets panel of its own
    expect(target.querySelector('[data-command="insert.svgAssets"]')).toBeNull()
    expect(props.pickImage).not.toHaveBeenCalled()
  } finally {
    linkHost.openLibrary = undefined
    await unmount(component)
    editor.destroy()
    target.remove()
  }
})

it('Insert › Comment starts a comment on the selection that saves into the DOCX', async () => {
  const view = await openInsert()
  view.controller.editor.commands.setTextSelection({ from: 1, to: 6 })
  flushSync()
  click(button(view.target, 'insert.comment'))
  let composer: HTMLTextAreaElement | null = null
  await vi.waitFor(() => {
    composer = view.target.querySelector<HTMLTextAreaElement>('[data-field="comment-draft"]')
    expect(composer).not.toBeNull()
  })
  composer!.value = 'Check this word'
  composer!.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  click(view.target.querySelector<HTMLButtonElement>('[data-command="panel.comments-new"]')!)
  await tick()
  const { parsed, documentXml } = await savedXml(view)
  expect(parsed.comments.map((comment) => comment.text)).toContain('Check this word')
  expect(documentXml).toMatch(/<w:commentRangeStart [^>]*\/>(?:(?!<w:commentRangeEnd)[\s\S])*Alpha/)
})

it('Insert › Field › Date inserts a DATE field with today as its result that saves as w:instrText DATE, one undo step', async () => {
  const view = await openInsert()
  const editor = view.controller.editor
  editor.commands.setTextSelection(6)
  // the typed text is its own undo step, so undo below only sees the field
  editor.view.dispatch(closeHistory(editor.state.tr))
  flushSync()
  const fields = () => {
    const found: { instr: string; text: string; pos: number }[] = []
    editor.state.doc.descendants((node, pos) => {
      const mark = node.marks.find((m) => m.type.name === 'instrField')
      if (node.isText && mark)
        found.push({ instr: String(mark.attrs.instr), text: node.text!, pos })
    })
    return found
  }
  click(button(view.target, 'insert.field', undefined, 'data-opens'))
  const date = [...view.target.querySelectorAll<HTMLButtonElement>('[data-rb-panel] button')].find(
    (item) => item.textContent?.trim() === 'Date',
  )
  expect(date, 'Insert › Field › Date').toBeDefined()
  click(date!)
  // the cached result is what the ribbon's handler computes for DATE: today in the UI locale
  const today = new Date().toLocaleDateString(htmlLang('en'))
  expect(fields()).toEqual([{ instr: 'DATE', text: today, pos: 6 }])
  expect(editor.state.doc.textContent).toBe(`Alpha${today} paragraph`)
  const { parsed, documentXml } = await savedXml(view)
  expect(documentXml).toMatch(
    /<w:fldChar w:fldCharType="begin"\/>[\s\S]*?<w:instrText[^>]*> DATE <\/w:instrText>[\s\S]*?<w:fldChar w:fldCharType="separate"\/>/,
  )
  expect(documentXml).toContain(`>${today}</w:t>`)
  const runs = parsed.blocks[0]?.runs ?? []
  expect(
    runs.filter((run) => run.instrField !== undefined).map((run) => run.instrField!.trim()),
  ).toEqual(['DATE'])
  editor.commands.undo()
  flushSync()
  expect(fields()).toEqual([])
  expect(editor.state.doc.textContent).toBe('Alpha paragraph')
})
