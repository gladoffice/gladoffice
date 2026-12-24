// SPDX-License-Identifier: Apache-2.0
// Place image (docs/spec/svg-editor.md, Editing).
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.svelte'
import { makeProject, rect } from '../bones/testing'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
import { mountApp, stubCanvasLayout, systemClipboard } from '../hooks/test/app-testing'
import type { ImageNode } from '../model/types'
import { Editor, type EditorHost } from './editor.svelte'
import { enterMode } from './mode'
import { placeImage, placePictureFile } from './place-image'

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** jsdom decodes no pictures: every picture measures `size`, or fails to decode. */
function stubPictures(size: { width: number; height: number } | 'broken') {
  const proto = HTMLImageElement.prototype
  Object.defineProperty(proto, 'decode', {
    configurable: true,
    value: () => (size === 'broken' ? Promise.reject(new Error('broken')) : Promise.resolve()),
  })
  for (const axis of ['width', 'height'] as const)
    Object.defineProperty(proto, axis === 'width' ? 'naturalWidth' : 'naturalHeight', {
      configurable: true,
      get: () => (size === 'broken' ? 0 : size[axis]),
    })
}

function editorWith(host: Partial<EditorHost> = {}) {
  const editor = new Editor({
    host: {
      request: () => undefined,
      exportFile: async () => false,
      pickFile: async () => null,
      ...host,
    },
  })
  editor.document.replaceProject(makeProject({ bones: [], nodes: [rect('a', {})] }), true)
  enterMode(editor, 'design')
  return editor
}

function placed(editor: Editor): ImageNode {
  const node = editor.document.project.nodes[editor.selection.selectedIds[0]]
  expect(node?.type).toBe('image')
  return node as ImageNode
}

beforeEach(() => {
  vi.spyOn(SVGSVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    toJSON: () => ({}),
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('place image', () => {
  it('a placed picture is a data URL image node fitted into the artboard', async () => {
    stubPictures({ width: 1600, height: 400 })
    const editor = editorWith()
    await placePictureFile(editor, { name: 'banner.png', bytes: PNG_BYTES })
    const node = placed(editor)
    expect(node.href).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(node.name).toBe('banner')
    // 1600 × 400 into 800 × 600: scaled by a half, aspect kept, centred on the artboard
    expect([node.width, node.height]).toEqual([800, 200])
    expect([node.transform.x, node.transform.y]).toEqual([0, 200])
    expect(editor.document.project.rootIds.at(-1)).toBe(node.id)

    // a small picture keeps its natural size; one without a size gets 300 × 150
    await placePictureFile(editor, { name: 'icon.svg', bytes: new TextEncoder().encode('<svg/>') })
    expect(placed(editor).href.startsWith('data:image/svg+xml;base64,')).toBe(true)
    stubPictures({ width: 0, height: 0 })
    await placePictureFile(editor, { name: 'icon.svg', bytes: new TextEncoder().encode('<svg/>') })
    expect([placed(editor).width, placed(editor).height]).toEqual([300, 150])
  })

  it('a placed picture centres on the drop point and is one undo step', () => {
    const editor = editorWith()
    const before = editor.document.project
    placeImage(
      editor,
      { name: 'dot', href: 'data:image/png;base64,AAAA', width: 40, height: 20 },
      { x: 100, y: 50 },
    )
    const node = placed(editor)
    expect([node.transform.x, node.transform.y]).toEqual([80, 40])
    editor.document.undo()
    expect(editor.document.project).toBe(before)
  })

  it('a placed picture saves and opens unchanged', () => {
    const editor = editorWith()
    placeImage(editor, {
      name: 'dot',
      href: 'data:image/png;base64,iVBORw0KGgo=',
      width: 40,
      height: 20,
    })
    const node = placed(editor)
    const reopened = readSvgFile(serializeSvgFile(editor.document.project), 'a.svg').project
    const back = reopened.nodes[node.id] as ImageNode
    expect(back.type).toBe('image')
    expect(back.href).toBe(node.href)
    expect([back.width, back.height]).toEqual([40, 20])
    expect([back.transform.x, back.transform.y]).toEqual([node.transform.x, node.transform.y])
  })

  it('a picture that cannot be read shows a toast', async () => {
    stubPictures('broken')
    const editor = editorWith()
    const toasts = vi.spyOn(editor, 'showToasts')
    await placePictureFile(editor, { name: 'broken.png', bytes: PNG_BYTES })
    await placePictureFile(editor, { name: 'notes.txt', bytes: PNG_BYTES })
    expect(editor.document.project.rootIds).toEqual(['a'])
    expect(toasts.mock.calls.map(([, kind]) => kind)).toEqual(['error', 'error'])
  })
})

describe('place image in the editor', { timeout: 30_000 }, () => {
  function setup(host: Partial<EditorHost> = {}) {
    stubPictures({ width: 40, height: 20 })
    const editor = editorWith(host)
    const view = render(App, { props: { editor, onImportLottie: () => undefined } })
    const viewport = view.container.querySelector<HTMLElement>('.canvas-viewport')!
    return { editor, view, viewport }
  }
  const settle = () => vi.waitFor(() => expect(document.querySelector('image')).toBeTruthy())

  it('File › Place image adds the picked picture', async () => {
    const pickFile = vi.fn(async () => ({ name: 'dot.png', bytes: PNG_BYTES }))
    const { editor, view } = setup({ pickFile })
    view.getByRole('button', { name: 'File' }).click()
    flushSync()
    view.getByRole('menuitem', { name: /Place image/ }).click()
    await settle()
    expect(pickFile).toHaveBeenCalledWith(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'])
    expect([placed(editor).transform.x, placed(editor).transform.y]).toEqual([380, 290])
    // the picked bytes are the picture the canvas draws, and one Undo removes it
    const id = placed(editor).id
    expect(placed(editor).href).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(view.container.querySelector(`[data-node-id="${id}"] image`)?.getAttribute('href')).toBe(
      placed(editor).href,
    )
    editor.document.undo()
    flushSync()
    expect(editor.document.project.rootIds).toEqual(['a'])
    expect(view.container.querySelector(`[data-node-id="${id}"]`)).toBeNull()
  })

  it('a picture dropped on the canvas is placed at the drop point', async () => {
    const { editor, viewport } = setup()
    expect(viewport.hasAttribute('data-file-drop')).toBe(true)
    const file = new File([PNG_BYTES], 'dot.png', { type: 'image/png' })
    const dataTransfer = { files: [file], types: ['Files'] }
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.assign(drop, { dataTransfer, clientX: 100, clientY: 50 })
    viewport.dispatchEvent(drop)
    expect(drop.defaultPrevented).toBe(true)
    await settle()
    expect([placed(editor).transform.x, placed(editor).transform.y]).toEqual([80, 40])

    // any other file is left to the shell
    const other = new Event('drop', { bubbles: true, cancelable: true })
    Object.assign(other, {
      dataTransfer: { files: [new File(['x'], 'a.docx')], types: ['Files'] },
      clientX: 1,
      clientY: 1,
    })
    viewport.dispatchEvent(other)
    expect(other.defaultPrevented).toBe(false)
  })

  it("a paste or ? on a row of a Select's open list (the Export dialog's) stays the list's", () => {
    stubPictures({ width: 40, height: 20 })
    // keys and clipboard events from the page reach the editor, as in the shell
    const editor = new Editor({
      host: { request: () => undefined, exportFile: async () => false, pickFile: async () => null },
      keyTarget: document.body,
    })
    const view = render(App, { props: { editor, onImportLottie: () => undefined } })
    const list = document.createElement('div')
    list.setAttribute('role', 'listbox')
    const row = document.createElement('button')
    row.setAttribute('role', 'option')
    list.append(row)
    view.container.append(list)
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    const file = new File([PNG_BYTES], 'image.png', { type: 'image/png' })
    Object.assign(paste, { clipboardData: { files: [file], types: ['Files'] } })
    row.dispatchEvent(paste)
    expect(paste.defaultPrevented).toBe(false)
    const help = new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true })
    row.dispatchEvent(help)
    flushSync()
    expect(help.defaultPrevented).toBe(false)
    expect(editor.view.shortcutsOpen).toBe(false)
  })

  it('Ctrl+V pastes a picture when no shapes are copied', async () => {
    const { editor } = setup()
    const key = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, cancelable: true })
    editor.keyTarget.dispatchEvent(key)
    // the browser goes on to fire paste with the system clipboard
    expect(key.defaultPrevented).toBe(false)
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    const file = new File([PNG_BYTES], 'image.png', { type: 'image/png' })
    Object.assign(paste, { clipboardData: { files: [file], types: ['Files'] } })
    editor.keyTarget.dispatchEvent(paste)
    expect(paste.defaultPrevented).toBe(true)
    await settle()
    expect(placed(editor).href.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('a picture copied elsewhere after shapes pastes as the picture, also in another drawing', async () => {
    stubPictures({ width: 40, height: 20 })
    stubCanvasLayout()
    const [first, second] = [mountApp(), mountApp()]
    // the clipboard part has arrived
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-clipboard-target]')).toHaveLength(2),
    )
    const pasted = ({ editor }: typeof first) =>
      editor.document.project.nodes[editor.selection.selectedIds[0]!]?.type
    first.editor.selection.select(['a'])
    first.key({ key: 'c', ctrlKey: true })
    for (const app of [first, second]) {
      app.key({ key: 'v', ctrlKey: true })
      expect(pasted(app)).toBe('rect')
      expect(app.project().rootIds).toHaveLength(3)
    }
    const file = new File([PNG_BYTES], 'image.png', { type: 'image/png' })
    Object.assign(systemClipboard, { data: {}, files: [file] })
    for (const app of [first, second]) {
      app.key({ key: 'v', ctrlKey: true })
      await vi.waitFor(() => expect(pasted(app)).toBe('image'))
      expect(app.project().rootIds).toHaveLength(4)
    }
    // the Edit menu's Paste reads the same clipboard
    const read = async () => [{ types: ['image/png'], getType: async () => file }]
    vi.stubGlobal('navigator', { ...navigator, clipboard: { read } })
    first.menu('Edit', 'Paste')
    await vi.waitFor(() => expect(first.project().rootIds).toHaveLength(5))
    vi.unstubAllGlobals()
    expect(pasted(first)).toBe('image')
    // words copied since: the shapes stay out of it
    Object.assign(systemClipboard, { data: { 'text/plain': 'newer' }, files: [] })
    second.key({ key: 'v', ctrlKey: true })
    expect(second.project().rootIds).toHaveLength(4)
  })

  it('shapes paste where the clipboard could not be marked, and in an app that may not read it from the menu', async () => {
    stubCanvasLayout()
    const { editor, key, menu, project } = mountApp()
    systemClipboard.data = { 'text/plain': 'older' }
    editor.selection.select(['a'])
    document.execCommand = () => false
    menu('Edit', 'Copy')
    key({ key: 'v', ctrlKey: true })
    expect(project().rootIds).toHaveLength(3)
    vi.stubGlobal('gladofficeDesktop', {})
    menu('Edit', 'Paste')
    await vi.waitFor(() => expect(project().rootIds).toHaveLength(4))
    vi.unstubAllGlobals()
  })

  it('Edit › Paste names the keys where the clipboard may not be read, and pastes no older shapes', async () => {
    stubCanvasLayout()
    const { editor, menu, project } = mountApp()
    const seen: ToastData[] = []
    setToastEmitter((toast) => seen.push(toast))
    editor.selection.select(['a'])
    menu('Edit', 'Copy')
    menu('Edit', 'Paste')
    await vi.waitFor(() => expect(seen.at(-1)?.text).toBe('Press Ctrl+V to paste'))
    setToastEmitter(null)
    expect(project().rootIds).toHaveLength(2)
  })
})
