// SPDX-License-Identifier: Apache-2.0
import { documentEdits } from '@gladoffice/platform/document-edits'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import type { DocsHost } from '../src/web/host'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import Docs from '../src/web-svelte/Docs.svelte'
import { docsDialogs } from '../src/web-svelte/docs-dialogs'
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

// editors.md (Docs, First open): dialogs load when they first open.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
// each registry key with the module it loads (a Svelte dialog, or the list dialogs' actions),
// and the export it takes when not the default (the ribbon's unit parser)
const registry = [
  ...source('../src/web-svelte/docs-dialogs.ts').matchAll(
    /(\w+): lazyPart\(\(\) =>\s*import\('((?:\.{1,2}|@gladoffice)\/[\w/-]+(?:\.svelte)?)'\)(?:\.then\(\(\w+\) => \(\{ default: \w+\.(\w+) \}\)\))?,?\s*\)/g,
  ),
]
const parts = new Map(registry.map((match) => [match[1]!, match[2]!]))
const named = new Map(registry.map((match) => [match[1]!, match[3] ?? 'default']))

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
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/** Docs opened on a blank document */
async function openDocs() {
  const edits = documentEdits({ onDirty() {} })
  const host = {
    edits,
    changed: edits.changed,
    nobody: edits.nobody,
    initialFile: null,
    ready: () => () => {},
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    requestSave: vi.fn(),
    requestOpen: vi.fn(),
    requestNew: vi.fn(),
    openCopy: vi.fn(async () => {}),
    exportFile: vi.fn(async () => true),
    pickComparisonFile: async () => null,
    pickImage: async () => null,
    saveImageAs: async () => ({ ok: false }),
  } satisfies DocsHost
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const instance = mount(Docs, {
    target,
    props: { host, lang: 'en', onReady: (value: DocumentController) => (controller = value) },
  })
  cleanups.push(async () => {
    await unmount(instance)
    target.remove()
  })
  flushSync()
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0), {
    timeout: 15_000,
  })
  return { target, controller }
}

it('a dialog loads when it first opens and shows the same content once loaded', async () => {
  expect(docsDialogs.shortcuts.component).toBeUndefined()
  const { target, controller } = await openDocs()
  const dialog = () => target.querySelector('[data-shortcuts-dialog]')?.outerHTML
  controller.setShowShortcuts(true)
  flushSync()
  // not in the first open: it comes on the first open of the dialog
  expect(dialog()).toBeUndefined()
  await vi.waitFor(() => expect(dialog()).toBeDefined(), { timeout: 15_000 })
  expect(docsDialogs.shortcuts.component).toBeDefined()
  const first = dialog()
  controller.setShowShortcuts(false)
  flushSync()
  expect(dialog()).toBeUndefined()
  // a second open shows it at once, the same
  controller.setShowShortcuts(true)
  flushSync()
  expect(dialog()).toBe(first)
}, 60_000)

// after the test above, which needs the dialogs not yet loaded
it('no first-open module imports a dialog statically', () => {
  expect([...parts.keys()]).toEqual(Object.keys(docsDialogs))
  for (const file of [
    '../src/web-svelte/Docs.svelte',
    '../src/web-svelte/DocsDialogs.svelte',
    '../src/web-svelte/Ribbon.svelte',
    '../src/web-svelte/Clipboard.svelte',
    '../src/web-svelte/StyleGallery.svelte',
    '../src/web-svelte/StyleMenu.svelte',
    '../src/web/mount.ts',
  ]) {
    const text = source(file)
    // any value import of a registry module (type-only imports are erased)
    for (const dialog of parts.values())
      expect(text, `${file} imports ${dialog}`).not.toMatch(
        new RegExp(`^\\s*import (?!type ).+ from '${dialog.replaceAll('.', '\\.')}'`, 'm'),
      )
    expect(text).not.toMatch(/^import .* from '\.\/open-password'/m)
  }
})

it('visiting the Layout or References tab loads none of their dialogs', () => {
  // the dialogs bring the shared Select; they load when they first open
  for (const key of ['margins', 'paperSize', 'caption', 'source']) expect(parts.has(key)).toBe(true)
  for (const file of ['../src/web-svelte/Layout.svelte', '../src/web-svelte/References.svelte']) {
    const text = source(file)
    for (const dialog of parts.values())
      expect(text, `${file} imports ${dialog}`).not.toMatch(
        new RegExp(`^\\s*import (?!type ).+ from '${dialog.replaceAll('.', '\\.')}'`, 'm'),
      )
  }
})

it('each dialog loads as the very component it was before', async () => {
  for (const [key, part] of Object.entries(docsDialogs)) {
    const path = parts.get(key)!
    // the registry's own specifier, resolved from the registry's folder (a package's as it is)
    const specifier = path.startsWith('@') ? path : `../src/web-svelte/${path}`
    const module = (await import(/* @vite-ignore */ specifier)) as Record<string, unknown>
    const loaded = module[named.get(key)!]
    expect(loaded, key).toBeDefined()
    expect(await part.load(), key).toBe(loaded)
    expect(part.component, key).toBe(loaded)
  }
})

// The right-click menu is out of the first open and in the idle tier (shell-registry.ts,
// `likelyAfterOpen`); a right-click before the idle fetch loads it on use.
const menu = (target: HTMLElement) => target.querySelector('.ctx-item')
const rightClick = (controller: DocumentController, seq: number) =>
  controller.setCtxMenu({ x: 20, y: 20, seq, pos: 1 })
const realMenu = docsDialogs.contextMenu
/** the registry's menu part with a stand-in for its fetch (the browser's module loading) */
function menuFetch(importer: () => Promise<{ default: unknown }>) {
  const part = lazyPart(importer)
  ;(docsDialogs as { contextMenu: unknown }).contextMenu = part
  cleanups.push(async () => {
    ;(docsDialogs as { contextMenu: unknown }).contextMenu = realMenu
  })
  return part
}
const menuModule = () => import('../src/web-svelte/ContextMenu.svelte')

it('a right-click before the idle prefetch finishes still opens the menu', async () => {
  let arrive!: () => void
  const fetched = new Promise<void>((resolve) => (arrive = resolve))
  const part = menuFetch(async () => (await fetched, menuModule()))
  const { target, controller } = await openDocs()
  rightClick(controller, 1)
  flushSync()
  expect(part.component).toBeUndefined()
  expect(menu(target)).toBeNull()
  arrive()
  await vi.waitFor(() => expect(menu(target)).not.toBeNull(), { timeout: 15_000 })
}, 60_000)

it('a right-click while the menu loads drops the pending menu when the user moves on', async () => {
  let arrive!: () => void
  const fetched = new Promise<void>((resolve) => (arrive = resolve))
  const part = menuFetch(async () => (await fetched, menuModule()))
  const { target, controller } = await openDocs()
  rightClick(controller, 1)
  flushSync()
  // the user clicks back into the page, then types, before the menu has arrived
  controller.editor.view.dom.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  flushSync()
  expect(controller.ctxMenu).toBeNull()
  rightClick(controller, 2)
  flushSync()
  controller.editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }))
  flushSync()
  expect(controller.ctxMenu).toBeNull()
  arrive()
  await part.load()
  flushSync()
  expect(menu(target)).toBeNull()
}, 60_000)

it('a menu that arrives after an edit replaced the selection acts on nothing', async () => {
  let arrive!: () => void
  const fetched = new Promise<void>((resolve) => (arrive = resolve))
  menuFetch(async () => (await fetched, menuModule()))
  const { target, controller } = await openDocs()
  const editor = controller.editor
  editor.commands.insertContent('hello world')
  editor.commands.setTextSelection({ from: 1, to: 6 })
  // the menu key on the selection: the menu answers this selection
  const page = target.querySelector('.doc-page')!
  controller.onDocContextMenu({
    target: page,
    clientX: 0,
    clientY: 0,
    shiftKey: false,
    preventDefault() {},
  } as unknown as Parameters<DocumentController['onDocContextMenu']>[0])
  flushSync()
  expect(controller.ctxMenu).not.toBeNull()
  // an AI edit in flight replaces the selection before the menu's code arrives
  editor.commands.insertContent('replaced')
  editor.commands.setTextSelection({ from: 1, to: 9 })
  arrive()
  await vi.waitFor(() => expect(menu(target)).not.toBeNull(), { timeout: 15_000 })
  const cut = target.querySelector<HTMLButtonElement>('[data-menu-id="cut"]')!
  expect(cut.disabled).toBe(true)
}, 60_000)

it('a right-click on the caret, where Safari selected the word, opens the menu on that word', async () => {
  const { target, controller } = await openDocs()
  const editor = controller.editor
  editor.commands.insertContent('hello world')
  editor.commands.setTextSelection(7)
  editor.view.focus()
  // Safari on macOS selects the word under a right-click before the contextmenu event
  const text = editor.view.dom.querySelector('p')!.firstChild!
  editor.view.dom.ownerDocument.getSelection()!.setBaseAndExtent(text, 6, text, 11)
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 7, inside: -1 })
  Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [] })
  controller.onDocContextMenu({
    target: target.querySelector('.doc-page')!,
    button: 2,
    clientX: 30,
    clientY: 30,
    shiftKey: false,
    preventDefault() {},
  } as unknown as Parameters<DocumentController['onDocContextMenu']>[0])
  flushSync()
  const { from, to } = controller.ctxMenu!.state!.selection
  expect(editor.state.doc.textBetween(from, to)).toBe('world')
  expect(editor.state.selection.eq(controller.ctxMenu!.state!.selection)).toBe(true)
}, 60_000)

it('a right-click past the end of a line, where Safari selected the paragraph break, opens the menu on that paragraph', async () => {
  const { target, controller } = await openDocs()
  const editor = controller.editor
  editor.commands.insertContent('hello')
  editor.commands.splitBlock()
  editor.commands.insertContent('world')
  editor.commands.setTextSelection(3)
  editor.view.focus()
  // past the text the "word" Safari on macOS selects is the break to the next paragraph
  const [first, second] = editor.view.dom.querySelectorAll('p')
  editor.view.dom.ownerDocument
    .getSelection()!
    .setBaseAndExtent(first.firstChild!, 5, second.firstChild!, 0)
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 6, inside: -1 })
  Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [] })
  controller.onDocContextMenu({
    target: target.querySelector('.doc-page')!,
    button: 2,
    clientX: 30,
    clientY: 30,
    shiftKey: false,
    preventDefault() {},
  } as unknown as Parameters<DocumentController['onDocContextMenu']>[0])
  flushSync()
  const { from, to } = controller.ctxMenu!.state!.selection
  expect([from, to]).toEqual([6, 6])
}, 60_000)

it('a right-click takes what lay under the press, though the page moved before the menu (Windows)', async () => {
  const { target, controller } = await openDocs()
  const editor = controller.editor
  editor.commands.insertContent([
    { type: 'text', text: 'hello world' },
    {
      type: 'docInlineImage',
      attrs: { dataUrl: 'data:image/png;base64,AAAA', widthPx: 9, heightPx: 9, wrap: 'behind' },
    },
    {
      type: 'docInlineImage',
      attrs: { dataUrl: 'data:image/png;base64,BBBB', widthPx: 9, heightPx: 9 },
    },
  ])
  const picture = editor.view.dom.querySelector('img.doc-inline-img--behind')!
  const event = {
    target: target.querySelector('.doc-page')!,
    button: 2,
    clientX: 30,
    clientY: 30,
    shiftKey: false,
    preventDefault() {},
  } as unknown as Parameters<DocumentController['onDocContextMenu']>[0]
  const under = (elements: Element[], pos: number) => {
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => elements,
    })
    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos, inside: -1 })
  }
  under([picture], 3)
  controller.onDocMouseDown(event)
  under([], 8)
  // the hand moved a little before the release
  controller.onDocContextMenu({ ...event, clientX: 31, preventDefault() {} } as typeof event)
  flushSync()
  expect(editor.state.selection.toJSON()).toEqual({ type: 'node', anchor: 12 })
  // text beside it: the caret goes where the press was
  under([], 3)
  controller.onDocMouseDown(event)
  under([picture], 8)
  controller.onDocContextMenu(event)
  flushSync()
  expect(editor.state.selection.toJSON()).toEqual({ type: 'text', anchor: 3, head: 3 })
  const inline = editor.view.dom.querySelector('img.doc-inline-img:not(.doc-inline-img--behind)')!
  under([], 5)
  controller.onDocMouseDown(event)
  under([inline], 13)
  controller.onDocContextMenu({ ...event, target: inline, preventDefault() {} } as typeof event)
  flushSync()
  expect(editor.state.selection.toJSON()).toEqual({ type: 'text', anchor: 5, head: 5 })
  expect(controller.ctxMenu!.imageSrc).toBeNull()
  const link = document.createElement('a')
  link.setAttribute('href', 'https://example.com/')
  under([], 5)
  controller.onDocMouseDown({ ...event, target: link } as typeof event)
  controller.onDocContextMenu({ ...event, preventDefault() {} } as typeof event)
  flushSync()
  expect(controller.ctxMenu!.link).toEqual({ href: 'https://example.com/' })
}, 60_000)

it('a pending menu is dropped when the editor frame loses focus to the shell', async () => {
  let arrive!: () => void
  const fetched = new Promise<void>((resolve) => (arrive = resolve))
  const part = menuFetch(async () => (await fetched, menuModule()))
  const { target, controller } = await openDocs()
  rightClick(controller, 1)
  flushSync()
  // the user clicks the AI dock's composer in the shell: the frame sees only its blur
  controller.editor.view.dom.ownerDocument.defaultView!.dispatchEvent(new Event('blur'))
  flushSync()
  expect(controller.ctxMenu).toBeNull()
  const before = document.activeElement
  arrive()
  await part.load()
  flushSync()
  expect(menu(target)).toBeNull()
  expect(document.activeElement).toBe(before)
}, 60_000)

it('a newer right-click while the menu loads shows only its own menu, fetched once', async () => {
  let arrive!: () => void
  const fetched = new Promise<void>((resolve) => (arrive = resolve))
  const fetches = vi.fn()
  const part = menuFetch(async () => (fetches(), await fetched, menuModule()))
  const { target, controller } = await openDocs()
  rightClick(controller, 1)
  flushSync()
  controller.setCtxMenu({ x: 60, y: 40, seq: 2, pos: 1 })
  flushSync()
  arrive()
  await part.load()
  await vi.waitFor(() => expect(menu(target)).not.toBeNull())
  expect(controller.ctxMenu?.seq).toBe(2)
  expect(fetches).toHaveBeenCalledOnce()
}, 60_000)

it('a loaded menu opens at once and is not fetched again', async () => {
  const fetches = vi.fn()
  const part = menuFetch(async () => (fetches(), menuModule()))
  await part.load()
  const { target, controller } = await openDocs()
  rightClick(controller, 1)
  flushSync()
  expect(menu(target)).not.toBeNull()
  expect(fetches).toHaveBeenCalledOnce()
}, 60_000)

it('a failed menu load shows no broken menu and the next right-click tries again', async () => {
  let online = false
  const failed = vi.fn()
  const part = menuFetch(async () => {
    if (!online) throw (failed(), new Error('offline'))
    return menuModule()
  })
  const { target, controller } = await openDocs()
  rightClick(controller, 1)
  flushSync()
  await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce())
  await new Promise((resolve) => setTimeout(resolve, 0))
  flushSync()
  expect(menu(target)).toBeNull()
  expect(part.component).toBeUndefined()
  // back online: the next right-click loads it
  online = true
  rightClick(controller, 2)
  flushSync()
  await vi.waitFor(() => expect(menu(target)).not.toBeNull(), { timeout: 15_000 })
}, 60_000)
