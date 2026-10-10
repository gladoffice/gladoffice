// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: verify stable native controls, live callbacks and document-derived state without React hooks.
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from 'vitest'
import { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { tableModelToPmNode } from '@gladoffice/docs-core/editor/convert'
import { cachedByDoc } from '../src/renderer/doc-cache'
import {
  computeFormatState,
  EMPTY_FORMAT_STATE,
} from '../src/renderer/components/ribbon-format-state'
import Ribbon from '../src/web-svelte/Ribbon.svelte'
import CommentsPanel from '../src/web-svelte/CommentsPanel.svelte'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { ribbonProps } from './helpers/ribbon-props'
import {
  act,
  render,
  nativeRoot,
  nativeRootEnvironment,
  preloadNativeRoot,
  NATIVE_ROOT_PRELOAD_MS,
} from './helpers/native-test-ui'
beforeAll(preloadNativeRoot, NATIVE_ROOT_PRELOAD_MS)

vi.mock('react', () => {
  throw new Error('Render isolation must exercise native Svelte components')
})
beforeEach(nativeRootEnvironment)
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function makeEditor(): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'hello world plain' }] },
        { type: 'docHeading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
        {
          type: 'docParagraph',
          content: [{ type: 'text', text: 'bold', marks: [{ type: 'bold' }] }],
        },
      ],
    },
  })
}

describe('cachedByDoc', () => {
  it('computes once per doc reference and recomputes on a new doc', () => {
    const editor = makeEditor()
    const compute = vi.fn((d: PmNode) => d.textContent.length)
    const cached = cachedByDoc(compute)
    const doc1 = editor.state.doc
    expect(cached(doc1)).toBe(doc1.textContent.length)
    expect(cached(doc1)).toBe(doc1.textContent.length)
    expect(compute).toHaveBeenCalledTimes(1)
    editor.commands.insertContentAt(2, 'x')
    const doc2 = editor.state.doc
    expect(doc2).not.toBe(doc1)
    cached(doc2)
    expect(compute).toHaveBeenCalledTimes(2)
    editor.destroy()
  })
})

describe('computeFormatState', () => {
  it('returns the shared empty state without an editor', () => {
    expect(computeFormatState(null)).toBe(EMPTY_FORMAT_STATE)
  })

  it('is shallow-stable across caret moves inside uniform text', () => {
    const editor = makeEditor()
    editor.commands.setTextSelection(3)
    const a = computeFormatState(editor)
    editor.commands.setTextSelection(8)
    const b = computeFormatState(editor)
    expect(a).not.toBe(b)
    expect(
      Object.keys(a).every((key) => Object.is(a[key as keyof typeof a], b[key as keyof typeof b])),
    ).toBe(true)
    editor.destroy()
  })

  it('tracks mark, heading and doc changes', () => {
    const editor = makeEditor()
    editor.commands.setTextSelection(3)
    const plain = computeFormatState(editor)
    expect(plain.bold).toBe(false)
    expect(plain.headingLevel).toBeNull()
    expect(plain.docEmpty).toBe(false)
    expect(plain.doc).toBe(editor.state.doc)

    editor.commands.setTextSelection(28) // inside the bold run
    const bold = computeFormatState(editor)
    expect(bold.bold).toBe(true)
    expect(bold).not.toEqual(plain)

    editor.commands.setTextSelection(21) // inside the heading
    const heading = computeFormatState(editor)
    expect(heading.headingLevel).toBe(2)

    editor.commands.insertContentAt(3, 'x')
    const edited = computeFormatState(editor)
    expect(edited.doc).not.toBe(plain.doc)
    editor.destroy()
  })

  it('captures table context at the caret', () => {
    const editor = makeEditor()
    const table = {
      rows: [
        [{ paras: ['a'] }, { paras: ['b'] }],
        [{ paras: ['c'] }, { paras: ['d'] }],
      ],
      colWidthsPct: [50, 50],
    }
    editor.commands.insertContentAt(editor.state.doc.content.size, tableModelToPmNode(table))
    let cellPos = -1
    editor.state.doc.descendants((node, pos) => {
      if (cellPos === -1 && ['docTableCell', 'docTableHeader'].includes(node.type.name)) {
        cellPos = pos
      }
    })
    expect(cellPos).toBeGreaterThan(0)
    editor.commands.setTextSelection(cellPos + 2)
    const fs = computeFormatState(editor)
    expect(fs.inTable).toBe(true)
    expect(fs.cellKey).not.toBeNull()
    editor.destroy()
  })
})

const noop = () => {}

function ribbonView(editor: Editor, onFind = noop) {
  return render(Ribbon, {
    ...ribbonProps(editor, computeFormatState(editor)),
    lang: 'en',
    onFind,
    pickImage: async () => null,
    windowCommands: {
      openNew: async () => {},
      list: async () => [],
      focus: async () => {},
    },
  })
}

describe('Ribbon render isolation', () => {
  it('preserves the focused font draft and control identity across equal prop updates', async () => {
    const editor = makeEditor()
    editor.commands.setTextSelection(3)
    const view = ribbonView(editor)
    const input = view.container.querySelector<HTMLInputElement>(
      `input[aria-label="${translate('en', 'ribbonFontFamilyTip')}"]`,
    )!
    act(() => {
      input.focus()
      input.value = 'Draft family'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const selection = editor.state.selection.toJSON()
    view.rerender({ ...view.props, formatState: { ...view.props.formatState } })
    expect(view.container.querySelector('input')).toBe(input)
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('Draft family')
    expect(editor.state.selection.toJSON()).toEqual(selection)
    await view.unmount()
    editor.destroy()
  })

  it('retains controls while reflecting changed formatting state', async () => {
    const editor = makeEditor()
    editor.commands.setTextSelection(3)
    const view = ribbonView(editor)
    const bold = view.container.querySelector<HTMLButtonElement>(
      `button[aria-label="${translate('en', 'ribbonBoldTip')}"]`,
    )!
    expect(bold.classList.contains('active')).toBe(false)
    editor.commands.setTextSelection(28)
    view.rerender({ formatState: computeFormatState(editor) })
    expect(
      view.container.querySelector(`button[aria-label="${translate('en', 'ribbonBoldTip')}"]`),
    ).toBe(bold)
    expect(bold.classList.contains('active')).toBe(true)
    await view.unmount()
    editor.destroy()
  })

  it('dispatches existing controls into the latest callback', async () => {
    const editor = makeEditor()
    const first = vi.fn()
    const latest = vi.fn()
    const view = ribbonView(editor, first)
    const find = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.dataset.tip === translate('en', 'ribbonFindTip'),
    )!
    view.rerender({ onFind: latest })
    act(() => find.click())
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledOnce()
    expect(find.isConnected).toBe(true)
    await view.unmount()
    editor.destroy()
  })

  it('native document caret updates preserve ribbon inputs and report current marks', async () => {
    const view = await nativeRoot()
    const editor = view.controller.editor
    editor.commands.setContent(makeEditorContent())
    act(() => editor.commands.setTextSelection(3))
    const input = view.container.querySelector<HTMLInputElement>(
      `input[aria-label="${translate('en', 'ribbonFontFamilyTip')}"]`,
    )!
    const before = editor.state.doc
    act(() => editor.commands.setTextSelection(8))
    expect(
      view.container.querySelector(`input[aria-label="${translate('en', 'ribbonFontFamilyTip')}"]`),
    ).toBe(input)
    expect(view.controller.formatState.bold).toBe(false)
    act(() => editor.commands.setTextSelection(28))
    expect(view.controller.formatState.bold).toBe(true)
    expect(editor.state.doc).toBe(before)
  })
})

function makeEditorContent() {
  const editor = makeEditor()
  const content = editor.getJSON()
  editor.destroy()
  return content
}

describe('CommentsPanel anchor scan', () => {
  it('shows anchor text collected in a single DOM pass', () => {
    const editor = makeEditor()
    const pm = document.createElement('div')
    pm.className = 'ProseMirror'
    const span = document.createElement('span')
    span.className = 'doc-comment'
    span.dataset.commentIds = 'c1'
    span.textContent = 'anchored text'
    pm.appendChild(span)
    document.body.appendChild(pm)

    const comments = [{ id: 'c1', author: 'A', text: 'note', done: false }]
    const { unmount, container } = render(CommentsPanel, {
      lang: 'en',
      anchorRoot: pm,
      comments: comments as never,
      docNode: editor.state.doc,
      composing: false,
      onSubmitNew: noop,
      onReply: noop,
      onEdit: noop,
      onResolve: noop,
      onCancelNew: noop,
      onDelete: noop,
      onClose: noop,
    })
    expect(container.querySelector('.comment-anchor')?.textContent).toContain('anchored text')
    void unmount()
    pm.remove()
    editor.destroy()
  })
})
