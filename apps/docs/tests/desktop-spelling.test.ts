// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  SPELL_HIGHLIGHT,
  misspelledRanges,
  replaceSpelling,
  spellTargetAt,
  startSpellMarks,
} from '../src/renderer/desktop-spelling'
import { contextMenuItems } from '../src/renderer/context-menu-model'
import type { EditorContextMenuProps } from '../src/renderer/context-menu-props'

const invoke = vi.fn(async (command: string, _args?: unknown) =>
  command === 'spell_languages' ? { active: ['en-US'], available: ['de-DE', 'en-US'] } : true,
)
const desktop = {
  spelling: (word: string) => (word === 'wrng' ? ['wrong', 'wring'] : null),
  invoke,
}

function page(): { wrap: HTMLElement; editor: Editor } {
  const wrap = document.createElement('div')
  wrap.className = 'page-wrap'
  wrap.innerHTML =
    '<div class="page-hf page-hf-header">header wrng<div class="page-hf-tags" spellcheck="false">wrng</div></div>'
  const element = document.createElement('div')
  wrap.append(element)
  document.body.append(wrap)
  const editor = new Editor({
    element,
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'a wrng word' }] }],
    },
  })
  editor.view.dom.classList.add('doc-page')
  wrap.insertAdjacentHTML('beforeend', '<div class="doc-textbox">box wrng</div>')
  return { wrap, editor }
}

function bodyText(editor: Editor): Text {
  return editor.view.dom.querySelector('p')!.firstChild as Text
}

beforeEach(() => {
  vi.stubGlobal('gladofficeDesktop', desktop)
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
  document.getSelection()?.removeAllRanges()
})

describe('desktop spelling in the documents editor', () => {
  it('misspelled words in body, header and text box text get the spelling highlight', async () => {
    const { wrap, editor } = page()
    const highlights = new Map<string, { ranges: Range[] }>()
    vi.stubGlobal('CSS', { highlights })
    vi.stubGlobal(
      'Highlight',
      class {
        ranges: Range[]
        constructor(...ranges: Range[]) {
          this.ranges = ranges
        }
      },
    )
    const stop = startSpellMarks(wrap)
    const drawn = highlights.get(SPELL_HIGHLIGHT)!.ranges
    expect(drawn.map((range) => range.startContainer.parentElement?.className)).toEqual([
      'page-hf page-hf-header',
      '',
      'doc-textbox',
    ])
    expect(drawn.every((range) => range.toString() === 'wrng')).toBe(true)
    stop()
    expect(highlights.has(SPELL_HIGHLIGHT)).toBe(false)
    editor.destroy()
  })

  it('the word at the caret is not marked while it is typed', () => {
    const { wrap, editor } = page()
    document.getSelection()!.collapse(bodyText(editor), 4)
    expect(
      misspelledRanges(wrap).map((range) => range.startContainer.parentElement?.className),
    ).toEqual(['page-hf page-hf-header', 'doc-textbox'])
    editor.destroy()
  })

  it('no spelling marks without the desktop checker', () => {
    vi.stubGlobal('gladofficeDesktop', undefined)
    const highlights = new Map()
    vi.stubGlobal('CSS', { highlights })
    vi.stubGlobal('Highlight', class {})
    const { wrap, editor } = page()
    startSpellMarks(wrap)()
    expect(highlights.size).toBe(0)
    expect(spellTargetAt(bodyText(editor), 3)).toBeNull()
    editor.destroy()
  })

  it('a suggestion replaces the word as one undoable edit', () => {
    const { editor } = page()
    const target = spellTargetAt(bodyText(editor), 3)!
    expect(target).toMatchObject({ word: 'wrng', suggestions: ['wrong', 'wring'] })
    expect(spellTargetAt(document.querySelector('.doc-textbox')!.firstChild, 5)).toBeNull()
    replaceSpelling(target, 'wrong')
    expect(editor.state.doc.textContent).toBe('a wrong word')
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('a wrng word')
    // the word has changed since the right-click: nothing is replaced
    editor.view.dispatch(editor.state.tr.insertText('X', target.from + 1))
    replaceSpelling(target, 'wrong')
    expect(editor.state.doc.textContent).toBe('a wXrng word')
    editor.destroy()
  })

  it('the spelling entries lead the context menu with Add to Dictionary and the languages', async () => {
    vi.stubGlobal('CSS', { highlights: new Map() })
    vi.stubGlobal('Highlight', class {})
    const { wrap, editor } = page()
    startSpellMarks(wrap)
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('spell_languages'))
    await Promise.resolve()
    const spell = spellTargetAt(bodyText(editor), 3)!
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, spell.from)),
    )
    const items = contextMenuItems(
      { editor, menu: { x: 0, y: 0, spell } } as unknown as EditorContextMenuProps,
      'en',
      true,
    )
    expect(items.slice(0, 5).map((item) => item.label)).toEqual([
      'wrong',
      'wring',
      'Add to Dictionary',
      'Spelling Language',
      '',
    ])
    expect(items[0]).toMatchObject({ strong: true, spelling: true })
    expect(items[3]!.children!.map((child) => child.label)).toEqual([
      'German (Germany)',
      '✓ American English',
    ])
    items[2]!.run!()
    expect(invoke).toHaveBeenCalledWith('spell_add_word', { word: 'wrng' })
    items[3]!.children![0]!.run!()
    expect(invoke).toHaveBeenCalledWith('spell_set_languages', { languages: ['en-US', 'de-DE'] })
    const none = contextMenuItems(
      {
        editor,
        menu: { x: 0, y: 0, spell: { ...spell, suggestions: [] } },
      } as unknown as EditorContextMenuProps,
      'en',
      true,
    )
    expect(none[0]).toMatchObject({ label: 'No Suggestions', disabled: true })
    editor.destroy()
  })
})
