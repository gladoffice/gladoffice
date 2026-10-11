// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { NodeSelection } from '@tiptap/pm/state'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { getActiveSubEditor, setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { setModuleLang, translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { buildShapeParagraphXml, parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import Docs from '../src/web-svelte/Docs.svelte'
import type { DocumentController } from '../src/renderer/document-controller.svelte'

vi.mock('react', () => {
  throw new Error('Native shape selection must not import React')
})
const cleanups: (() => void | Promise<void>)[] = []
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
  define(HTMLElement.prototype, 'scrollIntoView', vi.fn())
  define(
    document,
    'fonts',
    Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
    }),
  )
  define(Range.prototype, 'getClientRects', () => [])
  define(Range.prototype, 'getBoundingClientRect', () => new DOMRect())
  define(document, 'elementFromPoint', () => null)
  cleanups.push(() => {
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
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
async function settle() {
  flushSync()
  await tick()
  flushSync()
}
async function ui() {
  const host = new Proxy(
    {
      consumePendingOpenDocx: async () => null,
      consumeNewBlankDoc: async () => true,
      consumeAiDocContent: async () => null,
      getSystemLocale: async () => 'en',
      getRecentFiles: async () => [],
    } as unknown as DesktopApi,
    {
      get(target, key) {
        if (key in target) return Reflect.get(target, key)
        return String(key).startsWith('on') ? () => () => {} : vi.fn(async () => null)
      },
    },
  )
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const component = mount(Docs, {
    target,
    props: {
      host,
      lang: 'en',
      onReady: (value: DocumentController) => {
        controller = value
      },
      webHost: {
        register: () => () => {},
        onDirty: vi.fn(),
        pickComparisonFile: async () => null,
        requestSave: vi.fn(),
      },
    },
  })
  cleanups.push(async () => {
    await unmount(component)
    target.remove()
  })
  await settle()
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0))
  controller.setAutoSave(false)
  controller.editor.view.setProps({ handleScrollToSelection: () => true })
  const xml = buildShapeParagraphXml({
    prst: 'rect',
    widthEmu: 1800000,
    heightEmu: 1080000,
    id: 101,
    withTextbox: true,
  }).replaceAll('<w:t xml:space="preserve"> </w:t>', '<w:t xml:space="preserve">Shape target</w:t>')
  const bytes = await buildDocx({
    bodyXml: xml + '<w:p><w:r><w:t>Body paragraph</w:t></w:r></w:p>',
  })
  expect(
    await controller.initializeDocument({
      file: { id: 'shape.docx', name: 'Shape.docx' },
      docxBytes: bytes,
      parsed: await parseDocx(bytes),
    }),
  ).toBe(true)
  await settle()
  const shape = target.querySelector<HTMLElement>('.editor-scroll .doc-textbox')!
  expect(shape).not.toBeNull()
  const pressShape = async () => {
    const down = new MouseEvent('mousedown', {
      button: 0,
      detail: 1,
      clientX: 4,
      clientY: 4,
      bubbles: true,
      cancelable: true,
    })
    shape.dispatchEvent(down)
    document.dispatchEvent(
      new MouseEvent('mouseup', { button: 0, clientX: 4, clientY: 4, bubbles: true }),
    )
    shape.dispatchEvent(new MouseEvent('click', { button: 0, detail: 1, bubbles: true }))
    await settle()
    return down
  }
  return { target, controller, shape, pressShape }
}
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

it('Docs shape node-view selection activates Shape Format and body selection restores Home', async () => {
  const view = await ui()
  const editor = view.controller.editor
  const original = editor.state.doc
  const down = await view.pressShape()
  expect(editor.state.selection).toBeInstanceOf(NodeSelection)
  expect(editor.getAttributes('docProtected').textboxes).toHaveLength(1)
  // Imported rectangular textboxes need not carry a preset name. The browser
  // otherwise places a body caret after this first press and drops object selection.
  expect(editor.getAttributes('docProtected').textboxes[0].prst).toBeUndefined()
  expect(down.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(editor.view.dom)
  expect(view.shape.closest('.doc-protected')!.classList.contains('ProseMirror-selectednode')).toBe(
    true,
  )
  expect(view.controller.formatState.textboxSelected).toBe(true)
  expect(
    view.target.querySelector('[data-ribbon-tab="shapeFormat"]')?.getAttribute('aria-selected'),
  ).toBe('true')
  expect(view.target.querySelector('[data-testid="docs-shape-format"]')).not.toBeNull()
  expect(editor.state.doc).toBe(original)
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  await settle()
  expect(view.controller.formatState.textboxSelected).toBe(false)
  expect(view.target.querySelector('[data-ribbon-tab="shapeFormat"]')).toBeNull()
  expect(view.target.querySelector('[data-ribbon-tab="home"]')?.getAttribute('aria-selected')).toBe(
    'true',
  )
})

it('Docs shape selection formats and saves the selected object with undo', async () => {
  const view = await ui()
  await view.pressShape()
  const tab = view.target.querySelector<HTMLElement>('[data-testid="docs-shape-format"]')!
  expect(tab).not.toBeNull()
  const before = view.controller.editor.state.doc
  button(tab, 'ribbonBoldTip').click()
  await settle()
  expect(view.controller.formatState.shapeTextBold).toBe(true)
  const saved = await parseDocx((await view.controller.serializeDocument()).bytes)
  const box = saved.blocks.flatMap((block) => block.textboxes ?? [])[0]
  expect(box.paras.flatMap((paragraph) => paragraph.runs).every((run) => run.bold)).toBe(true)
  expect(box.widthPx).toBe(189)
  expect(box.heightPx).toBe(113)
  view.controller.editor.commands.undo()
  await settle()
  expect(view.controller.editor.state.doc.eq(before)).toBe(true)
  expect(view.controller.formatState.shapeTextBold).toBe(false)
})

it('Docs shape text editing retains Shape Format and formats the active subeditor', async () => {
  const view = await ui()
  await view.pressShape()
  const secondPress = new MouseEvent('mousedown', {
    button: 0,
    detail: 2,
    bubbles: true,
    cancelable: true,
  })
  view.shape.dispatchEvent(secondPress)
  expect(secondPress.defaultPrevented).toBe(false)
  view.shape.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }))
  view.shape.querySelector<HTMLElement>('.doc-textbox-editor')!.focus()
  await settle()
  const sub = getActiveSubEditor()!
  expect(sub).not.toBeNull()
  const down = new MouseEvent('mousedown', {
    button: 0,
    detail: 1,
    bubbles: true,
    cancelable: true,
  })
  sub.view.dom.dispatchEvent(down)
  expect(down.defaultPrevented).toBe(false)
  sub.commands.selectAll()
  await settle()
  const tab = view.target.querySelector<HTMLElement>('[data-testid="docs-shape-format"]')!
  expect(tab).not.toBeNull()
  expect(view.controller.formatState.sub).toBe(sub)
  button(tab, 'ribbonItalicTip').click()
  await settle()
  expect(sub.isActive('italic')).toBe(true)
  const saved = await parseDocx((await view.controller.serializeDocument()).bytes)
  const runs = saved.blocks
    .flatMap((block) => block.textboxes ?? [])
    .flatMap((box) => box.paras)
    .flatMap((paragraph) => paragraph.runs)
  expect(runs.some((run) => run.text.includes('Shape target'))).toBe(true)
  expect(runs.every((run) => run.italic)).toBe(true)
})

it.each(['left', 'right'] as const)(
  'Docs shape wrapping menu preserves its selected side through undo save and reopen (%s)',
  async (side) => {
    const view = await ui()
    await view.pressShape()
    const tab = view.target.querySelector<HTMLElement>('[data-testid="docs-shape-format"]')!
    const wrap = tab.querySelector<HTMLButtonElement>('[role="combobox"]')!
    const before = view.controller.editor.state.doc
    wrap.click()
    await settle()
    tab.querySelector<HTMLButtonElement>(`[role="option"][data-value="square-${side}"]`)!.click()
    await settle()
    expect(view.controller.formatState.imageWrap).toBe(`square-${side}`)
    expect(view.controller.editor.getAttributes('docProtected').textboxes[0].wrapSide).toBe(side)
    button(view.target, 'appUndo').click()
    await settle()
    expect(view.controller.editor.state.doc.eq(before)).toBe(true)
    button(view.target, 'appRedo').click()
    await settle()
    expect(view.controller.formatState.imageWrap).toBe(`square-${side}`)
    const saved = (await view.controller.serializeDocument()).bytes
    const reopened = await parseDocx(saved)
    const box = reopened.blocks.flatMap((block) => block.textboxes ?? [])[0]
    expect(box).toMatchObject({ wrapSide: side, widthPx: 189, heightPx: 113 })
    expect(
      box.paras
        .flatMap((paragraph) => paragraph.runs)
        .map((run) => run.text)
        .join(''),
    ).toBe('Shape target')
    expect(
      await view.controller.initializeDocument({
        file: { id: 'reopened-shape.docx', name: 'Reopened shape.docx' },
        docxBytes: saved,
        parsed: reopened,
      }),
    ).toBe(true)
    await settle()
    const shape = view.target.querySelector<HTMLElement>('.editor-scroll .doc-textbox')!
    shape.dispatchEvent(
      new MouseEvent('mousedown', { button: 0, detail: 1, bubbles: true, cancelable: true }),
    )
    await settle()
    expect(
      view.target
        .querySelector('[data-testid="docs-shape-format"] [role="combobox"]')
        ?.getAttribute('data-value'),
    ).toBe(`square-${side}`)
  },
)
