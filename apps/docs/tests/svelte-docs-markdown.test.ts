// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { decodeText, encodeText } from '@gladoffice/platform'
import type { DesktopApi, PickImageResult } from '@gladoffice/docs-core/shared/ipc'
import { textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import Docs from '../src/web-svelte/Docs.svelte'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import { createMarkdownSession } from '../src/web/markdown-session'

vi.mock('react', () => {
  throw new Error('Native Markdown root must not import React')
})
const cleanup: (() => void | Promise<void>)[] = []
beforeEach(() => {
  localStorage.clear()
  setModuleLang('en')
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const descriptors: [object, PropertyKey, PropertyDescriptor | undefined][] = []
  const define = (object: object, key: PropertyKey, value: unknown) => {
    descriptors.push([object, key, Object.getOwnPropertyDescriptor(object, key)])
    Object.defineProperty(object, key, { configurable: true, value })
  }
  define(
    document,
    'fonts',
    Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
    }),
  )
  define(HTMLElement.prototype, 'scrollIntoView', vi.fn())
  define(Range.prototype, 'getClientRects', () => [])
  define(Range.prototype, 'getBoundingClientRect', () => new DOMRect())
  cleanup.push(() => {
    for (const [object, key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(object, key, descriptor)
      else Reflect.deleteProperty(object, key)
    }
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(async () => {
  setActiveSubEditor(null)
  for (const dispose of cleanup.splice(0).reverse()) await dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
async function settle() {
  flushSync()
  await tick()
  await tick()
  flushSync()
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}
const picture: PickImageResult = {
  name: 'pixel.png',
  mime: 'image/png',
  base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
}
function decoder() {
  const pending: (() => void)[] = []
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 1
      naturalHeight = 1
      onload = () => {}
      set src(_value: string) {
        pending.push(() => this.onload())
      }
    },
  )
  return pending
}
async function ui(markdown: boolean | null = true, text = 'First\n\nSecond\n') {
  const pickImage = vi.fn<() => Promise<PickImageResult | null>>(async () => null)
  const host = new Proxy(
    {
      consumePendingOpenDocx: async () => null,
      consumeNewBlankDoc: async () => true,
      consumeAiDocContent: async () => null,
      getSystemLocale: async () => 'en',
      getRecentFiles: async () => [],
      pickImage,
    } as unknown as DesktopApi,
    {
      get(target, key) {
        if (key in target) return Reflect.get(target, key)
        if (String(key).startsWith('on')) return () => () => {}
        return vi.fn(async () => null)
      },
    },
  )
  let controller!: DocumentController
  const props = createComponentProps<ComponentProps<typeof Docs> & { markdown?: boolean }>({
    host,
    lang: 'en',
    active: true,
    ...(markdown === null ? {} : { markdown }),
    onReady: (value: DocumentController) => {
      controller = value
    },
    webHost: {
      register: () => () => {},
      onDirty: vi.fn(),
      pickComparisonFile: async () => null,
      requestSave: vi.fn(),
    },
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Docs, { target, props })
  const session = createMarkdownSession({
    initializeDocx: (input) => controller.initializeDocument(input),
    readDocument: () => (controller.editor.isDestroyed ? null : controller.editor.getJSON()),
  })
  let disposed = false
  const dispose = async () => {
    if (disposed) return
    disposed = true
    session.dispose()
    await unmount(component)
    target.remove()
  }
  cleanup.push(dispose)
  await settle()
  await vi.waitFor(() => expect(controller.sections.length, controller.status).toBeGreaterThan(0))
  controller.setAutoSave(false)
  controller.editor.view.setProps({ handleScrollToSelection: () => true })
  const open = async (content = text) => {
    const result = await session.open({
      id: crypto.randomUUID(),
      name: 'notes.md',
      mimeType: 'text/markdown',
      lastModified: 1,
      bytes: encodeText(content, 'utf-8', false),
    })
    expect(result.ok, JSON.stringify(result)).toBe(true)
    await settle()
  }
  await open()
  const save = async () => {
    const result = await session.serialize()
    expect(result.ok, JSON.stringify(result)).toBe(true)
    return result.ok ? decodeText(result.file.bytes)!.text : ''
  }
  const slash = async (command: string) => {
    const editor = controller.editor
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize - 1)
    editor.commands.insertContent(
      `${editor.state.doc.firstChild!.textContent ? ' ' : ''}/${command}`,
    )
    await settle()
    expect(target.querySelector('[data-md-slash]')).not.toBeNull()
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    )
    await settle()
  }
  const primary = () => target.querySelector<HTMLButtonElement>('[role="dialog"] .btn-primary')!
  return { props, controller, target, session, save, open, slash, pickImage, primary, dispose }
}

it('Docs native root shows Markdown tools only for an explicitly marked document', async () => {
  const v = await ui(null)
  const editor = v.controller.editor
  expect(v.target.querySelector('.markdown-tools')).toBeNull()
  v.props.markdown = true
  await settle()
  expect(v.target.querySelector('.markdown-tools')).not.toBeNull()
  expect(v.controller.editor).toBe(editor)
  v.props.markdown = false
  await settle()
  expect(v.target.querySelector('.markdown-tools')).toBeNull()
  expect(editor.isDestroyed).toBe(false)
})

it('Docs native Markdown styles tasks and slash commands change serialized Markdown', async () => {
  const v = await ui(true, 'First\n')
  const style = v.target.querySelector<HTMLSelectElement>('[data-md-style]')!
  style.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  style.value = 'heading-2'
  style.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
  expect(await v.save()).toContain('## First')
  v.controller.editor.commands.undo()
  await settle()
  v.target.querySelector<HTMLButtonElement>('[data-md-command="task-list"]')!.click()
  await settle()
  v.target.querySelector<HTMLButtonElement>('[data-md-command="task-toggle"]')!.click()
  await settle()
  expect(await v.save()).toContain('[x] First')
  await v.open('')
  await v.slash('heading-3')
  v.controller.editor.commands.insertContent('Slash heading')
  expect(await v.save()).toContain('### Slash heading')
})

it('Docs native Markdown keyboard registration continues tasks and code with undo', async () => {
  const v = await ui(true, '- [x] First\n')
  const editor = v.controller.editor
  const enter = async () => {
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize - 1)
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 13,
        bubbles: true,
        cancelable: true,
      }),
    )
    await settle()
  }
  await enter()
  editor.commands.insertContent('Next')
  expect(await v.save()).toContain('- [x] First\n- [ ] Next')
  editor.commands.undo()
  editor.commands.undo()
  expect((await v.save()).trim()).toBe('- [x] First')
  await v.open('```js\nfirst\n```\n')
  await enter()
  editor.commands.insertContent('second')
  expect(await v.save()).toContain('```js\nfirst\nsecond\n```')
})

it('Docs native Markdown table insertion uses the existing dialog and saves a table', async () => {
  const v = await ui(true, '')
  await v.slash('table')
  expect(v.controller.showTableModal).toBe(true)
  expect(v.primary().disabled).toBe(false)
  v.primary().click()
  await settle()
  expect(v.controller.editor.getJSON().content?.some((node) => node.type === 'docTable')).toBe(true)
  expect(await v.save()).toMatch(/\|\s*-+/)
})

it('Docs native Markdown equation insertion uses the existing dialog and saves math', async () => {
  const v = await ui(true, '')
  await v.slash('equation')
  expect(v.controller.showEquationModal).toBe(true)
  const input = v.target.querySelector<HTMLInputElement>(
    '.equation-modal input:not([type="checkbox"])',
  )!
  input.value = 'x^2'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  v.primary().click()
  await settle()
  expect(v.controller.showEquationModal).toBe(false)
  expect(await v.save()).toContain('$$')
  expect(await v.save()).toContain('x')
})

it('Docs native Markdown image insertion uses its own picker and saves embedded bytes', async () => {
  const decodes = decoder(),
    v = await ui(true, '')
  v.pickImage.mockResolvedValue(picture)
  await v.slash('image')
  await vi.waitFor(() => expect(decodes.length).toBe(1))
  decodes.shift()!()
  await vi.waitFor(() =>
    expect(v.controller.editor.state.doc.firstChild?.attrs.blockType).toBe('image'),
  )
  expect(v.pickImage).toHaveBeenCalledOnce()
  expect(await v.save()).toContain(`data:image/png;base64,${picture.base64}`)
})

it('Docs native Markdown image picker cancellation preserves the captured document', async () => {
  const v = await ui(true, '')
  await v.slash('image')
  expect(v.pickImage).toHaveBeenCalledOnce()
  expect(v.controller.editor.getText()).toBe('')
  expect(await v.save()).toBe('')
})

it.each([
  'caret drift',
  'permission loss',
  'document replacement',
  'inactive roots',
  'Markdown mode changes',
  'root disposal',
])('Docs native Markdown image requests reject %s', async (reason) => {
  const decodes = decoder(),
    v = await ui(),
    pending = deferred<PickImageResult | null>()
  v.pickImage.mockReturnValue(pending.promise)
  await v.slash('image')
  expect(v.pickImage).toHaveBeenCalledOnce()
  if (reason === 'caret drift') v.controller.editor.commands.setTextSelection(1)
  if (reason === 'permission loss') v.controller.setReadMode(true)
  if (reason === 'document replacement') await v.open('Replacement\n')
  if (reason === 'inactive roots') v.props.active = false
  if (reason === 'Markdown mode changes') v.props.markdown = false
  if (reason === 'root disposal') await v.dispose()
  await settle()
  const before = v.controller.editor.getJSON()
  pending.resolve(picture)
  await settle()
  expect(decodes).toHaveLength(0)
  expect(v.controller.editor.getJSON()).toEqual(before)
})

it('Docs native Markdown image decoding rejects later permission loss', async () => {
  const decodes = decoder(),
    v = await ui()
  v.pickImage.mockResolvedValue(picture)
  await v.slash('image')
  await vi.waitFor(() => expect(decodes.length).toBe(1))
  v.controller.setReadMode(true)
  await settle()
  const before = v.controller.editor.getJSON()
  decodes.shift()!()
  await settle()
  expect(v.controller.editor.getJSON()).toEqual(before)
})

it('Docs native Markdown dialogs reject permission and Markdown mode changes', async () => {
  const v = await ui(true, '')
  await v.slash('table')
  const before = v.controller.editor.getJSON()
  v.props.markdown = false
  await settle()
  expect(v.primary().disabled).toBe(true)
  v.primary().click()
  expect(v.controller.editor.getJSON()).toEqual(before)
  v.controller.setShowTableModal(false)
  v.props.markdown = true
  await settle()
  await v.slash('equation')
  const input = v.target.querySelector<HTMLInputElement>(
    '.equation-modal input:not([type="checkbox"])',
  )!
  input.value = 'x'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  v.controller.setReadMode(true)
  await settle()
  expect(v.primary().disabled).toBe(true)
})

it('Docs native Markdown refuses active subeditors and read mode', async () => {
  const v = await ui()
  const original = v.controller.editor.getJSON()
  v.controller.setReadMode(true)
  await settle()
  const button = () => v.target.querySelector<HTMLButtonElement>('[data-md-command="task-list"]')!
  expect(button().disabled).toBe(true)
  v.controller.setReadMode(false)
  const sub = new Editor({ extensions: textboxSubExtensions, content: '<p>Subeditor</p>' })
  cleanup.push(() => sub.destroy())
  setActiveSubEditor(sub)
  await settle()
  expect(button().disabled).toBe(true)
  button().click()
  expect(v.controller.editor.getJSON()).toEqual(original)
  expect(sub.getText()).toBe('Subeditor')
})
