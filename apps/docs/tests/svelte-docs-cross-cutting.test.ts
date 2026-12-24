// SPDX-License-Identifier: Apache-2.0
import { presetPrompt } from './docs-preset-prompt'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { closeHistory, undoDepth } from '@tiptap/pm/history'
import { unzipSync } from 'fflate'
import { LANGS, htmlDir, htmlLang, type Lang } from '@gladoffice/i18n'
import { platform, type EditorContext } from '@gladoffice/platform'
import { getLang, setModuleLang, translate } from '@gladoffice/docs-core/i18n/locale'
import Docs from '../src/web-svelte/Docs.svelte'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { commonApi } from '../src/web/shared'
import { AI_REWRITE_ACK_KEY } from '../src/web-svelte/review-props'
import { docsOpened, testHost } from './helpers/docs-host'

const cleanups: (() => void | Promise<void>)[] = []
const initialLang = getLang()
const rootAttributes = ['lang', 'dir', 'data-theme', 'data-doc-theme'].map((name) => ({
  name,
  value: document.documentElement.getAttribute(name),
}))
beforeEach(() => {
  localStorage.clear()
  document.documentElement.lang = 'en'
  document.documentElement.dir = 'ltr'
  document.documentElement.dataset.theme = 'light'
  delete document.documentElement.dataset.docTheme
  setModuleLang('en')
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('No network requests are allowed'))),
  )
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
  define(Range.prototype, 'getClientRects', () => [])
  define(Range.prototype, 'getBoundingClientRect', () => new DOMRect())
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
  vi.stubGlobal('matchMedia', () =>
    Object.assign(new EventTarget(), {
      matches: false,
      media: '(prefers-color-scheme: dark)',
    }),
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  expect(fetch).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setModuleLang(initialLang)
  for (const { name, value } of rootAttributes) {
    if (value === null) document.documentElement.removeAttribute(name)
    else document.documentElement.setAttribute(name, value)
  }
  document.body.replaceChildren()
})
async function settle() {
  flushSync()
  for (let index = 0; index < 8; index++) await tick()
  flushSync()
}
async function ui() {
  const context = {
    lang: 'en',
    platform: {
      settings: { get: async (_key: string, fallback: unknown) => fallback, set: vi.fn() },
    },
  } as unknown as EditorContext
  const common = commonApi(context)
  const host = testHost()
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const props = createComponentProps({
    host,
    lang: 'en' as Lang,
    aiAvailable: false,
    onReady: (value: DocumentController) => {
      controller = value
    },
  })
  const instance = mount(Docs, { target, props })
  // The shell owns document language and direction; the native root receives its live prop.
  const offLanguage = common.onLanguageChanged((lang) => {
    document.documentElement.lang = htmlLang(lang)
    document.documentElement.dir = htmlDir(lang)
    setModuleLang(lang)
    props.lang = lang
  })
  cleanups.push(async () => {
    offLanguage()
    await unmount(instance)
    common.dispose()
  })
  await settle()
  await docsOpened(controller)
  await settle()
  controller.editor.view.setProps({ handleScrollToSelection: () => true })
  function key(code: string, key: string, extra: KeyboardEventInit = {}, element?: HTMLElement) {
    const destination = element ?? controller.editor.view.dom
    destination.focus()
    const event = new KeyboardEvent('keydown', {
      code,
      key,
      bubbles: true,
      cancelable: true,
      ...extra,
    })
    destination.dispatchEvent(event)
    flushSync()
    return event
  }
  const content = () => {
    controller.editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { bidi: true, align: 'right' },
          content: [
            {
              type: 'text',
              text: 'Authored document color',
              marks: [
                {
                  type: 'docTextStyle',
                  attrs: { color: '123456', highlight: 'FFFF00', sizeHalfPoints: 24 },
                },
              ],
            },
          ],
        },
      ],
    })
    controller.editor.commands.setTextSelection({ from: 1, to: 9 })
    controller.editor.view.dispatch(closeHistory(controller.editor.state.tr))
    flushSync()
  }
  const dialog = () => target.querySelector<HTMLElement>('[role="dialog"]')
  return { controller, props, target, key, content, dialog }
}

/** the parts of a save, without the time of the save */
async function savedParts(controller: Awaited<ReturnType<typeof ui>>['controller']) {
  const parts = unzipSync((await controller.serializeDocument()).bytes)
  const core = new TextDecoder().decode(parts['docProps/core.xml'])
  const modified = /(<dcterms:modified[^>]*>)[^<]*/
  expect(core).toMatch(modified)
  return Object.assign<Record<string, Uint8Array>, object>(parts, {
    'docProps/core.xml': core.replace(modified, (_, tag: string) => tag),
  })
}

it('Docs native theme switching preserves authored content and serialized document parts', async () => {
  const view = await ui()
  view.content()
  const editor = view.controller.editor
  const before = editor.state.doc
  const selection = editor.state.selection
  const history = undoDepth(editor.state)
  const original = await savedParts(view.controller)
  const documentXml = new TextDecoder().decode(original['word/document.xml'])
  expect(documentXml).toContain('Authored document color')
  expect(documentXml).toContain('123456')
  expect(documentXml).toContain('w:bidi')
  for (const theme of ['dark', 'light', 'dark', 'light'] as const) {
    window.dispatchEvent(new CustomEvent('gladoffice-theme-changed', { detail: { theme } }))
    await settle()
    // the page stays white in both UI themes (docs/spec/shell.md, UI consistency)
    expect(view.target.querySelector('.workspace')?.classList.contains('page-dark')).toBe(false)
    expect(view.controller.themeDark).toBe(theme === 'dark')
    expect(view.controller.editor).toBe(editor)
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
    expect(undoDepth(editor.state)).toBe(history)
    expect(editor.view.dom.querySelector('[style*="color"]')?.getAttribute('style')).toContain(
      'rgb(18, 52, 86)',
    )
    expect(await savedParts(view.controller)).toEqual(original)
  }
})

it('Docs native live languages preserve the focused link draft and document direction', async () => {
  const view = await ui()
  view.content()
  const editor = view.controller.editor
  const before = editor.state.doc
  const selection = editor.state.selection
  const original = await savedParts(view.controller)
  expect(view.key('KeyK', 'k', { ctrlKey: true }).defaultPrevented).toBe(true)
  await settle()
  const dialog = view.dialog()!
  const address = dialog.querySelectorAll<HTMLInputElement>('input')[1]!
  address.focus()
  address.value = 'https://example.test/uncommitted'
  address.dispatchEvent(new Event('input', { bubbles: true }))
  address.setSelectionRange(8, 15)
  for (const lang of LANGS) {
    window.dispatchEvent(new CustomEvent('gladoffice-lang-changed', { detail: { lang } }))
    await settle()
    expect(document.documentElement.dir).toBe(htmlDir(lang))
    expect(view.dialog()).toBe(dialog)
    expect(document.activeElement).toBe(address)
    expect(address.value).toBe('https://example.test/uncommitted')
    expect([address.selectionStart, address.selectionEnd]).toEqual([8, 15])
    expect(view.target.querySelector('[data-ribbon-tab="home"]')?.textContent).toBe(
      translate(lang, 'ribbonTabHome'),
    )
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
    expect(editor.view.dom.firstElementChild?.getAttribute('style')).toContain('direction: rtl')
  }
  view.key('Escape', 'Escape', {}, address)
  await settle()
  expect(view.dialog()).toBeNull()
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(await savedParts(view.controller)).toEqual(original)
})

it.each([
  ['KeyL', 'l', 'align', null],
  ['KeyE', 'e', 'align', 'center'],
  ['KeyR', 'r', 'align', 'right'],
  ['KeyJ', 'j', 'align', 'justify'],
  ['Digit1', '1', 'lineSpacing', 1],
  ['Digit2', '2', 'lineSpacing', 2],
  ['Digit5', '5', 'lineSpacing', 1.5],
] as const)(
  'Docs native alignment and spacing shortcuts edit selected paragraphs with undo: %s',
  async (code, key, attribute, value) => {
    const view = await ui()
    view.controller.editor.commands.insertContent('Keyboard target')
    view.controller.editor.commands.selectAll()
    if (value === null)
      view.controller.editor.commands.updateAttributes('docParagraph', { align: 'right' })
    view.controller.editor.view.dispatch(closeHistory(view.controller.editor.state.tr))
    const before = view.controller.editor.state.doc
    expect(view.key(code, key, { ctrlKey: true }).defaultPrevented).toBe(true)
    expect(view.controller.editor.state.doc.firstChild?.attrs[attribute]).toBe(value)
    expect(view.controller.editor.getText()).toBe('Keyboard target')
    view.controller.editor.commands.undo()
    expect(view.controller.editor.state.doc.eq(before)).toBe(true)
  },
)

it.each([
  ['KeyD', 'd', false],
  ['KeyM', 'm', true],
  ['KeyK', 'k', false],
] as const)(
  'Docs native dialog shortcuts preserve their target and cancel without editing: %s',
  async (code, key, altKey) => {
    const view = await ui()
    view.content()
    const before = view.controller.editor.state.doc
    const selection = view.controller.editor.state.selection
    expect(view.key(code, key, { ctrlKey: true, altKey }).defaultPrevented).toBe(true)
    await settle()
    expect(view.dialog()).not.toBeNull()
    view.key('Escape', 'Escape', {}, view.dialog()!)
    await settle()
    expect(view.dialog()).toBeNull()
    expect(view.controller.editor.state.doc.eq(before)).toBe(true)
    expect(view.controller.editor.state.selection.eq(selection)).toBe(true)
  },
)

it('Docs native Ctrl+K opens Insert Hyperlink on the selection, and OK links exactly that selection, undoable and saved', async () => {
  const view = await ui()
  view.content()
  const editor = view.controller.editor
  const before = editor.state.doc
  const linked = () => {
    const found: { text: string; href: unknown }[] = []
    editor.state.doc.descendants((node) => {
      const mark = node.marks.find((m) => m.type.name === 'link')
      if (node.isText && mark) found.push({ text: node.text!, href: mark.attrs.href })
    })
    return found
  }
  expect(view.key('KeyK', 'k', { ctrlKey: true }).defaultPrevented).toBe(true)
  await settle()
  const dialog = view.dialog()!
  expect(dialog.getAttribute('aria-label')).toBe(translate('en', 'ribbonLinkInsertTitle'))
  const [text, address] = dialog.querySelectorAll<HTMLInputElement>('input')
  // the text to display is the selection the shortcut was pressed on
  expect(text!.value).toBe('Authored')
  address!.value = 'https://example.test/linked'
  address!.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  const ok = dialog.querySelector<HTMLButtonElement>('[data-command="dialog.insert-link"]')!
  expect(ok.textContent).toBe(translate('en', 'ribbonInsert'))
  ok.click()
  await settle()
  expect(view.dialog()).toBeNull()
  expect(linked()).toEqual([{ text: 'Authored', href: 'https://example.test/linked' }])
  expect(editor.state.doc.textContent).toBe('Authored document color')
  const parts = unzipSync((await view.controller.serializeDocument()).bytes)
  const documentXml = new TextDecoder().decode(parts['word/document.xml'])
  const rId = /<w:hyperlink [^>]*r:id="([^"]+)"[^>]*>(?:(?!<\/w:hyperlink>)[\s\S])*Authored/.exec(
    documentXml,
  )?.[1]
  expect(rId).toBeTruthy()
  expect(documentXml).not.toMatch(/<w:hyperlink [^>]*>(?:(?!<\/w:hyperlink>)[\s\S])*document color/)
  const rels = new TextDecoder().decode(parts['word/_rels/document.xml.rels'])
  expect(rels).toMatch(
    new RegExp(`<Relationship [^>]*Id="${rId}"[^>]*Target="https://example.test/linked"`),
  )
  editor.commands.undo()
  flushSync()
  expect(linked()).toEqual([])
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('Docs native editing shortcuts ignore composition form fields and read mode', async () => {
  const view = await ui()
  view.content()
  const before = view.controller.editor.state.doc
  view.key('KeyE', 'e', { ctrlKey: true, isComposing: true })
  expect(view.controller.editor.state.doc.eq(before)).toBe(true)
  view.key('KeyK', 'k', { ctrlKey: true })
  await settle()
  const input = view.dialog()!.querySelector<HTMLInputElement>('input')!
  view.key('KeyE', 'e', { ctrlKey: true }, input)
  expect(view.controller.editor.state.doc.eq(before)).toBe(true)
  view.key('Escape', 'Escape', {}, input)
  view.controller.setReadMode(true)
  await settle()
  view.key('KeyE', 'e', { ctrlKey: true })
  expect(view.controller.editor.state.doc.eq(before)).toBe(true)
})

it('Docs native F7 requires provider and permission and honors rewrite confirmation', async () => {
  const view = await ui()
  view.content()
  // The mount's dock launcher; F7 launches the trusted proofread preset through it.
  const launch = vi.fn(() => true)
  view.controller.setAgentLauncher(launch)
  const confirm = vi.spyOn(platform.dialogs, 'confirm').mockResolvedValue(false)
  view.key('F7', 'F7')
  expect(launch).not.toHaveBeenCalled()
  expect(confirm).not.toHaveBeenCalled()
  view.props.aiAvailable = true
  view.controller.setReadMode(true)
  await settle()
  view.key('F7', 'F7')
  expect(confirm).not.toHaveBeenCalled()
  view.controller.setReadMode(false)
  await settle()
  view.key('KeyK', 'k', { ctrlKey: true })
  await settle()
  const address = view.dialog()!.querySelectorAll<HTMLInputElement>('input')[1]!
  view.key('F7', 'F7', {}, address)
  expect(confirm).not.toHaveBeenCalled()
  view.key('Escape', 'Escape', {}, address)
  await settle()
  view.key('F7', 'F7', { isComposing: true })
  expect(confirm).not.toHaveBeenCalled()
  view.key('F7', 'F7')
  expect(confirm).toHaveBeenCalledOnce()
  expect(launch).not.toHaveBeenCalled()
  await settle()
  expect(localStorage.getItem(AI_REWRITE_ACK_KEY)).toBeNull()
  confirm.mockResolvedValue(true)
  view.key('F7', 'F7')
  await settle()
  expect(launch).toHaveBeenCalledExactlyOnceWith('send-preset', { presetId: 'docs.proofread' })
  expect(await presetPrompt('docs.proofread')).toBe(translate('en', 'ribbonEditorPrompt'))
  expect(localStorage.getItem(AI_REWRITE_ACK_KEY)).toBe('1')
  view.controller.setReadMode(true)
  await settle()
  view.key('F7', 'F7')
  expect(launch).toHaveBeenCalledOnce()
  view.controller.setReadMode(false)
  view.props.aiAvailable = false
  await settle()
  view.key('F7', 'F7')
  expect(launch).toHaveBeenCalledOnce()
})
