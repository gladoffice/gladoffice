// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import { closeHistory } from '@tiptap/pm/history'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { getActiveSubEditor, setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { setModuleLang, translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { parseDocx, readSections } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import Docs from '../src/web-svelte/Docs.svelte'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'

vi.mock('react', () => {
  throw new Error('Native root parity must not load React')
})
const cleanups: (() => Promise<void>)[] = []
beforeEach(() => {
  setModuleLang('en')
  localStorage.clear()
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
    }),
  })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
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
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  setActiveSubEditor(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

async function ui(desktop = false) {
  const saveNew = vi.fn(async (_name: string, _bytes: ArrayBuffer) => ({ ok: false as const }))
  const saveExisting = vi.fn(async (_path: string, _bytes: ArrayBuffer, _auto?: boolean) => ({
    ok: false as const,
  }))
  const host = new Proxy(
    {
      consumePendingOpenDocx: async () => null,
      consumeNewBlankDoc: async () => true,
      consumeAiDocContent: async () => null,
      getSystemLocale: async () => 'en',
      getRecentFiles: async () => [],
      getAutoSaveDefault: async () => ({ on: false, updatedAt: 1 }),
      saveDocxNew: saveNew,
      saveDocx: saveExisting,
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
  const props = createComponentProps<ComponentProps<typeof Docs>>({
    host,
    lang: 'en',
    onReady: (value: DocumentController) => {
      controller = value
    },
    ...(desktop
      ? {}
      : {
          webHost: {
            register: () => () => {},
            onDirty: vi.fn(),
            pickComparisonFile: async () => null,
            requestSave: vi.fn(),
          },
        }),
  })
  const instance = mount(Docs, { target, props })
  cleanups.push(async () => {
    await unmount(instance)
    target.remove()
  })
  flushSync()
  await vi.waitFor(() => expect(controller.sections.length, controller.status).toBeGreaterThan(0))
  flushSync()
  return { target, controller, saveNew, saveExisting, props }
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
function click(node: HTMLElement) {
  node.click()
  flushSync()
}
function fill(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
function choose(root: ParentNode, key: StringKey, label: string) {
  click(button(root, key))
  const option = [...root.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (node) => node.textContent?.trim() === label,
  )
  expect(option, `Missing option ${label}`).toBeDefined()
  click(option!)
}
function contextMenu(view: Awaited<ReturnType<typeof ui>>) {
  view.controller.editor.view.dom.focus()
  view.controller.editor.view.dom.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
    }),
  )
  flushSync()
  expect(view.target.querySelector('[role="menu"]')).not.toBeNull()
}
function contextAction(view: Awaited<ReturnType<typeof ui>>, id: string) {
  contextMenu(view)
  const action = view.target.querySelector<HTMLButtonElement>(`[data-menu-id="${id}"]`)!
  expect(action.disabled).toBe(false)
  click(action)
  expect(view.target.querySelector('.ctx-menu')).toBeNull()
  return view.target.querySelector<HTMLElement>('[role="dialog"]')!
}
async function twoSections(controller: DocumentController) {
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/><w:pgNumType w:fmt="lowerLetter" w:start="2"/></w:sectPr></w:pPr><w:r><w:t>First section</w:t></w:r></w:p><w:p><w:r><w:t>Second section</w:t></w:r></w:p>',
    sectPrExtra: '<w:pgNumType w:fmt="decimal" w:start="3"/>',
  })
  expect(
    await controller.initializeDocument({
      file: { id: 'sections.docx', name: 'Sections.docx' },
      docxBytes: bytes,
      parsed: await parseDocx(bytes),
    }),
  ).toBe(true)
  flushSync()
  expect(controller.sections).toHaveLength(2)
}
function pageNumberDialog(view: Awaited<ReturnType<typeof ui>>) {
  click(button(view.target, 'ribbonPageNumber'))
  click(button(view.target, 'ribbonPnFormat'))
  const dialog = view.target.querySelector<HTMLElement>('[role="dialog"]')!
  expect(dialog?.getAttribute('aria-label')).toBe(translate('en', 'appPageNumFormatTitle'))
  return dialog
}

it('Docs quick Save sends edited bytes without acknowledging a failed write', async () => {
  const view = await ui(true)
  const save = button(view.target, 'appSaveShortcutTip')
  expect(save.disabled).toBe(true)
  view.controller.editor.commands.insertContent('Quick access bytes')
  flushSync()
  expect(save.disabled).toBe(false)
  click(save)
  await vi.waitFor(() => expect(view.saveNew).toHaveBeenCalledOnce())
  const parsed = await parseDocx(new Uint8Array(view.saveNew.mock.calls[0][1]))
  expect(
    parsed.blocks.flatMap((block) => block.runs?.map((run) => run.text) ?? []).join(''),
  ).toContain('Quick access bytes')
  expect(view.controller.hasUnsavedChanges).toBe(true)
  expect(save.disabled).toBe(false)
  click(button(view.target, 'appUndo'))
  expect(view.controller.editor.getText()).not.toContain('Quick access bytes')
})

it('Docs quick AutoSave toggle controls the desktop blur save trigger', async () => {
  const view = await ui(true)
  view.controller.setDoc({ ...view.controller.doc!, filePath: 'autosave.docx' })
  flushSync()
  const toggle = view.target.querySelector<HTMLInputElement>('.autosave-toggle input')!
  expect(toggle.checked).toBe(false)
  click(toggle)
  expect(view.controller.autoSave).toBe(true)
  expect(JSON.parse(localStorage.getItem('gladoffice-docs.autoSave')!)).toMatchObject({
    on: true,
    base: 1,
  })
  view.controller.editor.commands.insertContent('Blur autosave bytes')
  flushSync()
  window.dispatchEvent(new Event('blur'))
  await vi.waitFor(() => expect(view.saveExisting).toHaveBeenCalledOnce())
  expect(view.saveExisting.mock.calls[0][0]).toBe('autosave.docx')
  expect(view.saveExisting.mock.calls[0][2]).toBe(true)
  const parsed = await parseDocx(new Uint8Array(view.saveExisting.mock.calls[0][1]))
  expect(
    parsed.blocks.flatMap((block) => block.runs?.map((run) => run.text) ?? []).join(''),
  ).toContain('Blur autosave bytes')
  click(toggle)
  expect(view.controller.autoSave).toBe(false)
  window.dispatchEvent(new Event('blur'))
  await Promise.resolve()
  expect(view.saveExisting).toHaveBeenCalledOnce()
})

it('Docs Insert page-number format saves only the selected section numbering', async () => {
  const view = await ui()
  await twoSections(view.controller)
  view.controller.editor.commands.setTextSelection(1)
  flushSync()
  expect(view.controller.activeSection).toBe(0)
  click(view.target.querySelector('[data-ribbon-tab="insert"]')!)
  const dialog = pageNumberDialog(view)
  choose(dialog, 'appNumberFormat', 'I, II, III, …')
  fill(dialog.querySelector('input')!, '7')
  click(button(dialog, 'appOk'))
  expect(view.target.querySelector('[role="dialog"]')).toBeNull()
  const sections = readSections(await parseDocx((await view.controller.serializeDocument()).bytes))
  expect(sections.map((section) => [section.pageNumberFmt, section.pageNumberStart])).toEqual([
    ['upperRoman', 7],
    ['decimal', 3],
  ])
})

it('Docs Header Footer page-number format continues the final section numbering', async () => {
  const view = await ui()
  await twoSections(view.controller)
  view.controller.editor.commands.setTextSelection(
    view.controller.editor.state.doc.content.size - 1,
  )
  flushSync()
  expect(view.controller.activeSection).toBe(1)
  click(view.target.querySelector('[data-ribbon-tab="insert"]')!)
  click(button(view.target, 'ribbonFooter'))
  click(button(view.target, 'ribbonHfEditFooter'))
  await vi.waitFor(() => expect(view.controller.hfEditing?.kind).toBe('footer'))
  view.controller.hfEditorRef.current!.editor.view.dom.focus()
  flushSync()
  expect(getActiveSubEditor()).toBe(view.controller.hfEditorRef.current!.editor)
  const dialog = pageNumberDialog(view)
  expect(dialog.querySelector<HTMLInputElement>('input')!.disabled).toBe(false)
  fill(dialog.querySelector('input')!, '')
  click(button(dialog, 'appOk'))
  const sections = readSections(await parseDocx((await view.controller.serializeDocument()).bytes))
  expect(sections.map((section) => [section.pageNumberFmt, section.pageNumberStart])).toEqual([
    ['lowerLetter', 2],
    [undefined, undefined],
  ])
})

it('Docs Header Footer page-number format targets the edited header section instead of the body caret', async () => {
  const view = await ui()
  await twoSections(view.controller)
  view.controller.editor.commands.setTextSelection(
    view.controller.editor.state.doc.content.size - 1,
  )
  flushSync()
  expect(view.controller.activeSection).toBe(1)
  click(view.target.querySelector('[data-ribbon-tab="insert"]')!)
  click(button(view.target, 'ribbonHeader'))
  click(button(view.target, 'ribbonHfEditHeader'))
  await vi.waitFor(() =>
    expect(view.controller.hfEditing).toMatchObject({ kind: 'header', section: 0 }),
  )
  view.controller.hfEditorRef.current!.editor.view.dom.focus()
  flushSync()
  const dialog = pageNumberDialog(view)
  expect(dialog.querySelector<HTMLInputElement>('input')!.value).toBe('2')
  choose(dialog, 'appNumberFormat', 'i, ii, iii, …')
  fill(dialog.querySelector('input')!, '11')
  click(button(dialog, 'appOk'))
  const sections = readSections(await parseDocx((await view.controller.serializeDocument()).bytes))
  expect(sections.map((section) => [section.pageNumberFmt, section.pageNumberStart])).toEqual([
    ['lowerRoman', 11],
    ['decimal', 3],
  ])
})

it('Docs page-number format retains its draft and captured section across language and body-caret changes', async () => {
  const view = await ui()
  await twoSections(view.controller)
  const editor = view.controller.editor
  editor.commands.setTextSelection(1)
  flushSync()
  click(view.target.querySelector('[data-ribbon-tab="insert"]')!)
  const dialog = pageNumberDialog(view)
  choose(dialog, 'appNumberFormat', 'i, ii, iii, …')
  const input = dialog.querySelector<HTMLInputElement>('input')!
  fill(input, '11')
  input.focus()
  const owner = view.controller.doc!.parsed
  view.props.lang = 'fr'
  setModuleLang('fr')
  flushSync()
  expect(view.controller.editor).toBe(editor)
  expect(view.controller.doc!.parsed).toBe(owner)
  expect(view.target.querySelector('[role="dialog"]')).toBe(dialog)
  expect(dialog.getAttribute('aria-label')).toBe(translate('fr', 'appPageNumFormatTitle'))
  expect(document.activeElement).toBe(input)
  expect(input.value).toBe('11')
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  flushSync()
  expect(view.controller.activeSection).toBe(1)
  expect(input.disabled).toBe(false)
  click(dialog.querySelector<HTMLButtonElement>('.btn-primary')!)
  const sections = readSections(await parseDocx((await view.controller.serializeDocument()).bytes))
  expect(sections.map((section) => [section.pageNumberFmt, section.pageNumberStart])).toEqual([
    ['lowerRoman', 11],
    ['decimal', 3],
  ])
})

it.each(['a replaced document', 'read mode'] as const)(
  'Docs page-number format rejects %s even through a captured callback',
  async (change) => {
    const view = await ui()
    await twoSections(view.controller)
    view.controller.editor.commands.setTextSelection(1)
    flushSync()
    click(view.target.querySelector('[data-ribbon-tab="insert"]')!)
    const dialog = pageNumberDialog(view)
    choose(dialog, 'appNumberFormat', 'I, II, III, …')
    fill(dialog.querySelector('input')!, '17')
    view.controller.setPgNumModal({ fmt: 'upperRoman', start: '17' })
    const apply = view.controller.applyPgNumFormat
    if (change === 'a replaced document') await twoSections(view.controller)
    else view.controller.setReadMode(true)
    flushSync()
    const currentDialog = view.target.querySelector<HTMLElement>('[role="dialog"]')
    if (currentDialog)
      expect(currentDialog.querySelector<HTMLButtonElement>('.btn-primary')!.disabled).toBe(true)
    apply()
    flushSync()
    const sections = readSections(
      await parseDocx((await view.controller.serializeDocument()).bytes),
    )
    expect(sections.map((section) => [section.pageNumberFmt, section.pageNumberStart])).toEqual([
      ['lowerLetter', 2],
      ['decimal', 3],
    ])
  },
)

it('Docs root context Font dialog applies to its captured selection and undoes', async () => {
  const view = await ui()
  const editor = view.controller.editor
  editor.commands.insertContent('First second')
  editor.commands.setTextSelection({ from: 1, to: 6 })
  editor.view.dispatch(closeHistory(editor.state.tr))
  const before = editor.state.doc
  const dialog = contextAction(view, 'font')
  expect(dialog).not.toBeNull()
  choose(dialog, 'appFontStyleLabel', translate('en', 'appFontBold'))
  click(button(dialog, 'appOk'))
  const marked: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.isText && node.marks.some((mark) => mark.type.name === 'bold')) marked.push(node.text!)
  })
  expect(marked.join('')).toBe('First')
  editor.commands.undo()
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('Docs root context Paragraph dialog applies to its captured paragraph and undoes', async () => {
  const view = await ui()
  const editor = view.controller.editor
  editor.commands.insertContent([
    { type: 'docParagraph', content: [{ type: 'text', text: 'First' }] },
    { type: 'docParagraph', content: [{ type: 'text', text: 'Second' }] },
  ])
  editor.commands.setTextSelection(1)
  editor.view.dispatch(closeHistory(editor.state.tr))
  const before = editor.state.doc
  const dialog = contextAction(view, 'paragraph')
  choose(dialog, 'appAlignment', translate('en', 'appAlignCenter'))
  click(button(dialog, 'appOk'))
  expect(editor.state.doc.firstChild!.attrs.align).toBe('center')
  expect(editor.state.doc.child(1).attrs.align).toBe(before.child(1).attrs.align)
  editor.commands.undo()
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('Docs root context Table Properties dialog updates the selected table and undoes', async () => {
  const view = await ui()
  const editor = view.controller.editor
  editor.commands.insertContent({
    type: 'docTable',
    content: [
      {
        type: 'docTableRow',
        content: [
          {
            type: 'docTableCell',
            content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Cell' }] }],
          },
        ],
      },
    ],
  })
  editor.commands.setTextSelection(4)
  editor.view.dispatch(closeHistory(editor.state.tr))
  const before = editor.state.doc
  const dialog = contextAction(view, 'tableProperties')
  expect(dialog?.getAttribute('aria-label')).toBe(translate('en', 'ribbonTableProperties'))
  click(dialog.querySelectorAll<HTMLInputElement>('input[name="table-align"]')[1])
  click(button(dialog, 'appOk'))
  expect(editor.state.doc.firstChild!.attrs.tblAlign).toBe('center')
  editor.commands.undo()
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('Docs header distance returns focus to the header at once so a later frame never takes it from the next control', async () => {
  const view = await ui()
  click(view.target.querySelector('[data-ribbon-tab="insert"]')!)
  click(button(view.target, 'ribbonHeader'))
  click(button(view.target, 'ribbonHfEditHeader'))
  await vi.waitFor(() => expect(view.controller.hfEditing?.kind).toBe('header'))
  const sub = view.controller.hfEditorRef.current!.editor
  sub.view.dom.focus()
  flushSync()
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  const focus = vi.spyOn(sub.view.dom, 'focus')
  const field = (key: StringKey) =>
    view.target.querySelector<HTMLInputElement>(`input[aria-label="${translate('en', key)}"]`)!
  const header = field('ribbonHfHeaderFromTop')
  header.focus()
  fill(header, '0.75 in')
  header.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  )
  flushSync()
  // the header has focus before the key handler returns
  expect(focus).toHaveBeenCalled()
  expect(view.controller.hfEditorRef.current?.editor).toBe(sub)
  // the user moves on before the next frame: no frame takes focus back
  const footer = field('ribbonHfFooterFromBottom')
  footer.focus()
  focus.mockClear()
  for (const frame of frames.splice(0)) frame(performance.now())
  expect(focus).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(footer)
  // a commit on leaving a box (Tab, a click) keeps focus where the user moved it
  fill(footer, '0.25 in')
  header.focus()
  flushSync()
  for (const frame of frames.splice(0)) frame(performance.now())
  expect(focus).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(header)
  const sections = readSections(await parseDocx((await view.controller.serializeDocument()).bytes))
  expect(sections.at(-1)?.settings).toMatchObject({ headerDist: 1080, footerDist: 360 })
})
