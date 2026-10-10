// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, createElement, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync, mount, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  addQueueAnchor,
  clearQueueAnchors,
  queueAnchorRange,
  removeQueueAnchors,
} from '@gladoffice/docs-core/editor/ai-queue-anchors'
import {
  EDIT_INSTRUCTION_MAX,
  selectionForAnchor,
  type DocsEditQueueItem,
} from '@gladoffice/docs-core/ai/edit-queue'
import { setModuleLang, t, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import type { AgentToolCall } from '@gladoffice/agent-core'
import { AiPanel } from '../src/renderer/ai/AiPanel'
import Ribbon from '../src/web-svelte/Ribbon.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import type { RibbonProps } from '../src/renderer/ribbon-props'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { LocaleProvider } from '../src/renderer/i18n/locale'
import { ribbonProps } from './helpers/ribbon-props'
import { createLegacyAiBridge } from '../../../packages/ai-web/src/legacy'
import { mountAiPanel as mountSettingsPanel } from '../../../packages/ai-web/src/panel'
import {
  forgetConfiguration,
  getConfiguration,
  setConfiguration,
} from '../../../packages/ai-web/src/settings'
import type {
  AiConfiguration,
  Completion,
  CompletionRequest,
} from '../../../packages/ai-web/src/types'

const mocks = vi.hoisted(() => ({ complete: vi.fn(), get: vi.fn(), set: vi.fn() }))
vi.mock('../../../packages/ai-web/src/client', () => ({ complete: mocks.complete }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: { get: mocks.get, set: mocks.set } } }))
const disposers: (() => void | Promise<void>)[] = []
const config: AiConfiguration = {
  provider: 'openai',
  apiKey: 'fake-ui-contract-key',
  model: 'model-one',
  remember: false,
}
const completion = (
  toolCalls: AgentToolCall[] = [],
  text = toolCalls.length ? '' : 'Done',
): Completion => ({ text, toolCalls, stopReason: toolCalls.length ? 'tool_use' : 'end_turn' })

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('AI UI acceptance must not make requests')
    }),
  )
  Element.prototype.scrollTo ??= () => {}
  localStorage.clear()
  setModuleLang('en')
  mocks.get.mockResolvedValue(null)
  mocks.set.mockResolvedValue(undefined)
  mocks.complete.mockReset().mockResolvedValue(completion())
  await forgetConfiguration()
  await setConfiguration(config)
})
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  await forgetConfiguration()
  expect(fetch).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

// Mount the native Ribbon beside the inherited AI panel. Only the panel still
// uses React; keep these behavior assertions when retargeting it for phase 9b.
async function setup(empty = false) {
  const bridge = createLegacyAiBridge()
  disposers.push(() => bridge.dispose())
  vi.stubGlobal('desktop', {
    ...bridge,
    onLanguageChanged: () => () => {},
    setAiPanelPrefs: vi.fn(),
  })
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: empty
        ? [{ type: 'docParagraph' }]
        : [
            {
              type: 'docParagraph',
              attrs: { docxIndex: 0 },
              content: [{ type: 'text', text: 'Original selected words remain.' }],
            },
            {
              type: 'docParagraph',
              attrs: { docxIndex: 1 },
              content: [{ type: 'text', text: 'Another paragraph stays intact.' }],
            },
          ],
    },
  })
  disposers.push(() => editor.destroy())
  const target = document.body.appendChild(document.createElement('div'))
  const ribbonTarget = target.appendChild(document.createElement('div'))
  const root = createRoot(target.appendChild(document.createElement('div')))
  disposers.push(() => act(() => root.unmount()))
  let settings = await bridge.getAiSettings()
  let preset: ComponentProps<typeof AiPanel>['preset'] = null
  let nonce = 0
  let editQueue: DocsEditQueueItem[] = []
  const queueCallbacks = {
    onQueueFocus: vi.fn((qid: string) => {
      const selection = selectionForAnchor(editor, qid)
      if (!selection) return
      editor.view.dispatch(editor.state.tr.setSelection(selection).scrollIntoView())
      editor.view.focus()
    }),
    onQueueEditInstruction: vi.fn((qid: string, instruction: string) => {
      editQueue = editQueue.map((item) => (item.qid === qid ? { ...item, instruction } : item))
      render()
    }),
    onQueueRemove: vi.fn((qid: string) => {
      removeQueueAnchors(editor, [qid])
      editQueue = editQueue.filter((item) => item.qid !== qid)
      render()
    }),
    onQueueClear: vi.fn(() => {
      clearQueueAnchors(editor)
      editQueue = []
      render()
    }),
    onQueueConsume: vi.fn((qids: string[]) => {
      removeQueueAnchors(editor, qids)
      editQueue = editQueue.filter((item) => !qids.includes(item.qid))
      render()
    }),
  }
  const ribbonState = createComponentProps<RibbonProps>({
    ...ribbonProps(editor, computeFormatState(editor)),
    lang: 'en',
    active: true,
    documentKey: {},
    aiAvailable: true,
    pickImage: vi.fn().mockResolvedValue(null),
    windowCommands: {
      openNew: vi.fn().mockResolvedValue(undefined),
      list: vi.fn().mockResolvedValue([]),
      focus: vi.fn().mockResolvedValue(undefined),
    },
    onAiPreset: (text: string) => {
      preset = { text, nonce: ++nonce, autoRun: true }
      render()
    },
  })
  const render = () => {
    flushSync(() => {
      ribbonState.formatState = computeFormatState(editor)
    })
    root.render(
      createElement(LocaleProvider, {
        initial: 'en',
        children: createElement(AiPanel, {
          editor,
          blocks: [],
          settings,
          preset,
          docEmpty: empty,
          editQueue,
          ...queueCallbacks,
        }),
      }),
    )
  }
  const ribbon = flushSync(() => mount(Ribbon, { target: ribbonTarget, props: ribbonState }))
  disposers.push(() => unmount(ribbon))
  await act(async () => {
    render()
  })
  return {
    editor,
    target,
    bridge,
    queueCallbacks,
    queue: () => editQueue,
    addQueued: (item: DocsEditQueueItem, range: { from: number; to: number }) => {
      addQueueAnchor(editor, item.qid, range.from, range.to)
      editQueue = [...editQueue, item]
      render()
    },
    refresh: () => act(render),
    refreshSettings: async () => {
      settings = await bridge.getAiSettings()
      await act(async () => {
        render()
      })
    },
    stage: (text: string) =>
      act(() => {
        preset = { text, nonce: ++nonce }
        render()
      }),
    input: () => target.querySelector<HTMLTextAreaElement>('.ai-input-box textarea')!,
    rollback: () => [...target.querySelectorAll<HTMLButtonElement>('.ai-rollback-btn')],
  }
}
function button(
  target: ParentNode,
  key: StringKey,
  params?: Parameters<typeof t>[1],
): HTMLButtonElement {
  const label = t(key, params)
  const found = [...target.querySelectorAll<HTMLButtonElement>('button')].find(
    (node) =>
      node.getAttribute('aria-label') === label ||
      node.getAttribute('data-tip') === label ||
      node.textContent?.trim() === label,
  )
  if (!found) throw new Error(`Missing button ${key}`)
  return found
}
async function click(node: HTMLElement) {
  await act(async () => {
    flushSync(() => node.click())
  })
}
function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype =
    input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
  const set = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!
  act(() => {
    input.focus()
    set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function idle(target: HTMLElement) {
  await act(async () => {
    await vi.waitFor(() =>
      expect(target.querySelector(`button[aria-label="${t('aiStop')}"]`)).toBeNull(),
    )
  })
}
function request(index = 0) {
  return mocks.complete.mock.calls[index][1] as CompletionRequest
}
function userText(index = 0) {
  const message = [...request(index).messages].reverse().find((message) => message.role === 'user')
  return message && 'text' in message ? message.text : ''
}
function formatting(id = 'format', align = 'center'): AgentToolCall {
  return {
    id,
    name: 'apply_ops',
    input: {
      ops: [
        {
          op: 'setParagraphFormat',
          target: { nodeType: 'docParagraph', scope: 'document' },
          align,
        },
      ],
    },
  }
}
function rewrite(id: string, text: string): AgentToolCall {
  return {
    id,
    name: 'replace_blocks',
    input: { startBlockIndex: 0, endBlockIndex: 0, html: `<p>${text}</p>` },
  }
}
async function send(ui: Awaited<ReturnType<typeof setup>>, text: string) {
  type(ui.input(), text)
  await click(button(ui.target, 'aiSend'))
  await idle(ui.target)
}
async function settingsUi() {
  const container = document.body.appendChild(document.createElement('div'))
  const panel = await mountSettingsPanel(container)
  disposers.push(() => panel.dispose())
  return container.firstElementChild!.shadowRoot!
}
async function changeModel(root: ShadowRoot, model: string) {
  const input = root.getElementById('model') as HTMLInputElement
  input.value = model
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await act(async () => {
    root.querySelector<HTMLButtonElement>('#settings button[type="submit"]')!.click()
  })
}

it.each([
  ['aiSummarizeBtn', 'aiSummarizePrompt'],
  ['aiPolishBtn', 'aiPolishPrompt'],
] as const)(
  'Docs AI preset buttons send the original instruction and document context: %s',
  async (label, prompt) => {
    const ui = await setup()
    const original = ui.editor.getJSON()
    await click(button(ui.target, label))
    await idle(ui.target)
    expect(mocks.complete).toHaveBeenCalledOnce()
    expect(userText()).toContain(`${t(prompt)}\n\nDocument block list:`)
    expect(userText()).toContain('Original selected words remain.')
    expect(userText()).toContain('Another paragraph stays intact.')
    expect(userText()).not.toContain('Content selected by the user')
    expect(ui.target.querySelector('.ai-msg-user')?.textContent).toContain(t(prompt))
    expect(ui.editor.getJSON()).toEqual(original)
  },
)

it('Docs AI Polish freezes the selected passage for the requested edit', async () => {
  const ui = await setup()
  act(() => ui.editor.commands.setTextSelection({ from: 10, to: 24 }))
  ui.refresh()
  const original = ui.editor.getJSON()
  let finish!: (value: Completion) => void
  mocks.complete.mockImplementationOnce(
    () =>
      new Promise<Completion>((resolve) => {
        finish = resolve
      }),
  )
  await click(button(ui.target, 'aiPolishBtn'))
  expect(userText()).toContain(t('aiPolishSelectionPrompt'))
  expect(userText()).toContain('Selected text (14 characters): "selected words"')
  expect(ui.target.querySelector('.ai-msg-user')?.textContent).toContain('selected words')
  act(() => ui.editor.commands.setTextSelection(ui.editor.state.doc.content.size - 2))
  await act(async () => {
    finish(
      completion([
        { id: 'polish', name: 'replace_selection', input: { html: '<p>polished words</p>' } },
      ]),
    )
  })
  await idle(ui.target)
  expect(ui.editor.state.doc.firstChild?.textContent).toBe('Original polished words remain.')
  expect(ui.editor.state.doc.lastChild?.textContent).toBe('Another paragraph stays intact.')
  act(() => {
    ui.editor.commands.undo()
  })
  expect(ui.editor.getJSON()).toEqual(original)
})

it('Docs AI Format applies formatting without rewriting text and preserves undo', async () => {
  const ui = await setup()
  const original = ui.editor.getJSON()
  mocks.complete.mockResolvedValueOnce(completion([formatting()]))
  await click(button(ui.target, 'aiTidyBtn'))
  await idle(ui.target)
  expect(userText()).toContain(t('aiTidyPrompt'))
  expect(mocks.complete).toHaveBeenCalledTimes(2)
  expect(ui.editor.state.doc.textContent).toBe(
    'Original selected words remain.Another paragraph stays intact.',
  )
  ui.editor.state.doc.forEach((node) => expect(node.attrs.align).toBe('center'))
  expect(ui.rollback()).toHaveLength(1)
  act(() => {
    ui.editor.commands.undo()
  })
  expect(ui.editor.getJSON()).toEqual(original)
})

it.each(['aiSummarizeBtn', 'aiPolishBtn', 'aiTidyBtn'] as const)(
  'Docs AI preset buttons are disabled for an empty document: %s',
  async (key) => {
    const ui = await setup(true)
    expect(button(ui.target, key).disabled).toBe(true)
    await click(button(ui.target, key))
    expect(mocks.complete).not.toHaveBeenCalled()
    expect(ui.target.querySelector('.ai-msg-user')).toBeNull()
  },
)

it('Docs AI staged presets wait for Send', async () => {
  const ui = await setup()
  ui.stage('Summarize after I confirm')
  expect(ui.input().value).toBe('Summarize after I confirm')
  expect(document.activeElement).toBe(ui.input())
  expect(mocks.complete).not.toHaveBeenCalled()
  await click(button(ui.target, 'aiSend'))
  await idle(ui.target)
  expect(mocks.complete).toHaveBeenCalledOnce()
  expect(userText()).toContain('Summarize after I confirm')
})

it('Docs AI model settings affect the next send without losing the draft or transcript', async () => {
  const ui = await setup()
  await send(ui, 'First question')
  expect(mocks.complete.mock.calls[0][0]).toMatchObject({ model: 'model-one' })
  type(ui.input(), 'Draft for the next model')
  const input = ui.input()
  const settings = await settingsUi()
  await changeModel(settings, 'model-two')
  await ui.refreshSettings()
  expect((await getConfiguration())?.model).toBe('model-two')
  expect(mocks.complete).toHaveBeenCalledOnce()
  expect(ui.input()).toBe(input)
  expect(input.value).toBe('Draft for the next model')
  expect(ui.target.querySelector('.ai-msg-user')?.textContent).toContain('First question')
  await click(button(ui.target, 'aiSend'))
  await idle(ui.target)
  expect(mocks.complete).toHaveBeenCalledTimes(2)
  expect(mocks.complete.mock.calls[1][0]).toMatchObject({
    model: 'model-two',
    apiKey: config.apiKey,
  })
  expect(userText(1)).toContain('Draft for the next model')
  expect(
    request(1).messages.some(
      (message) => 'text' in message && message.text.includes('First question'),
    ),
  ).toBe(true)
})

it('Docs AI invalid model settings retain the previous model', async () => {
  const ui = await setup()
  const settings = await settingsUi()
  await changeModel(settings, 'invalid model with spaces')
  expect(settings.getElementById('settings-status')?.textContent).toContain('spaces')
  expect((await getConfiguration())?.model).toBe('model-one')
  expect(mocks.complete).not.toHaveBeenCalled()
  await send(ui, 'Use the saved model')
  expect(mocks.complete.mock.calls[0][0]).toMatchObject({ model: 'model-one' })
})

it('Docs AI Roll Back restores the first snapshot and is undoable', async () => {
  const ui = await setup()
  const original = ui.editor.getJSON()
  mocks.complete.mockResolvedValueOnce(
    completion([formatting(), rewrite('rewrite', 'Revised first paragraph.')]),
  )
  await send(ui, 'Format and revise this document')
  expect(ui.editor.state.doc.firstChild?.textContent).toBe('Revised first paragraph.')
  expect(ui.editor.state.doc.firstChild?.attrs.align).toBe('center')
  const edited = ui.editor.getJSON()
  expect(ui.rollback()).toHaveLength(1)
  await click(ui.rollback()[0])
  expect(ui.editor.getJSON()).toEqual(original)
  expect(ui.rollback()).toHaveLength(0)
  act(() => {
    ui.editor.commands.insertContent('Independent typing')
  })
  act(() => {
    ui.editor.commands.undo()
  })
  expect(ui.editor.getJSON()).toEqual(original)
  act(() => {
    ui.editor.commands.undo()
  })
  expect(ui.editor.getJSON()).toEqual(edited)
  act(() => {
    ui.editor.commands.redo()
  })
  expect(ui.editor.getJSON()).toEqual(original)
})

it('Docs AI Roll Back removes discarded future snapshots while preserving chat', async () => {
  const ui = await setup()
  const original = ui.editor.getJSON()
  mocks.complete.mockResolvedValueOnce(completion([rewrite('first', 'First edit.')]))
  await send(ui, 'First edit request')
  mocks.complete.mockResolvedValueOnce(completion([rewrite('second', 'Second edit.')]))
  await send(ui, 'Second edit request')
  expect(ui.editor.state.doc.firstChild?.textContent).toBe('Second edit.')
  expect(ui.rollback()).toHaveLength(2)
  await click(ui.rollback()[0])
  expect(ui.editor.getJSON()).toEqual(original)
  expect(ui.rollback()).toHaveLength(0)
  expect(ui.target.querySelectorAll('.ai-msg-user')).toHaveLength(2)
  expect(ui.target.textContent).toContain('First edit request')
  expect(ui.target.textContent).toContain('Second edit request')
})

it('Docs AI Roll Back is disabled while a later run is active', async () => {
  const ui = await setup()
  mocks.complete.mockResolvedValueOnce(completion([formatting()]))
  await send(ui, 'Format the document')
  const edited = ui.editor.getJSON()
  let finish!: (value: Completion) => void
  mocks.complete.mockImplementationOnce(
    () =>
      new Promise<Completion>((resolve) => {
        finish = resolve
      }),
  )
  type(ui.input(), 'Pending question')
  await click(button(ui.target, 'aiSend'))
  expect(ui.rollback()[0].disabled).toBe(true)
  await click(ui.rollback()[0])
  expect(ui.editor.getJSON()).toEqual(edited)
  await act(async () => {
    finish(completion())
  })
  await idle(ui.target)
  expect(ui.rollback()[0].disabled).toBe(false)
})

it('Docs AI replies without edits offer no Roll Back action', async () => {
  const ui = await setup()
  await send(ui, 'Explain this document')
  expect(ui.target.textContent).toContain('Done')
  expect(ui.rollback()).toHaveLength(0)
})

type Ui = Awaited<ReturnType<typeof setup>>
function queuePassage(ui: Ui, qid: string, block: number, instruction: string, passage?: string) {
  const node = ui.editor.state.doc.child(block)
  const capturedText = passage ?? node.textContent
  const offset = node.textContent.indexOf(capturedText)
  expect(offset).toBeGreaterThanOrEqual(0)
  let from = offset + 1
  for (let index = 0; index < block; index++) from += ui.editor.state.doc.child(index).nodeSize
  const range = { from, to: from + capturedText.length }
  act(() => ui.addQueued({ qid, instruction, capturedText }, range))
  return range
}
function queueRows(ui: Ui) {
  return [...ui.target.querySelectorAll<HTMLElement>('.ai-queue-row')]
}
function queueCard(ui: Ui) {
  return ui.target.querySelector<HTMLElement>('.ai-queue')!
}

it('Docs AI queue Locate follows the current document anchor', async () => {
  const ui = await setup()
  const original = queuePassage(ui, 'first', 0, 'Polish this passage', 'selected words')
  act(() => ui.editor.commands.insertContentAt(1, 'Added prefix. '))
  ui.refresh()
  const before = ui.editor.state.doc
  const current = queueAnchorRange(ui.editor.state, 'first')!
  expect(current.from).toBeGreaterThan(original.from)
  await click(queueRows(ui)[0])
  expect(ui.queueCallbacks.onQueueFocus).toHaveBeenCalledExactlyOnceWith('first')
  expect(ui.editor.state.selection.from).toBe(current.from)
  expect(ui.editor.state.selection.to).toBe(current.to)
  expect(ui.editor.state.doc.textBetween(current.from, current.to)).toBe('selected words')
  expect(document.activeElement).toBe(ui.editor.view.dom)
  expect(queueAnchorRange(ui.editor.state, 'first')).toEqual(current)
  expect(ui.editor.state.doc).toBe(before)
  expect(mocks.complete).not.toHaveBeenCalled()
})

it.each(['Enter', 'blur', 'Escape', 'blank'] as const)(
  'Docs AI queue instruction editing preserves the anchor: %s',
  async (finish) => {
    const ui = await setup()
    const range = queuePassage(ui, 'first', 0, 'Original request')
    const before = ui.editor.state.doc
    await click(button(queueRows(ui)[0], 'aiQueueRowEdit'))
    const input = ui.target.querySelector<HTMLInputElement>('.ai-queue-edit-input')!
    expect(document.activeElement).toBe(input)
    expect(input.maxLength).toBe(EDIT_INSTRUCTION_MAX)
    type(input, finish === 'blank' ? '   ' : '  Refine the tone  ')
    act(() => {
      if (finish === 'blur' || finish === 'blank') input.blur()
      else input.dispatchEvent(new KeyboardEvent('keydown', { key: finish, bubbles: true }))
    })
    const committed = finish === 'Enter' || finish === 'blur'
    expect(ui.queue()[0].instruction).toBe(committed ? 'Refine the tone' : 'Original request')
    expect(queueRows(ui)[0].textContent).toContain(
      committed ? 'Refine the tone' : 'Original request',
    )
    if (committed)
      expect(ui.queueCallbacks.onQueueEditInstruction).toHaveBeenCalledExactlyOnceWith(
        'first',
        'Refine the tone',
      )
    else expect(ui.queueCallbacks.onQueueEditInstruction).not.toHaveBeenCalled()
    expect(ui.queueCallbacks.onQueueFocus).not.toHaveBeenCalled()
    expect(queueAnchorRange(ui.editor.state, 'first')).toEqual(range)
    expect(ui.editor.state.doc).toBe(before)
    expect(ui.editor.can().undo()).toBe(false)
    expect(mocks.complete).not.toHaveBeenCalled()
  },
)

it('Docs AI queue Discard removes only the selected row and anchor', async () => {
  const ui = await setup()
  queuePassage(ui, 'first', 0, 'Polish first')
  const second = queuePassage(ui, 'second', 1, 'Shorten second')
  const before = ui.editor.state.doc
  await click(button(queueRows(ui)[0], 'ribbonGroupDelete'))
  expect(ui.queueCallbacks.onQueueRemove).toHaveBeenCalledExactlyOnceWith('first')
  expect(ui.queueCallbacks.onQueueFocus).not.toHaveBeenCalled()
  expect(queueRows(ui)).toHaveLength(1)
  expect(queueRows(ui)[0].textContent).toContain('Shorten second')
  expect(ui.queue().map((item) => item.qid)).toEqual(['second'])
  expect(queueAnchorRange(ui.editor.state, 'first')).toBeNull()
  expect(queueAnchorRange(ui.editor.state, 'second')).toEqual(second)
  expect(ui.editor.state.doc).toBe(before)
  expect(ui.editor.can().undo()).toBe(false)
  expect(mocks.complete).not.toHaveBeenCalled()
})

it('Docs AI queue Clear confirms before removing every row and anchor', async () => {
  const ui = await setup()
  const first = queuePassage(ui, 'first', 0, 'Polish first')
  const second = queuePassage(ui, 'second', 1, 'Shorten second')
  const before = ui.editor.state.doc
  await click(button(queueCard(ui), 'aiQueueDiscard'))
  expect(queueCard(ui).textContent).toContain(t('aiQueueDiscardConfirm', { count: 2 }))
  expect(ui.queueCallbacks.onQueueClear).not.toHaveBeenCalled()
  await click(button(queueCard(ui), 'appCancel'))
  expect(queueRows(ui)).toHaveLength(2)
  expect(queueAnchorRange(ui.editor.state, 'first')).toEqual(first)
  expect(queueAnchorRange(ui.editor.state, 'second')).toEqual(second)
  await click(button(queueCard(ui), 'aiQueueDiscard'))
  await click(button(queueCard(ui), 'aiQueueDiscard'))
  expect(ui.queueCallbacks.onQueueClear).toHaveBeenCalledOnce()
  expect(ui.queue()).toEqual([])
  expect(queueCard(ui)).toBeNull()
  expect(queueAnchorRange(ui.editor.state, 'first')).toBeNull()
  expect(queueAnchorRange(ui.editor.state, 'second')).toBeNull()
  expect(ui.editor.state.doc).toBe(before)
  expect(ui.editor.can().undo()).toBe(false)
  expect(mocks.complete).not.toHaveBeenCalled()
})

it('Docs AI queue batch Send resolves live targets and sends one ordered request', async () => {
  const ui = await setup()
  queuePassage(ui, 'first', 0, 'Polish first')
  queuePassage(ui, 'second', 1, 'Shorten second')
  queuePassage(ui, 'deleted', 0, 'Do not send this orphan', 'Original')
  act(() => {
    ui.editor.commands.insertContentAt(0, {
      type: 'docParagraph',
      content: [{ type: 'text', text: 'Untouched preface.' }],
    })
    ui.editor.commands.deleteRange(queueAnchorRange(ui.editor.state, 'deleted')!)
    ui.editor.commands.setTextSelection({ from: 1, to: 10 })
  })
  ui.refresh()
  const before = ui.editor.state.doc
  expect(queueRows(ui)[0].textContent).toContain('selected words remain.')
  expect(queueRows(ui)[2].classList.contains('stale')).toBe(true)
  await click(button(queueCard(ui), 'aiQueueSend', { count: 2 }))
  await idle(ui.target)
  expect(mocks.complete).toHaveBeenCalledOnce()
  const prompt = userText()
  expect(prompt).toContain('Block 2, target text: "Another paragraph stays intact."')
  expect(prompt).toContain('Block 1, target text: "selected words remain."')
  expect(prompt.indexOf('Requested change: Shorten second')).toBeLessThan(
    prompt.indexOf('Requested change: Polish first'),
  )
  expect(prompt).not.toContain('Do not send this orphan')
  const instruction = prompt.split('\n\nDocument block list:')[0]
  expect(instruction).not.toContain('Untouched preface.')
  expect(prompt).toContain('0|p|Untouched preface.')
  const echo = ui.target.querySelector('.ai-msg-user')!.textContent!
  expect(echo).toContain(t('aiQueueSubmitted', { count: 2 }))
  expect(echo.indexOf('Polish first')).toBeLessThan(echo.indexOf('Shorten second'))
  expect(echo).not.toContain('Do not send this orphan')
  expect(ui.target.querySelector('.ai-msg-user .ai-msg-scope')).toBeNull()
  expect(ui.target.querySelectorAll('.ai-msg-user')).toHaveLength(1)
  expect(ui.queueCallbacks.onQueueConsume).toHaveBeenCalledExactlyOnceWith([
    'first',
    'second',
    'deleted',
  ])
  expect(ui.queue()).toEqual([])
  for (const qid of ['first', 'second', 'deleted'])
    expect(queueAnchorRange(ui.editor.state, qid)).toBeNull()
  expect(queueCard(ui)).toBeNull()
  expect(ui.editor.state.doc).toBe(before)
})

it('Docs AI queue orphaned rows cannot locate or send', async () => {
  const ui = await setup()
  const range = queuePassage(ui, 'first', 0, 'Polish this passage', 'selected words')
  act(() => ui.editor.commands.deleteRange(range))
  ui.refresh()
  const before = ui.editor.state
  const row = queueRows(ui)[0]
  expect(row.classList.contains('stale')).toBe(true)
  expect(row.getAttribute('data-tip')).toBe(t('aiQueueOrphan'))
  expect(row.textContent).toContain('selected words')
  await click(row)
  expect(ui.queueCallbacks.onQueueFocus).not.toHaveBeenCalled()
  const send = button(queueCard(ui), 'aiQueueSend', { count: 0 })
  expect(send.disabled).toBe(true)
  await click(send)
  expect(mocks.complete).not.toHaveBeenCalled()
  expect(ui.queueCallbacks.onQueueConsume).not.toHaveBeenCalled()
  expect(ui.editor.state.doc).toBe(before.doc)
  expect(ui.editor.state.selection.eq(before.selection)).toBe(true)
  expect(queueAnchorRange(ui.editor.state, 'first')).toBeNull()
})

it('Docs AI queue mutations stay disabled during a provider run', async () => {
  const ui = await setup()
  const range = queuePassage(ui, 'first', 0, 'Polish first')
  let finish!: (value: Completion) => void
  mocks.complete.mockImplementationOnce(
    () =>
      new Promise<Completion>((resolve) => {
        finish = resolve
      }),
  )
  type(ui.input(), 'A separate question')
  await click(button(ui.target, 'aiSend'))
  for (const key of [
    'aiQueueRowEdit',
    'ribbonGroupDelete',
    'aiQueueDiscard',
    'aiQueueSend',
  ] as const) {
    const control = button(queueCard(ui), key, key === 'aiQueueSend' ? { count: 1 } : undefined)
    expect(control.disabled).toBe(true)
    await click(control)
  }
  expect(ui.queue()).toHaveLength(1)
  expect(queueAnchorRange(ui.editor.state, 'first')).toEqual(range)
  for (const callback of Object.values(ui.queueCallbacks)) expect(callback).not.toHaveBeenCalled()
  expect(mocks.complete).toHaveBeenCalledOnce()
  await act(async () => finish(completion()))
  await idle(ui.target)
  expect(button(queueCard(ui), 'aiQueueSend', { count: 1 }).disabled).toBe(false)
})
