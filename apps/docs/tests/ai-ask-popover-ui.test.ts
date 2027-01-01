// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { CellSelection } from '@tiptap/pm/tables'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LANGS, type Lang } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  addQueueAnchor,
  AI_QUEUE_ANCHOR_CLICK,
} from '@gladoffice/docs-core/editor/ai-queue-anchors'
import {
  getLang,
  setModuleLang,
  translate,
  type StringKey,
} from '@gladoffice/docs-core/i18n/locale'
import { EDIT_INSTRUCTION_MAX, type DocsEditQueueItem } from '@gladoffice/docs-core/ai/edit-queue'
import AiAskPopover from '../src/web-svelte/AiAskPopover.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

type Props = ComponentProps<typeof AiAskPopover>
/** Run a change, then settle Svelte effects (the React suite's act). */
const act = (change: () => unknown) => {
  change()
  flushSync()
}
type Kind = 'text' | 'image' | 'chart' | 'native-chart' | 'table' | 'cells' | 'legacy-table'
const disposers: (() => void)[] = []
const initialLang = getLang()
const initialRootAttributes = ['lang', 'dir'].map((name) => ({
  name,
  value: document.documentElement.getAttribute(name),
}))
let changeLanguage: ((lang: Lang) => void) | undefined

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('No network requests are allowed')
    }),
  )
})
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  expect(fetch).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setModuleLang(initialLang)
  for (const { name, value } of initialRootAttributes) {
    if (value === null) document.documentElement.removeAttribute(name)
    else document.documentElement.setAttribute(name, value)
  }
  document.body.replaceChildren()
})

const para = (text: string): JSONContent => ({
  type: 'docParagraph',
  content: [{ type: 'text', text }],
})
function content(kind: Kind): JSONContent[] {
  if (kind === 'text') return [para('Selected words here'), para('Other paragraph')]
  if (kind === 'table' || kind === 'cells')
    return [
      {
        type: 'docTable',
        content: [
          {
            type: 'docTableRow',
            content: ['Left', 'Right'].map((text) => ({
              type: 'docTableCell',
              content: [para(text)],
            })),
          },
        ],
      },
      para('After'),
    ]
  return [
    {
      type: 'docProtected',
      attrs: {
        blockType:
          kind === 'native-chart' ? 'passthrough' : kind === 'legacy-table' ? 'table' : kind,
        // a chart's model (docx-engine ChartDisplay), with no series to draw
        chartDisplay:
          kind === 'native-chart'
            ? { partPath: 'word/charts/chart1.xml', kind: 'bar', series: [] }
            : null,
      },
    },
    para('After'),
  ]
}

function setup(kind: Kind = 'text', initial: Partial<Props> = {}) {
  const scroller = document.body.appendChild(document.createElement('div'))
  scroller.className = 'editor-scroll'
  const editor = new Editor({
    element: scroller.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: { type: 'doc', content: content(kind) },
  })
  editor.view.setProps({ handleScrollToSelection: () => true })
  const coords = vi.spyOn(editor.view, 'coordsAtPos').mockImplementation((pos) => ({
    left: 100 + pos * 2,
    right: 101 + pos * 2,
    top: 150,
    bottom: 170,
  }))
  const target = document.body.appendChild(document.createElement('div'))
  const items = new Map<string, DocsEditQueueItem>()
  const onSendNow = vi.fn(),
    onQueueAdd = vi.fn(),
    onQueueUpdate = vi.fn(),
    onQueueRemove = vi.fn()
  const getItem = vi.fn((qid: string) => items.get(qid))
  const props = createComponentProps<Props>({
    editor,
    lang: 'en',
    queueFull: false,
    getItem,
    onSendNow,
    onQueueAdd,
    onQueueUpdate,
    onQueueRemove,
    ...initial,
  })
  const render = (patch: Partial<Props> = {}) => act(() => Object.assign(props, patch))
  const component = mount(AiAskPopover, { target, props })
  flushSync()
  changeLanguage = (lang) => {
    props.lang = lang
  }
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    act(() => unmount(component))
  }
  disposers.push(() => {
    dispose()
    editor.destroy()
  })
  const mountAgain = () => {
    const again = mount(AiAskPopover, { target, props })
    flushSync()
    disposers.push(() => act(() => unmount(again)))
  }

  const select = () =>
    act(() => {
      editor.view.focus()
      if (kind === 'text') editor.commands.setTextSelection({ from: 1, to: 15 })
      else if (kind === 'cells') {
        const positions: number[] = []
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'docTableCell') positions.push(pos)
        })
        editor.view.dispatch(
          editor.state.tr.setSelection(
            CellSelection.create(editor.state.doc, positions[0]!, positions[1]!),
          ),
        )
      } else editor.commands.setNodeSelection(0)
    })
  const open = () => {
    select()
    const trigger = target.querySelector<HTMLButtonElement>('.ai-ask-trigger')
    expect(trigger).not.toBeNull()
    act(() => trigger!.click())
    expect(target.querySelector('[role="dialog"]')).not.toBeNull()
  }
  const button = (key: StringKey) => {
    const found = [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (el) =>
        el.textContent?.trim() === translate('en', key) ||
        el.getAttribute('aria-label') === translate('en', key),
    )
    expect(found, key).toBeTruthy()
    return found!
  }
  const input = () => target.querySelector<HTMLInputElement>('.ai-ask-pop-input')!
  const type = (value: string) =>
    act(() => {
      input().focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input(),
        value,
      )
      input().dispatchEvent(new Event('input', { bubbles: true }))
    })
  const press = (key: string, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
    act(() => input().dispatchEvent(event))
    return event
  }
  const pointer = (element: Element) =>
    act(() => element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
  const reopen = (qid = 'q1') =>
    act(() => window.dispatchEvent(new CustomEvent(AI_QUEUE_ANCHOR_CLICK, { detail: { qid } })))
  const queueItem = () => {
    items.set('q1', {
      qid: 'q1',
      instruction: 'Existing request',
      capturedText: 'Old captured text',
    })
    act(() => addQueueAnchor(editor, 'q1', 1, 15))
    reopen()
  }
  return {
    editor,
    target,
    scroller,
    coords,
    select,
    open,
    button,
    input,
    type,
    press,
    pointer,
    reopen,
    queueItem,
    render,
    dispose,
    mountAgain,
    getItem,
    onSendNow,
    onQueueAdd,
    onQueueUpdate,
    onQueueRemove,
  }
}

it('Ask AI appears only for a focused nonempty selection and preserves its target on press', () => {
  const ui = setup()
  expect(ui.target.querySelector('.ai-ask-trigger')).toBeNull()
  ui.select()
  const selection = ui.editor.state.selection
  const trigger = ui.target.querySelector<HTMLButtonElement>('.ai-ask-trigger')!
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  act(() => trigger.dispatchEvent(down))
  expect(down.defaultPrevented).toBe(true)
  expect(ui.editor.state.selection.eq(selection)).toBe(true)
  act(() => ui.editor.commands.setTextSelection(1))
  expect(ui.target.querySelector('.ai-ask-trigger')).toBeNull()
  ui.select()
  act(() => ui.editor.view.dom.blur())
  expect(ui.target.querySelector('.ai-ask-trigger')).toBeNull()
})

it('Ask AI appears for a selection made before its module loaded', () => {
  const ui = setup()
  ui.dispose()
  ui.select()
  expect(ui.target.querySelector('.ai-ask-trigger')).toBeNull()
  ui.mountAgain()
  expect(ui.target.querySelector('.ai-ask-trigger')).not.toBeNull()
})

it.each<Kind>(['text', 'image', 'chart', 'native-chart', 'table', 'cells', 'legacy-table'])(
  'Ask AI suggestions match the selected object and fill without submitting: %s',
  (kind) => {
    const ui = setup(kind)
    ui.open()
    const expected: StringKey[] =
      kind === 'image'
        ? ['aiChipReplaceImage', 'aiChipRegenImage', 'aiChipImageCaption']
        : kind === 'chart' || kind === 'native-chart'
          ? ['aiChipChartData', 'aiChipChartTitle']
          : kind === 'text'
            ? ['aiChipPolish', 'aiChipShorten', 'aiChipExpand', 'aiChipFixGrammar']
            : ['aiChipTableEdit', 'aiChipPolish', 'aiChipFixGrammar']
    expect([...ui.target.querySelectorAll('.ai-ask-chip')].map((el) => el.textContent)).toEqual(
      expected.map((key) => translate('en', key)),
    )
    for (const key of expected) {
      act(() => ui.button(key).click())
      expect(ui.input().value).toBe(translate('en', key))
      expect(document.activeElement).toBe(ui.input())
    }
    expect(ui.onSendNow).not.toHaveBeenCalled()
    expect(ui.onQueueAdd).not.toHaveBeenCalled()
    expect(ui.onQueueUpdate).not.toHaveBeenCalled()
  },
)

it('Ask AI sends a trimmed immediate instruction without queueing or editing the document', () => {
  const ui = setup(),
    before = ui.editor.state.doc
  ui.open()
  expect(ui.button('aiAskSendNow').disabled).toBe(true)
  expect(ui.input().maxLength).toBe(EDIT_INSTRUCTION_MAX)
  ui.type('  Keep the meaning  ')
  const selected = ui.editor.state.selection
  act(() => ui.button('aiAskSendNow').click())
  expect(ui.onSendNow).toHaveBeenCalledExactlyOnceWith('Keep the meaning')
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  expect(ui.target.querySelector('[role="dialog"]')).toBeNull()
  expect(ui.editor.state.selection.eq(selected)).toBe(true)
  expect(ui.editor.state.doc.eq(before)).toBe(true)
  expect(ui.editor.can().undo()).toBe(false)
})

it('Ask AI queues through its button and Enter but ignores blank and composing submissions', () => {
  const ui = setup()
  ui.open()
  ui.type('   ')
  expect(ui.button('aiAskQueue').disabled).toBe(true)
  ui.press('Enter')
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  ui.type('  First request  ')
  ui.press('Enter', { isComposing: true })
  // Safari's commit key comes after the composition
  ui.press('Enter', { keyCode: 229 })
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  act(() => ui.button('aiAskQueue').click())
  expect(ui.onQueueAdd).toHaveBeenNthCalledWith(1, 'First request')
  ui.open()
  ui.type('  Second request  ')
  expect(ui.press('Enter').defaultPrevented).toBe(true)
  expect(ui.onQueueAdd).toHaveBeenNthCalledWith(2, 'Second request')
  expect(ui.onSendNow).not.toHaveBeenCalled()
  expect(ui.target.querySelector('[role="dialog"]')).toBeNull()
})

it('Ask AI keeps immediate requests available when the queue is full', () => {
  const ui = setup()
  ui.open()
  ui.type('Request')
  ui.render({ queueFull: true })
  expect(ui.button('aiAskQueue').disabled).toBe(true)
  expect(ui.button('aiAskQueue').getAttribute('data-tip')).toBeTruthy()
  ui.press('Enter')
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  expect(ui.target.querySelector('[role="dialog"]')).not.toBeNull()
  expect(ui.button('aiAskSendNow').disabled).toBe(false)
  act(() => ui.button('aiAskSendNow').click())
  expect(ui.onSendNow).toHaveBeenCalledExactlyOnceWith('Request')
  ui.open()
  ui.type('Cannot queue')
  ui.pointer(document.body)
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  expect(ui.target.querySelector('[role="dialog"]')).toBeNull()
})

it('Ask AI outside presses queue a nonempty draft and ignore inside presses and blank drafts', () => {
  const ui = setup()
  ui.open()
  ui.type('  Keep this draft  ')
  ui.pointer(ui.input())
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  ui.pointer(document.body)
  expect(ui.onQueueAdd).toHaveBeenCalledExactlyOnceWith('Keep this draft')
  ui.open()
  ui.type(' ')
  ui.pointer(document.body)
  expect(ui.onQueueAdd).toHaveBeenCalledTimes(1)
  expect(ui.target.querySelector('[role="dialog"]')).toBeNull()
})

it('Ask AI Escape and Close discard drafts and release the inactive selection', () => {
  const ui = setup()
  for (const way of ['escape', 'close']) {
    ui.open()
    ui.type('Discard this')
    expect(ui.editor.view.dom.querySelector('.doc-inactive-selection')).not.toBeNull()
    if (way === 'escape') expect(ui.press('Escape').defaultPrevented).toBe(true)
    else act(() => ui.button('appClose').click())
    expect(ui.target.querySelector('[role="dialog"]')).toBeNull()
    expect(ui.editor.view.dom.querySelector('.doc-inactive-selection')).toBeNull()
  }
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  expect(ui.onSendNow).not.toHaveBeenCalled()
})

it('Ask AI reopens a mapped queued target and updates the existing instruction', () => {
  const ui = setup()
  ui.queueItem()
  expect(ui.input().value).toBe('Existing request')
  expect(ui.target.querySelector('.ai-ask-pop-sub')?.textContent).toBe('Selected words')
  expect(ui.target.querySelector('.ai-ask-pop-chips')).toBeNull()
  ui.press('Escape')
  act(() => ui.editor.commands.insertContentAt(1, 'Before '))
  ui.reopen()
  expect(ui.target.querySelector('.ai-ask-pop-sub')?.textContent).toBe('Selected words')
  ui.type('  Updated request  ')
  act(() => ui.button('aiAskUpdate').click())
  expect(ui.onQueueUpdate).toHaveBeenCalledExactlyOnceWith('q1', 'Updated request')
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  expect(ui.onSendNow).not.toHaveBeenCalled()
  expect(ui.editor.getText()).toContain('Before Selected words here')
  ui.reopen()
  ui.type(' Outside update ')
  ui.pointer(document.body)
  expect(ui.onQueueUpdate).toHaveBeenLastCalledWith('q1', 'Outside update')
})

it('Ask AI deletes a queued instruction without sending or updating it', () => {
  const ui = setup(),
    before = ui.editor.state.doc
  ui.queueItem()
  act(() => ui.button('ribbonGroupDelete').click())
  expect(ui.onQueueRemove).toHaveBeenCalledExactlyOnceWith('q1')
  expect(ui.onQueueUpdate).not.toHaveBeenCalled()
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  expect(ui.onSendNow).not.toHaveBeenCalled()
  expect(ui.target.querySelector('[role="dialog"]')).toBeNull()
  expect(ui.editor.state.doc.eq(before)).toBe(true)
  expect(ui.editor.can().undo()).toBe(false)
})

it('Ask AI keeps queued updates available when the queue is full', () => {
  const ui = setup('text', { queueFull: true })
  ui.queueItem()
  ui.type('  Existing item update  ')
  ui.press('Enter', { isComposing: true })
  expect(ui.onQueueUpdate).not.toHaveBeenCalled()
  ui.press('Enter')
  expect(ui.onQueueUpdate).toHaveBeenCalledExactlyOnceWith('q1', 'Existing item update')
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
})

it('Ask AI preserves its instruction and focused field across all 21 live languages', () => {
  const ui = setup()
  ui.open()
  ui.type('Keep this instruction')
  const input = ui.input()
  input.focus()
  input.setSelectionRange(3, 7)
  for (const lang of LANGS) {
    act(() => changeLanguage!(lang))
    expect(ui.input()).toBe(input)
    expect(input.value).toBe('Keep this instruction')
    expect(input.placeholder).toBe(translate(lang, 'aiAskPlaceholder'))
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 7])
  }
})

it('Ask AI disposal removes anchor, viewport and outside-press listeners', () => {
  const ui = setup()
  ui.open()
  ui.type('Must not queue after disposal')
  ui.dispose()
  const calls = ui.coords.mock.calls.length
  ui.reopen()
  ui.pointer(document.body)
  act(() => {
    window.dispatchEvent(new Event('resize'))
    ui.scroller.dispatchEvent(new Event('scroll'))
    ui.editor.commands.setTextSelection({ from: 2, to: 10 })
  })
  expect(ui.getItem).not.toHaveBeenCalled()
  expect(ui.coords).toHaveBeenCalledTimes(calls)
  expect(ui.onQueueAdd).not.toHaveBeenCalled()
  expect(ui.target.children).toHaveLength(0)
})

// docs/spec/accessibility.md, Keyboard › Escape
it('is a dialog named by its title, and Escape gives the focus back to the text', () => {
  const ui = setup()
  ui.open()
  expect(ui.target.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe(
    translate('en', 'aiAskTitle'),
  )
  act(() => ui.input().focus())
  ui.press('Escape')
  expect(ui.target.querySelector('[role="dialog"]')).toBeNull()
  expect(document.activeElement).toBe(ui.editor.view.dom)
})
