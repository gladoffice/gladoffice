// SPDX-License-Identifier: Apache-2.0
import './helpers/lazy-parts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import Ribbon from '../src/web-svelte/Ribbon.svelte'
import ContextMenu from '../src/web-svelte/ContextMenu.svelte'
import type { RibbonActions, RibbonProps, RibbonSlotHosts } from '../src/renderer/ribbon-props'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { ribbonProps } from './helpers/ribbon-props'
import { createDocumentCommands } from '../src/renderer/document-commands'
import type { PickImageResult } from '@gladoffice/docs-core/shared/ipc'
import { installCutoutCanvas, cutoutPng } from '../../../packages/cutout/tests/canvas'

vi.mock('react', () => {
  throw new Error('The complete Svelte Ribbon must not import React')
})
const imageEditorMock = vi.hoisted(() => ({ openImageEditor: vi.fn() }))
vi.mock('@gladoffice/image-editor', () => imageEditorMock)
// IS_MAC is read once, when the module loads; a test switches the platform before it mounts
const platform = vi.hoisted(() => ({ apple: false }))
vi.mock('@gladoffice/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/i18n')>()),
  get IS_MAC() {
    return platform.apple
  },
}))
const cleanups: (() => void | Promise<void>)[] = []
const observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = []
beforeEach(() => {
  imageEditorMock.openImageEditor.mockReset()
  platform.apple = false
  localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private entry: (typeof observers)[number]
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: new Set() }
        observers.push(this.entry)
      }
      observe(element: Element) {
        this.entry.targets.add(element)
      }
      unobserve(element: Element) {
        this.entry.targets.delete(element)
      }
      disconnect() {
        this.entry.targets.clear()
      }
    },
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  document.body.replaceChildren()
  observers.length = 0
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            {
              type: 'text',
              text: 'Ribbon target',
              marks: [{ type: 'docTextStyle', attrs: { sizeHalfPoints: 24 } }],
            },
          ],
        },
      ],
    },
  })
  editor.commands.selectAll()
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
function ui(overrides: Partial<RibbonProps> = {}) {
  const editor = overrides.editor ?? makeEditor()
  let actions: RibbonActions | null = null
  let hosts: RibbonSlotHosts | null = null
  const props: RibbonProps = createComponentProps({
    ...ribbonProps(editor, computeFormatState(editor)),
    lang: 'en',
    documentKey: {},
    active: true,
    pickImage: vi.fn().mockResolvedValue(null),
    windowCommands: {
      openNew: vi.fn().mockResolvedValue(undefined),
    },
    onActionsChange: (value: RibbonActions | null) => {
      actions = value
    },
    onSlotHosts: (value: RibbonSlotHosts | null) => {
      hosts = value
    },
    onFind: vi.fn(),
    onReplace: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Ribbon, { target, props })
  flushSync()
  let disposed = false
  const dispose = async () => {
    if (!disposed) {
      disposed = true
      await unmount(component)
    }
  }
  cleanups.unshift(dispose)
  const tab = (name: string) =>
    target.querySelector<HTMLButtonElement>(`[data-ribbon-tab="${name}"]`)!
  const select = async (name: string) => {
    tab(name).click()
    await settle()
  }
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) =>
        button.getAttribute('aria-label') === translate(props.lang, key) ||
        button.textContent?.trim() === translate(props.lang, key) ||
        button.querySelector(':scope > span:first-child')?.textContent?.trim() ===
          translate(props.lang, key),
    )!
  const snapshot = (patch: Partial<RibbonProps['formatState']>) => {
    props.formatState = { ...props.formatState, ...patch }
    flushSync()
  }
  return {
    props,
    target,
    tab,
    select,
    button,
    snapshot,
    dispose,
    actions: () => actions,
    hosts: () => hosts,
  }
}
async function settle() {
  for (let index = 0; index < 12; index++) await tick()
}
function press(key: string, options: KeyboardEventInit = {}, target: EventTarget = window) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
  target.dispatchEvent(event)
  flushSync()
  return event
}
it('mounts the complete ribbon without React and exposes stable slot hosts', async () => {
  const view = ui()
  expect(view.target.querySelector('.docs-ribbon')).not.toBeNull()
  expect(view.tab('home').getAttribute('aria-selected')).toBe('true')
  expect(view.target.querySelector('.gladoffice-file-menu-trigger')).not.toBeNull()
  const hosts = view.hosts()!
  hosts.quickActions.textContent = 'Host quick action'
  view.props.lang = 'fr'
  await settle()
  expect(view.hosts()).toBe(hosts)
  expect(hosts.quickActions.textContent).toBe('Host quick action')
  await view.dispose()
  expect(view.hosts()).toBeNull()
  expect(view.actions()).toBeNull()
})
it('preserves regular and contextual tab transitions and explicit tab requests', async () => {
  const view = ui()
  await view.select('insert')
  view.snapshot({ inTable: true })
  await settle()
  expect(view.tab('tableDesign')).not.toBeNull()
  expect(view.tab('insert').getAttribute('aria-selected')).toBe('true')
  view.props.tabRequest = { tab: 'tableDesign', nonce: 1 }
  await settle()
  expect(view.tab('tableDesign').getAttribute('aria-selected')).toBe('true')
  view.snapshot({ inTable: false })
  await settle()
  expect(view.tab('insert').getAttribute('aria-selected')).toBe('true')
  view.snapshot({ imageSelected: true })
  await settle()
  expect(view.tab('pictureFormat').getAttribute('aria-selected')).toBe('true')
  await view.select('review')
  view.snapshot({ imageSelected: false })
  await settle()
  expect(view.tab('review').getAttribute('aria-selected')).toBe('true')
  view.props.tabRequest = { tab: 'layout', nonce: 2 }
  await settle()
  expect(view.tab('layout').getAttribute('aria-selected')).toBe('true')
})
it('keeps shape context through subeditor focus and restores the last regular tab', async () => {
  const view = ui()
  await view.select('references')
  view.snapshot({ textboxSelected: true })
  await settle()
  expect(view.tab('shapeFormat').getAttribute('aria-selected')).toBe('true')
  view.snapshot({ sub: makeEditor() })
  await settle()
  expect(view.tab('shapeFormat').getAttribute('aria-selected')).toBe('true')
  view.snapshot({ textboxSelected: false, sub: null })
  await settle()
  expect(view.tab('references').getAttribute('aria-selected')).toBe('true')
})
it('resets drawing tools when leaving Draw', async () => {
  const onInkTool = vi.fn()
  const view = ui({ onInkTool })
  await view.select('draw')
  view.props.inkTool = 'pen'
  await settle()
  expect(onInkTool).not.toHaveBeenCalled()
  await view.select('home')
  expect(onInkTool).toHaveBeenCalledWith('select')
})
it('preserves collapse and compact preferences and keyboard shortcuts', async () => {
  localStorage.setItem('gladoffice.docs.ribbonCollapsed', '1')
  const view = ui()
  const root = view.target.querySelector<HTMLElement>('.docs-ribbon')!
  expect(root.dataset.density).toBe('collapsed')
  await view.select('insert')
  expect(root.dataset.density).toBe('full')
  press('F1', { ctrlKey: true })
  expect(root.dataset.density).toBe('collapsed')
  press('F1', { ctrlKey: true, repeat: true })
  expect(root.dataset.density).toBe('collapsed')
  press('k', { code: 'KeyK', ctrlKey: true, altKey: true })
  expect(root.dataset.density).toBe('compact')
  expect(localStorage.getItem('gladoffice.docs.ribbonCollapsed')).toBe('compact')
  press('F1', { ctrlKey: true, isComposing: true })
  expect(root.dataset.density).toBe('compact')
})
it('scrolls a keyboard-focused tab into the narrow tab strip in both directions', async () => {
  const scrolled: [string | null, unknown][] = []
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value(this: HTMLElement, options: unknown) {
      scrolled.push([this.dataset.ribbonTab ?? null, options])
    },
  })
  // jsdom's input-modality heuristic depends on earlier events; pin it per step.
  let keyboard = false
  const original = Element.prototype.matches
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
    this: Element,
    selector: string,
  ) {
    if (selector !== ':focus-visible') return original.call(this, selector)
    return keyboard && document.activeElement === this
  })
  cleanups.push(() => {
    delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
  })
  const nearest = { block: 'nearest', inline: 'nearest' }
  for (const lang of ['en', 'ar'] as const) {
    const view = ui({ lang })
    scrolled.length = 0
    const tabs = [...view.target.querySelectorAll<HTMLElement>('[data-ribbon-tab]')]
    const last = tabs.at(-1)!.dataset.ribbonTab!
    // Mouse focus must not scroll the tab away from the pointer.
    keyboard = false
    view.tab('insert').focus()
    expect(scrolled).toEqual([])
    keyboard = true
    press('End', {}, view.tab('insert'))
    expect(document.activeElement).toBe(view.tab(last))
    press('Home', {}, view.tab(last))
    expect(document.activeElement).toBe(view.tab('home'))
    expect(scrolled).toEqual([
      [last, nearest],
      ['home', nearest],
    ])
    await view.dispose()
  }
})
it('keeps persistent font actions alive across tabs and clears them on disposal', async () => {
  const view = ui()
  const actions = view.actions()!
  await view.select('review')
  actions.stepFontSize(1)
  expect(view.props.editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(28)
  view.props.formatState = computeFormatState(view.props.editor)
  await settle()
  actions.nudgeFontSize(-1)
  await vi.waitFor(() =>
    expect(view.props.editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(26),
  )
  await view.dispose()
  const doc = view.props.editor.state.doc
  actions.stepFontSize(1)
  expect(view.props.editor.state.doc).toBe(doc)
  expect(view.actions()).toBeNull()
})
it('preserves all live-language labels focused inputs and drafts', async () => {
  const view = ui()
  const font = view.target.querySelector<HTMLInputElement>('.rb-font-family')!
  font.focus()
  font.value = 'Root font draft'
  font.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
  await settle()
  font.setSelectionRange(2, 5)
  for (const lang of LANGS) {
    view.props.lang = lang
    await settle()
    expect(document.activeElement).toBe(font)
    expect(font.value).toBe('Root font draft')
    expect(font.selectionStart).toBe(2)
    expect(view.tab('home').textContent).toBe(translate(lang, 'ribbonTabHome'))
  }
})
it('routes Home editing commands to the active editor', async () => {
  const view = ui()
  view.button('ribbonFind').click()
  expect(view.props.onFind).toHaveBeenCalledOnce()
  view.button('ribbonReplace').click()
  expect(view.props.onReplace).toHaveBeenCalledOnce()
  const sub = makeEditor()
  sub.commands.setTextSelection(2)
  view.snapshot({ sub })
  view.button('ribbonSelectAll').click()
  expect(sub.state.selection.from).toBe(0)
  expect(sub.state.selection.to).toBe(sub.state.doc.content.size)
})
it('does not claim shortcuts or mutate from an inactive ribbon', async () => {
  const view = ui({ active: false })
  const original = view.props.editor.state.doc
  view.actions()?.stepFontSize(1)
  expect(view.props.editor.state.doc).toBe(original)
  const event = press('F1', { ctrlKey: true })
  expect(event.defaultPrevented).toBe(false)
})
it('dismisses only the owning dropdown and preserves a trigger toggle', async () => {
  const first = ui()
  const second = ui()
  await first.select('review')
  await second.select('review')
  first.button('ribbonRevDisplay').click()
  await settle()
  const opener = first.button('ribbonRevDisplay')
  opener.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  expect(opener.getAttribute('aria-expanded')).toBe('true')
  opener.click()
  await settle()
  expect(first.target.querySelector('[data-rb-panel]')).toBeNull()
  opener.click()
  await settle()
  second.button('ribbonRevDisplay').click()
  await settle()
  second.target
    .querySelector('[data-rb-panel]')!
    .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  await settle()
  expect(first.target.querySelector('[data-rb-panel]')).toBeNull()
  expect(second.target.querySelector('[data-rb-panel]')).not.toBeNull()
})
it('fences font stepping and painter after permission loss and document replacement', async () => {
  const view = ui()
  const painter =
    view.target.querySelector<HTMLButtonElement>(
      '[data-tip="' + translate('en', 'ribbonPainterTip') + '"]',
    ) ??
    [...view.target.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.getAttribute('aria-label')?.includes(translate('en', 'ribbonPainterTip')),
    )
  expect(painter).toBeDefined()
  painter!.click()
  expect(view.props.editor.view.dom.classList.contains('doc-painter-cursor')).toBe(true)
  view.props.readMode = true
  await settle()
  expect(view.props.editor.view.dom.classList.contains('doc-painter-cursor')).toBe(false)
  const before = view.props.editor.state.doc
  view.actions()!.stepFontSize(1)
  expect(view.props.editor.state.doc).toBe(before)
  view.props.readMode = false
  await settle()
  vi.useFakeTimers()
  view.actions()!.stepFontSize(1)
  view.actions()!.stepFontSize(1)
  const applied = view.props.editor.state.doc
  view.props.documentKey = {}
  await settle()
  vi.advanceTimersByTime(400)
  expect(view.props.editor.state.doc).toBe(applied)
})
it('reuses injected File commands and preserves their error reporting', async () => {
  const print = vi.fn()
  const failure = new Error('export failed')
  const onError = vi.fn()
  const commands = createDocumentCommands({
    hasDocument: () => true,
    print,
    exportHtml: () => Promise.reject(failure),
    preferences: vi.fn(),
    shortcuts: vi.fn(),
    zoom: vi.fn(),
    canIndent: () => false,
    hangingIndent: () => false,
  })
  const view = ui({ documentCommands: commands, onError })
  const openMenu = async () => {
    view.target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    await settle()
  }
  await openMenu()
  view.button('appPrintTitle').click()
  expect(print).toHaveBeenCalledOnce()
  await settle()
  await openMenu()
  view.button('appExport').click()
  await settle()
  view.button('appExportHtmlSingle').click()
  await settle()
  expect(onError).toHaveBeenCalledWith(failure)
})
it('hides AI without a provider and cancels stale actions after removal in every tab', async () => {
  const onAiPreset = vi.fn()
  const view = ui({ onAiPreset })
  for (const tab of ['home', 'review', 'view']) {
    if (tab !== 'home') await view.select(tab)
    expect(view.target.querySelector('.gladoffice-ai, .ai-entry')).toBeNull()
  }
  // the device translates a document without one (docs/spec/translate-offline.md)
  await view.select('review')
  view.button('ribbonTranslate').click()
  await settle()
  const commands = [...view.target.querySelectorAll<HTMLElement>('[data-rb-panel] button')]
  expect(commands.map((button) => button.dataset.command)).toEqual(['review.translate-document'])
  view.button('ribbonTranslate').click()
  await settle()
  view.props.aiAvailable = true
  // the panel opens from the shell's AI button and its chips carry Summarize, Polish and
  // Format: Home and View have no AI control of their own (docs/spec/editors.md, Docs)
  for (const tab of ['home', 'view']) {
    await view.select(tab)
    expect(view.target.querySelector('.gladoffice-ai, .ai-entry'), tab).toBeNull()
  }
  await view.select('review')
  view.button('ribbonTranslate').click()
  await settle()
  const translation = view.target.querySelector<HTMLButtonElement>('[data-rb-panel] button')!
  const before = onAiPreset.mock.calls.length
  view.props.aiAvailable = false
  translation.click()
  await settle()
  expect(view.target.querySelector('[data-rb-panel]')).toBeNull()
  expect(onAiPreset).toHaveBeenCalledTimes(before)
  expect(view.target.querySelector('.gladoffice-ai')).toBeNull()
})
it('Translate waits for a provider in a build without the translate pack', async () => {
  vi.stubGlobal('__GLADOFFICE_TRANSLATE__', 'off')
  const view = ui()
  await view.select('review')
  expect(view.target.querySelector('[data-command="review.translate"]')).toBeNull()
  view.props.aiAvailable = true
  await settle()
  view.button('ribbonTranslate').click()
  await settle()
  const item = view.target.querySelector('[data-command="review.translate-document"]')!
  expect(item.classList.contains('gladoffice-ai-direct')).toBe(true)
  vi.unstubAllGlobals()
})
it('uses injected Insert image and View window capabilities without desktop globals', async () => {
  vi.stubGlobal('desktop', undefined)
  const pickImage = vi.fn().mockResolvedValue(null)
  const view = ui({ pickImage })
  await view.select('insert')
  // Insert › Image is a menu; its Upload image… row picks the file (docs-insert-ui.md, Picture)
  view.button('ribbonPicture').click()
  await settle()
  expect(pickImage).not.toHaveBeenCalled()
  view.target.querySelector<HTMLButtonElement>('[data-command="insert.Picture.upload"]')!.click()
  await settle()
  expect(pickImage).toHaveBeenCalledOnce()
  await view.select('view')
  view.button('ribbonNewTab').click()
  await settle()
  expect(view.props.windowCommands.openNew).toHaveBeenCalledOnce()
})
it('compacts before folding and restores original group nodes and keyboard focus', async () => {
  const view = ui()
  const body = view.target.querySelector<HTMLElement>('.ribbon-body')!
  const root = view.target.querySelector<HTMLElement>('.docs-ribbon')!
  const groups = [...view.target.querySelectorAll<HTMLElement>('.ribbon-group')]
  let width = 220
  Object.defineProperty(body, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(body, 'scrollWidth', {
    configurable: true,
    get: () =>
      groups.filter((group) => !group.classList.contains('docs-ribbon-group-folded')).length *
        (root.dataset.autoCompact === 'true' ? 100 : 200) +
      view.target.querySelectorAll('[data-ribbon-fold]').length * 20,
  })
  window.dispatchEvent(new Event('resize'))
  await settle()
  expect(root.dataset.autoCompact).toBe('true')
  const folds = [...view.target.querySelectorAll<HTMLButtonElement>('[data-ribbon-fold]')]
  expect(folds.length).toBeGreaterThan(0)
  const launcher = folds[0]
  launcher.focus()
  launcher.click()
  await settle()
  const group = document.getElementById(launcher.getAttribute('aria-controls')!)!
  expect(group.dataset.ribbonGroup).toBe(launcher.dataset.ribbonFold)
  expect(launcher.getAttribute('aria-expanded')).toBe('true')
  expect(group.contains(document.activeElement)).toBe(true)
  press('Escape')
  await settle()
  expect(launcher.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(launcher)
  width = 2000
  window.dispatchEvent(new Event('resize'))
  await settle()
  expect(root.dataset.autoCompact).toBe('false')
  expect(view.target.querySelector('[data-ribbon-fold]')).toBeNull()
  expect([...view.target.querySelectorAll('.ribbon-group')]).toEqual(groups)
})

it('keeps the focus on a fold button when the ribbon is measured again', async () => {
  const view = ui()
  const body = view.target.querySelector<HTMLElement>('.ribbon-body')!
  const groups = [...view.target.querySelectorAll<HTMLElement>('.ribbon-group')]
  Object.defineProperty(body, 'clientWidth', { configurable: true, value: 220 })
  Object.defineProperty(body, 'scrollWidth', {
    configurable: true,
    get: () =>
      groups.filter((group) => !group.classList.contains('docs-ribbon-group-folded')).length * 100,
  })
  const measureAgain = () => window.dispatchEvent(new Event('resize'))
  measureAgain()
  await settle()
  const group = view.target.querySelector<HTMLElement>('.ribbon-group-styles')!
  const launcher = () =>
    view.target.querySelector<HTMLButtonElement>(`[data-ribbon-fold][aria-controls="${group.id}"]`)
  launcher()!.click()
  await settle()
  press('Escape')
  await settle()
  const before = launcher()!
  expect(document.activeElement).toBe(before)
  // a second one starts before the first has ended
  measureAgain()
  await tick()
  measureAgain()
  await settle()
  expect(launcher()).not.toBe(before)
  expect(document.activeElement).toBe(launcher())

  // the focus is never taken from where the user has put it since
  const elsewhere = document.body.appendChild(document.createElement('input'))
  measureAgain()
  await tick()
  elsewhere.focus()
  await settle()
  expect(document.activeElement).toBe(elsewhere)
})

it.each([
  ['home', 'home.find', 'onFind'],
  ['review', 'review.ribbonShowComments', 'onShowComments'],
] as const)(
  'closes a folded group when a button in it opens a panel: %s',
  async (tab, id, prop) => {
    const open = vi.fn()
    const view = ui({ [prop]: open })
    // a press on the tab shown would collapse the ribbon
    if (tab !== 'home') await view.select(tab)
    const body = view.target.querySelector<HTMLElement>('.ribbon-body')!
    Object.defineProperty(body, 'clientWidth', { configurable: true, value: 20 })
    Object.defineProperty(body, 'scrollWidth', {
      configurable: true,
      get: () =>
        view.target.querySelectorAll('.ribbon-group:not(.docs-ribbon-group-folded)').length * 100,
    })
    window.dispatchEvent(new Event('resize'))
    const button = view.target.querySelector<HTMLElement>(`[data-command="${id}"]`)!
    const group = button.closest<HTMLElement>('.ribbon-group')!
    const fold = await vi.waitFor(() => {
      const found = view.target.querySelector<HTMLButtonElement>(
        `[data-ribbon-fold][aria-controls="${group.id}"]`,
      )
      expect(found).not.toBeNull()
      return found!
    })
    // folding goes on group by group
    for (let i = 0; i < 4; i++) await settle()
    fold.click()
    await settle()
    expect(group.classList.contains('docs-ribbon-group-open')).toBe(true)
    button.click()
    await settle()
    expect(open).toHaveBeenCalledOnce()
    expect(group.classList.contains('docs-ribbon-group-open')).toBe(false)
  },
)

it('keeps the folded Styles toggle usable until Escape returns focus to its launcher', async () => {
  const onShowStylesPane = vi.fn()
  const view = ui({ onShowStylesPane })
  const before = view.props.editor.state.doc.toJSON()
  const body = view.target.querySelector<HTMLElement>('.ribbon-body')!
  const root = view.target.querySelector<HTMLElement>('.docs-ribbon')!
  const groups = [...view.target.querySelectorAll<HTMLElement>('.ribbon-group')]
  Object.defineProperty(body, 'clientWidth', { configurable: true, value: 220 })
  Object.defineProperty(body, 'scrollWidth', {
    configurable: true,
    get: () =>
      groups.filter((group) => !group.classList.contains('docs-ribbon-group-folded')).length *
        (root.dataset.autoCompact === 'true' ? 100 : 200) +
      view.target.querySelectorAll('[data-ribbon-fold]').length * 20,
  })
  window.dispatchEvent(new Event('resize'))
  await settle()
  const group = view.target.querySelector<HTMLElement>('.ribbon-group-styles')!
  const launcher = view.target.querySelector<HTMLButtonElement>(
    `[data-ribbon-fold][aria-controls="${group.id}"]`,
  )!
  launcher.click()
  await settle()
  const toggle = group.querySelector<HTMLButtonElement>('.rb-styles-pane')!
  toggle.click()
  await settle()
  expect(onShowStylesPane).toHaveBeenLastCalledWith(true)
  expect(launcher.getAttribute('aria-expanded')).toBe('true')
  view.props.showStylesPane = true
  await settle()
  toggle.click()
  await settle()
  expect(onShowStylesPane).toHaveBeenLastCalledWith(false)
  expect(launcher.getAttribute('aria-expanded')).toBe('true')
  press('Escape')
  await settle()
  expect(launcher.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(launcher)
  expect(view.props.editor.state.doc.toJSON()).toEqual(before)
})

it('Escape closes Change Case and the list gallery inside a phone fold and keeps the fold', async () => {
  const view = ui()
  const body = view.target.querySelector<HTMLElement>('.ribbon-body')!
  const root = view.target.querySelector<HTMLElement>('.docs-ribbon')!
  const groups = [...view.target.querySelectorAll<HTMLElement>('.ribbon-group')]
  Object.defineProperty(body, 'clientWidth', { configurable: true, value: 220 })
  Object.defineProperty(body, 'scrollWidth', {
    configurable: true,
    get: () =>
      groups.filter((group) => !group.classList.contains('docs-ribbon-group-folded')).length *
        (root.dataset.autoCompact === 'true' ? 100 : 200) +
      view.target.querySelectorAll('[data-ribbon-fold]').length * 20,
  })
  window.dispatchEvent(new Event('resize'))
  await settle()
  const cases: [string, string][] = [
    ['[data-font-group]', `button[aria-label="${translate('en', 'ribbonChangeCase')}"]`],
    ['[data-paragraph-group]', '[data-paragraph-menu="bulletLib"]'],
  ]
  for (const [groupSelector, openerSelector] of cases) {
    const group = view.target
      .querySelector<HTMLElement>(groupSelector)!
      .closest<HTMLElement>('.ribbon-group')!
    const launcher = view.target.querySelector<HTMLButtonElement>(
      `[data-ribbon-fold][aria-controls="${group.id}"]`,
    )!
    launcher.click()
    await settle()
    expect(launcher.getAttribute('aria-expanded'), groupSelector).toBe('true')
    const opener = group.querySelector<HTMLButtonElement>(openerSelector)!
    opener.click()
    await settle()
    expect(group.querySelector('[data-rb-panel]'), openerSelector).not.toBeNull()
    // a pointer press keeps focus where it was: in the fold, or in the document
    for (const where of ['fold', 'document'] as const) {
      if (where === 'document') {
        opener.click()
        await settle()
        expect(group.querySelector('[data-rb-panel]'), openerSelector).not.toBeNull()
      }
      const focused = where === 'fold' ? document.activeElement! : view.props.editor.view.dom
      if (where === 'document') (focused as HTMLElement).focus()
      press('Escape', {}, focused)
      await settle()
      expect(group.querySelector('[data-rb-panel]'), `${openerSelector} ${where}`).toBeNull()
      expect(launcher.getAttribute('aria-expanded'), `${groupSelector} ${where}`).toBe('true')
    }
    press('Escape', {}, document.activeElement!)
    await settle()
    expect(launcher.getAttribute('aria-expanded'), groupSelector).toBe('false')
  }
})

it('supports controlled dropdowns and closes them on Escape blur and document changes', async () => {
  const changed = vi.fn((value: string | null) => {
    view.props.dropdown = value
  })
  const view = ui({ dropdown: null, onDropdownChange: changed })
  await view.select('review')
  const opener = view.button('ribbonRevDisplay')
  opener.click()
  await settle()
  expect(changed).toHaveBeenLastCalledWith('revDisplay')
  expect(view.target.querySelector('[data-rb-panel]')).not.toBeNull()
  press('Escape')
  await settle()
  expect(view.props.dropdown).toBeNull()
  expect(document.activeElement).toBe(opener)
  opener.click()
  await settle()
  window.dispatchEvent(new Event('blur'))
  await settle()
  expect(view.props.dropdown).toBeNull()
  opener.click()
  await settle()
  view.props.documentKey = {}
  await settle()
  expect(view.props.dropdown).toBeNull()
})
it('closes a dropdown on an Escape in the document, which ProseMirror has prevented', async () => {
  const changed = vi.fn((value: string | null) => {
    view.props.dropdown = value
  })
  const view = ui({ dropdown: null, onDropdownChange: changed })
  await view.select('design')
  const opener = view.button('ribbonPageColor')
  opener.click()
  await settle()
  expect(view.props.dropdown).toBe('pagecolor')
  const dom = view.props.editor.view.dom as HTMLElement
  dom.focus()
  const event = press('Escape', { keyCode: 27 }, dom)
  expect(event.defaultPrevented).toBe(true)
  await settle()
  expect(view.props.dropdown).toBeNull()
  expect(document.activeElement).toBe(opener)
})
it('honors a request nonce once and preserves manual tab choice across identical rerenders', async () => {
  const view = ui({ tabRequest: { tab: 'layout', nonce: 10 } })
  await settle()
  await view.select('references')
  view.props.tabRequest = { tab: 'layout', nonce: 10 }
  await settle()
  expect(view.tab('references').getAttribute('aria-selected')).toBe('true')
  view.props.tabRequest = { tab: 'layout', nonce: 11 }
  await settle()
  expect(view.tab('layout').getAttribute('aria-selected')).toBe('true')
})
it('preserves same-document raw identity and cancels a menu on a real document switch', async () => {
  const view = ui()
  const field = view.target.querySelector<HTMLInputElement>('.rb-font-family')!
  field.focus()
  field.value = 'Persistent draft'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  Object.assign(view.props, {
    documentKey: view.props.documentKey,
    formatState: { ...view.props.formatState },
  })
  await settle()
  expect(field.value).toBe('Persistent draft')
  expect(document.activeElement).toBe(field)
  expect(field.disabled).toBe(false)
  view.props.documentKey = {}
  await settle()
  expect(view.target.querySelector('[data-rb-panel]')).toBeNull()
  expect(field.value).not.toBe('Persistent draft')
})
it('restores header-footer context without overriding a manually selected regular tab', async () => {
  const view = ui()
  await view.select('layout')
  view.props.hfEditing = {
    kind: 'header',
    section: 0,
    sectionCount: 1,
    variant: 'default',
    linked: null,
    headerDistTwips: 720,
    footerDistTwips: 720,
    titlePg: false,
    evenOddHf: false,
  }
  await settle()
  expect(view.tab('headerFooter').getAttribute('aria-selected')).toBe('true')
  await view.select('review')
  view.props.hfEditing = null
  await settle()
  expect(view.tab('review').getAttribute('aria-selected')).toBe('true')
})
function imageEditor() {
  const editor = makeEditor()
  editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docProtected',
        attrs: {
          blockType: 'image',
          docxIndex: 0,
          imageDataUrl: 'data:image/png;base64,b3JpZ2luYWw=',
          imageWidthPx: 200,
          imageHeightPx: 100,
        },
      },
      { type: 'docParagraph' },
    ],
  })
  editor.commands.setNodeSelection(0)
  return editor
}
it.each(['Picture tab', 'picture right-click'] as const)(
  'Docs %s removes the background through the shared dialog and undo restores the picture',
  async (entry) => {
    const { paints } = installCutoutCanvas()
    const editor = imageEditor()
    const before = editor.getJSON()
    const view = ui({ editor })
    await settle()
    if (entry === 'Picture tab') view.button('ribbonRemoveBg').click()
    else {
      const host = document.body.appendChild(document.createElement('div'))
      let closed = false
      const dispose = async () => {
        if (closed) return
        closed = true
        await unmount(menu)
      }
      const menu = flushSync(() =>
        mount(ContextMenu, {
          target: host,
          props: {
            editor,
            lang: 'en',
            menu: { x: 5, y: 5, imageSrc: editor.state.doc.firstChild!.attrs.imageDataUrl },
            onClose: () => void dispose(),
            onRemoveBackground: () => view.actions()!.removeBackground(),
            onEditPicture: vi.fn(),
            onFontDialog: vi.fn(),
            onParagraphDialog: vi.fn(),
            onLink: vi.fn(),
            onNewComment: vi.fn(),
            onViewImage: vi.fn(),
            onSaveImageAs: vi.fn(),
            onAiPreset: vi.fn(),
          },
        }),
      )
      cleanups.push(dispose)
      flushSync(() =>
        host.querySelector<HTMLButtonElement>('[data-menu-id="removeBackground"]')!.click(),
      )
    }
    await vi.waitFor(() =>
      expect(document.querySelector('[data-cutout-method="colour"]')).not.toBeNull(),
    )
    flushSync(() =>
      document.querySelector<HTMLButtonElement>('[data-cutout-method="colour"]')!.click(),
    )
    expect(paints.at(-1)!.data[3]).toBe(0)
    expect(paints.at(-1)!.data[23]).toBe(255)
    flushSync(() => document.querySelector<HTMLButtonElement>('[data-cutout-apply]')!.click())
    await vi.waitFor(() => expect(editor.state.doc.firstChild!.attrs.imageDataUrl).toBe(cutoutPng))
    expect(editor.commands.undo()).toBe(true)
    expect(editor.getJSON()).toEqual(before)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.state.doc.firstChild!.attrs.imageDataUrl).toBe(cutoutPng)
  },
)
it('Docs picture right-click edits the picture and undo restores it', async () => {
  installCutoutCanvas()
  const editor = imageEditor()
  const before = editor.getJSON()
  const view = ui({ editor })
  await settle()
  const rightClickEdit = () => {
    const host = document.body.appendChild(document.createElement('div'))
    const menu = flushSync(() =>
      mount(ContextMenu, {
        target: host,
        props: {
          editor,
          lang: 'en',
          menu: { x: 5, y: 5, imageSrc: editor.state.doc.firstChild!.attrs.imageDataUrl },
          onClose: vi.fn(),
          onRemoveBackground: vi.fn(),
          onEditPicture: () => view.actions()!.editPicture(),
          onFontDialog: vi.fn(),
          onParagraphDialog: vi.fn(),
          onLink: vi.fn(),
          onNewComment: vi.fn(),
          onViewImage: vi.fn(),
          onSaveImageAs: vi.fn(),
          onAiPreset: vi.fn(),
        },
      }),
    )
    cleanups.push(() => unmount(menu))
    const item = host.querySelector<HTMLButtonElement>('[data-menu-id="editPicture"]')!
    expect(item.textContent).toContain('Edit image')
    flushSync(() => item.click())
  }
  // Cancel changes nothing
  imageEditorMock.openImageEditor.mockResolvedValueOnce(null)
  rightClickEdit()
  await vi.waitFor(() => expect(imageEditorMock.openImageEditor).toHaveBeenCalledTimes(1))
  await settle()
  expect(editor.getJSON()).toEqual(before)
  // Apply replaces the picture in one undo step
  imageEditorMock.openImageEditor.mockResolvedValueOnce({
    blob: new Blob([Buffer.from(cutoutPng.split(',')[1]!, 'base64')], { type: 'image/png' }),
    width: 200,
    height: 100,
  })
  editor.commands.setNodeSelection(0)
  rightClickEdit()
  await vi.waitFor(() => expect(imageEditorMock.openImageEditor).toHaveBeenCalledTimes(2))
  expect(imageEditorMock.openImageEditor.mock.calls[1]![0]).toMatchObject({
    src: 'data:image/png;base64,b3JpZ2luYWw=',
  })
  await vi.waitFor(() => expect(editor.state.doc.firstChild!.attrs.imageDataUrl).toBe(cutoutPng))
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
})
it('Docs cancels picture editing when its document closes', async () => {
  imageEditorMock.openImageEditor.mockReturnValueOnce(new Promise(() => {}))
  const editor = imageEditor()
  const view = ui({ editor })
  await settle()
  view.actions()!.editPicture()
  await vi.waitFor(() => expect(imageEditorMock.openImageEditor).toHaveBeenCalled())
  const { signal } = imageEditorMock.openImageEditor.mock.calls.at(-1)![0] as {
    signal: AbortSignal
  }
  expect(signal.aborted).toBe(false)
  view.props.documentKey = {}
  await settle()
  expect(signal.aborted).toBe(true)
})
it('Docs background removal keeps its picture when the editor had focus at the click', async () => {
  installCutoutCanvas()
  const editor = imageEditor()
  const view = ui({ editor })
  await settle()
  // WebKit leaves focus in the editor on a button click; focusing the editor again there
  // puts a caret in it and the picture's selection is gone
  editor.view.dom.focus()
  expect(document.activeElement).toBe(editor.view.dom)
  const caret = () => editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  editor.view.dom.addEventListener('focus', caret)
  view.button('ribbonRemoveBg').click()
  await vi.waitFor(() =>
    expect(document.querySelector('[data-cutout-method="colour"]')).not.toBeNull(),
  )
  flushSync(() =>
    document.querySelector<HTMLButtonElement>('[data-cutout-method="colour"]')!.click(),
  )
  flushSync(() => document.querySelector<HTMLButtonElement>('[data-cutout-apply]')!.click())
  await vi.waitFor(() => expect(editor.state.doc.firstChild!.attrs.imageDataUrl).toBe(cutoutPng))
  editor.view.dom.removeEventListener('focus', caret)
})
it('Docs cancels background removal when its document closes', async () => {
  installCutoutCanvas()
  const editor = imageEditor()
  const before = editor.getJSON()
  const view = ui({ editor })
  await settle()
  view.button('ribbonRemoveBg').click()
  await vi.waitFor(() => expect(document.querySelector('[data-cutout-apply]')).not.toBeNull())
  view.props.documentKey = {}
  await settle()
  expect(document.querySelector('[data-cutout-apply]')).toBeNull()
  expect(editor.getJSON()).toEqual(before)
})
for (const change of ['document', 'permission', 'target', 'dispose'] as const) {
  it(`fences a pending picture picker after ${change} changes`, async () => {
    let resolve!: (value: PickImageResult) => void
    const pickImage = vi.fn(
      () =>
        new Promise<PickImageResult>((done) => {
          resolve = done
        }),
    )
    const editor = imageEditor()
    const view = ui({ editor, pickImage })
    await settle()
    view.button('ribbonReplacePicture').click()
    await settle()
    expect(pickImage).toHaveBeenCalledOnce()
    if (change === 'document') view.props.documentKey = {}
    else if (change === 'permission') view.props.readMode = true
    else if (change === 'target') editor.commands.setTextSelection(2)
    else await view.dispose()
    await settle()
    const before = editor.state.doc
    resolve({ name: 'replacement.png', mime: 'image/png', base64: 'cmVwbGFjZW1lbnQ=' })
    await settle()
    expect(editor.state.doc).toBe(before)
  })
}
it('keeps a picture dialog across translations and same-key rerenders then closes on document replacement', async () => {
  const view = ui({ editor: imageEditor() })
  await settle()
  view.button('ribbonCrop').click()
  await settle()
  const dialog = document.querySelector('.picture-dialog')
  expect(dialog).not.toBeNull()
  Object.assign(view.props, { lang: 'fr', documentKey: view.props.documentKey })
  await settle()
  expect(document.querySelector('.picture-dialog')).toBe(dialog)
  view.props.documentKey = {}
  await settle()
  expect(document.querySelector('.picture-dialog')).toBeNull()
})
it('keeps focused drafts visible when resizing folds their group and live language refits it', async () => {
  const view = ui()
  const body = view.target.querySelector<HTMLElement>('.ribbon-body')!
  const root = view.target.querySelector<HTMLElement>('.docs-ribbon')!
  const groups = [...view.target.querySelectorAll<HTMLElement>('.ribbon-group')]
  let width = 2000
  Object.defineProperty(body, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(body, 'scrollWidth', {
    configurable: true,
    get: () =>
      groups.filter((group) => !group.classList.contains('docs-ribbon-group-folded')).length *
        (root.dataset.autoCompact === 'true' ? 100 : 200) +
      view.target.querySelectorAll('[data-ribbon-fold]').length * 20,
  })
  window.dispatchEvent(new Event('resize'))
  await settle()
  const field = view.target.querySelector<HTMLInputElement>('.rb-font-family')!
  field.focus()
  field.value = 'Focused draft'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  field.setSelectionRange(2, 5)
  width = 180
  window.dispatchEvent(new Event('resize'))
  await settle()
  const group = field.closest<HTMLElement>('.ribbon-group')!
  expect(group.classList.contains('docs-ribbon-group-open')).toBe(true)
  expect(document.activeElement).toBe(field)
  view.props.lang = 'ar'
  await settle()
  expect(group.classList.contains('docs-ribbon-group-open')).toBe(true)
  expect(field.value).toBe('Focused draft')
  expect(field.selectionStart).toBe(2)
  expect(document.activeElement).toBe(field)
  expect(root.dir).toBe('rtl')
})
it('a choice from a ribbon menu gives the focus to the text', async () => {
  const view = ui()
  const text = view.props.editor.view.dom
  for (const [menu, item] of [
    ['bulletLib', '.list-gallery-glyph'],
    ['spacing', '[data-command="home.spaceBefore"]'],
  ]) {
    const trigger = view.target.querySelector<HTMLButtonElement>(`[data-paragraph-menu="${menu}"]`)!
    trigger.focus()
    trigger.click()
    await settle()
    const choice = trigger.closest('.rb-split-wrap')!.querySelector<HTMLButtonElement>(item!)!
    choice.focus()
    choice.click()
    await settle()
    expect(choice.isConnected).toBe(false)
    expect(document.activeElement).toBe(text)
  }
  const trigger = view.target.querySelector<HTMLButtonElement>('[data-paragraph-menu="spacing"]')!
  trigger.focus()
  trigger.click()
  await settle()
  expect(document.activeElement).toBe(trigger)
})
it('handles Mac density shortcuts and a double-click relative to its first press', async () => {
  platform.apple = true
  const view = ui()
  const root = view.target.querySelector<HTMLElement>('.docs-ribbon')!
  press('r', { code: 'KeyR', metaKey: true, altKey: true })
  expect(root.dataset.density).toBe('collapsed')
  press('k', { code: 'KeyK', metaKey: true, altKey: true })
  expect(root.dataset.density).toBe('compact')
  view.tab('home').click()
  view.tab('home').click()
  view.tab('home').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await settle()
  expect(root.dataset.density).toBe('collapsed')
  press('r', { code: 'KeyR', metaKey: true, altKey: true, shiftKey: true })
  expect(root.dataset.density).toBe('collapsed')
})
it('keeps picture requests cancelled when permission returns before the picker settles', async () => {
  let resolve!: (value: PickImageResult) => void
  const view = ui({
    editor: imageEditor(),
    pickImage: () =>
      new Promise((done) => {
        resolve = done
      }),
  })
  await settle()
  view.button('ribbonReplacePicture').click()
  view.props.readMode = true
  await settle()
  view.props.readMode = false
  await settle()
  const before = view.props.editor.state.doc
  resolve({ name: 'late.png', mime: 'image/png', base64: 'bGF0ZQ==' })
  await settle()
  expect(view.props.editor.state.doc).toBe(before)
})
