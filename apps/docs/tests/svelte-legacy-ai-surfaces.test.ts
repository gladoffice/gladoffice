// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS, type Lang } from '@gladoffice/i18n'
import { BLANK_BULLET_NUM_ID, BLANK_ORDERED_NUM_ID } from '@gladoffice/docx-engine'
import { AI_PROVIDERS } from '@gladoffice/docs-core/shared/ipc'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { EDIT_QUEUE_MAX } from '@gladoffice/docs-core/ai/edit-queue'
import { translate, getLang } from '@gladoffice/docs-core/i18n/locale'
import LegacyAiSurfaces from '../src/web-svelte/LegacyAiSurfaces.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import {
  snapshotLegacyAi,
  mountLegacyAiSurfaces,
  type LegacyAiController,
  type LegacyAiSurfaceProps,
} from '../src/renderer/components/legacy-ai-surfaces'

vi.mock('../src/renderer/App', () => {
  throw new Error('The AI boundary must not import App')
})
vi.mock('../src/renderer/components/Ribbon', () => {
  throw new Error('The AI boundary must not import Ribbon')
})
const cleanups: (() => void | Promise<void>)[] = []
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('Provider requests are forbidden in boundary tests'))),
  )
  vi.stubGlobal('desktop', { onLanguageChanged: vi.fn(() => vi.fn()) })
  vi.stubGlobal('projectApi', undefined)
  Element.prototype.scrollTo ??= () => {}
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  expect(fetch).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function controller(): LegacyAiController {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original document' }] }],
    },
  })
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return {
    editor,
    doc: { parsed: { blocks: [] }, isBlank: true, filePath: null },
    settings: {
      provider: 'anthropic',
      providers: Object.fromEntries(
        AI_PROVIDERS.map((provider) => [provider.id, { apiKey: '', model: provider.defaultModel }]),
      ) as LegacyAiController['settings']['providers'],
    },
    wordCount: 2,
    aiPanelKey: 1,
    aiPreset: null,
    showAi: true,
    setShowAi: vi.fn(),
    editQueue: [],
    queueUpdate: vi.fn(),
    queueRemove: vi.fn(),
    queueClear: vi.fn(),
    queueFocus: vi.fn(),
    queueConsume: vi.fn(),
    getQueueItem: vi.fn(),
    askSendNow: vi.fn(),
    queueAdd: vi.fn(),
  }
}
function render(extra: Partial<LegacyAiSurfaceProps> = {}) {
  const props = createComponentProps<LegacyAiSurfaceProps>({
    controller: controller(),
    lang: 'en',
    mode: 'panel',
    aiAvailable: true,
    ...extra,
  })
  const host = document.body.appendChild(document.createElement('div'))
  let instance!: ReturnType<typeof mount>
  act(() => {
    instance = flushSync(() => mount(LegacyAiSurfaces, { target: host, props }))
  })
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await act(async () => {
        await unmount(instance)
      })
    }
  }
  cleanups.push(dispose)
  const update = (next: Partial<LegacyAiSurfaceProps>) =>
    act(() => flushSync(() => Object.assign(props, next)))
  const updateController = (next: Partial<LegacyAiController>) =>
    update({ controller: { ...props.controller, ...next } })
  return { host, props, update, updateController, dispose }
}
const input = (host: HTMLElement) => host.querySelector<HTMLTextAreaElement>('textarea')!
function draft(rendered: ReturnType<typeof render>, text = 'Keep this unsent draft') {
  rendered.updateController({ aiPreset: { text, nonce: 1 } })
  expect(input(rendered.host).value).toBe(text)
}
it('AI surfaces stay absent until availability and an open document are present', () => {
  const rendered = render({ aiAvailable: false })
  expect(rendered.host.querySelector('aside')).toBeNull()
  rendered.update({ aiAvailable: true })
  expect(input(rendered.host)).toBeTruthy()
  draft(rendered)
  rendered.update({ aiAvailable: false })
  expect(rendered.host.querySelector('textarea')).toBeNull()
  rendered.updateController({ doc: null })
  rendered.update({ aiAvailable: true })
  expect(rendered.host.querySelector('textarea')).toBeNull()
})
it('all 21 live languages preserve the real AI composer draft and focused element', () => {
  const rendered = render()
  draft(rendered)
  const field = input(rendered.host)
  field.focus()
  for (const lang of LANGS) {
    rendered.update({ lang })
    expect(input(rendered.host)).toBe(field)
    expect(field.value).toBe('Keep this unsent draft')
    expect(field.placeholder).toBe(translate(lang, 'aiInputPlaceholder'))
    expect(getLang()).toBe(lang)
    expect(document.activeElement).toBe(field)
  }
  expect(window.desktop.onLanguageChanged).not.toHaveBeenCalled()
})
it('collapsing and expanding preserves the real AI composer state', () => {
  const rendered = render()
  draft(rendered)
  rendered.updateController({ showAi: false })
  expect(input(rendered.host)).toBeNull()
  rendered.updateController({ showAi: true })
  expect(input(rendered.host).value).toBe('Keep this unsent draft')
})
it('save paths and provider settings refresh without remounting the conversation', () => {
  const rendered = render()
  draft(rendered)
  const field = input(rendered.host)
  const settings = { ...rendered.props.controller.settings, provider: 'openai' as const }
  rendered.updateController({
    doc: { ...rendered.props.controller.doc!, filePath: 'renamed.docx' },
    settings,
  })
  expect(input(rendered.host)).toBe(field)
  expect(field.value).toBe('Keep this unsent draft')
})
it('a stable reactive controller updates AI props without replacing its identity', () => {
  const vm = createComponentProps(controller())
  const rendered = render({ controller: vm })
  act(() =>
    flushSync(() => {
      vm.aiPreset = { text: 'Live controller draft', nonce: 1 }
    }),
  )
  expect(input(rendered.host).value).toBe('Live controller draft')
  act(() =>
    flushSync(() => {
      vm.showAi = false
    }),
  )
  expect(input(rendered.host)).toBeNull()
  act(() =>
    flushSync(() => {
      vm.showAi = true
    }),
  )
  expect(input(rendered.host).value).toBe('Live controller draft')
})
it.each(['key', 'editor'] as const)('a changed %s remounts the real AI surface', (reason) => {
  const rendered = render()
  draft(rendered)
  rendered.updateController({ aiPreset: null })
  const field = input(rendered.host)
  rendered.updateController(reason === 'key' ? { aiPanelKey: 2 } : { editor: controller().editor })
  expect(input(rendered.host)).not.toBe(field)
  expect(input(rendered.host).value).toBe('')
})
it('panel props preserve every existing action access object and blank numbering fallback', () => {
  const vm = controller()
  const access = {} as NonNullable<LegacyAiController['aiCommentsAccess']>
  vm.aiCommentsAccess = access
  vm.aiHfAccess = {} as NonNullable<LegacyAiController['aiHfAccess']>
  vm.aiPageSetupAccess = {} as NonNullable<LegacyAiController['aiPageSetupAccess']>
  vm.aiDocExtras = {} as NonNullable<LegacyAiController['aiDocExtras']>
  vm.aiNotesAccess = {} as NonNullable<LegacyAiController['aiNotesAccess']>
  const snapshot = snapshotLegacyAi({
    controller: vm,
    lang: 'en',
    mode: 'panel',
    aiAvailable: true,
  })!
  expect(snapshot.mode).toBe('panel')
  if (snapshot.mode !== 'panel') throw new Error('Expected panel snapshot')
  expect(snapshot.props).toMatchObject({
    editor: vm.editor,
    blocks: vm.doc!.parsed.blocks,
    settings: vm.settings,
    docEmpty: false,
    numIdFallback: { bullet: BLANK_BULLET_NUM_ID, ordered: BLANK_ORDERED_NUM_ID },
    preset: vm.aiPreset,
    open: vm.showAi,
    filePath: null,
    editQueue: vm.editQueue,
    onQueueEditInstruction: vm.queueUpdate,
    onQueueRemove: vm.queueRemove,
    onQueueClear: vm.queueClear,
    onQueueFocus: vm.queueFocus,
    onQueueConsume: vm.queueConsume,
    commentsAccess: access,
    hfAccess: vm.aiHfAccess,
    pageSetupAccess: vm.aiPageSetupAccess,
    docExtras: vm.aiDocExtras,
    notesAccess: vm.aiNotesAccess,
  })
  snapshot.props.onExpand!()
  snapshot.props.onCollapse!()
  expect(vm.setShowAi).toHaveBeenNthCalledWith(1, true)
  expect(vm.setShowAi).toHaveBeenNthCalledWith(2, false)
})
it('ask props preserve queue capacity and all selection actions', () => {
  const vm = controller()
  vm.editQueue = Array.from(
    { length: EDIT_QUEUE_MAX },
    () => ({}) as LegacyAiController['editQueue'][number],
  )
  const snapshot = snapshotLegacyAi({ controller: vm, lang: 'en', mode: 'ask', aiAvailable: true })!
  if (snapshot.mode !== 'ask') throw new Error('Expected ask snapshot')
  expect(snapshot.props).toEqual({
    editor: vm.editor,
    queueFull: true,
    getItem: vm.getQueueItem,
    onSendNow: vm.askSendNow,
    onQueueAdd: vm.queueAdd,
    onQueueUpdate: vm.queueUpdate,
    onQueueRemove: vm.queueRemove,
  })
})
it.each(['panel', 'ask'] as const)(
  'disposing %s releases its React effects and editor listeners',
  async (mode) => {
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const vm = controller()
    const on = vi.spyOn(vm.editor, 'on')
    const off = vi.spyOn(vm.editor, 'off')
    const rendered = render({ mode, controller: vm })
    const resize = add.mock.calls.filter((call) => call[0] === 'resize')
    expect(resize.length).toBeGreaterThan(0)
    const editorListeners = on.mock.calls.filter(
      (call) => call[0] === 'selectionUpdate' || call[0] === 'focus',
    )
    await rendered.dispose()
    for (const [, fn] of resize)
      expect(remove.mock.calls.some((call) => call[0] === 'resize' && call[1] === fn)).toBe(true)
    for (const [type, fn] of editorListeners)
      expect(off.mock.calls.some((call) => call[0] === type && call[1] === fn)).toBe(true)
    expect(rendered.host.children).toHaveLength(0)
  },
)
it('editor destruction unmounts the AI surface and disposed boundaries ignore late updates', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const vm = controller()
  const boundary = mountLegacyAiSurfaces(host)
  const props = { controller: vm, lang: 'en' as Lang, mode: 'panel' as const, aiAvailable: true }
  act(() => boundary.update(snapshotLegacyAi(props)))
  expect(input(host)).toBeTruthy()
  act(() => vm.editor.destroy())
  expect(input(host)).toBeNull()
  act(() => boundary.destroy())
  act(() => boundary.update(snapshotLegacyAi({ ...props, controller: controller() })))
  expect(host.children).toHaveLength(0)
})
it('the legacy boundary refuses another document and never overwrites its host API', () => {
  const desktop = window.desktop
  const frame = document.body.appendChild(document.createElement('iframe'))
  expect(() => mountLegacyAiSurfaces(frame.contentDocument!.body)).toThrow(/owning document/)
  const rendered = render()
  expect(window.desktop).toBe(desktop)
  expect(input(rendered.host)).toBeTruthy()
})
