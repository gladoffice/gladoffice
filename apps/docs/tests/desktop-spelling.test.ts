// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  SPELL_HIGHLIGHT,
  addToDictionary,
  misspelledRanges,
  replaceSpelling,
  spellTargetAt,
  startSpellMarks,
} from '../src/renderer/desktop-spelling'
import { contextMenuItems } from '../src/renderer/context-menu-model'
import type { EditorContextMenuProps } from '../src/renderer/context-menu-props'

let words: string[]
const invoke = vi.fn(async (command: string, args?: unknown) => {
  if (command === 'spell_languages')
    return { active: ['en-US'], available: ['de-DE', 'en-US'], words }
  if (command === 'spell_add_word') words = [...words, (args as { word: string }).word]
  return true
})
const desktop = {
  spelling: (word: string) => (word === 'wrng' ? ['wrong', 'wring'] : null),
  invoke,
}

function page(): { wrap: HTMLElement; editor: Editor } {
  const wrap = document.createElement('div')
  wrap.className = 'page-wrap'
  wrap.innerHTML =
    '<div class="page-hf page-hf-header">header <b>wr</b>ng<div class="page-hf-tags" spellcheck="false">wrng</div></div>'
  const element = document.createElement('div')
  wrap.append(element)
  document.body.append(wrap)
  const editor = new Editor({
    element,
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'a wrng word' }] },
        {
          type: 'docParagraph',
          content: [
            { type: 'text', text: 'x wr' },
            { type: 'text', text: 'ng', marks: [{ type: 'bold' }] },
          ],
        },
      ],
    },
  })
  editor.view.dom.classList.add('doc-page')
  // a text box's own editor turns the browser's spelling off (protected-editing.ts)
  wrap.insertAdjacentHTML(
    'beforeend',
    '<div class="doc-textbox-editor ProseMirror" spellcheck="false">box wrng</div>',
  )
  return { wrap, editor }
}

const owners = (ranges: Range[]) =>
  ranges.map((range) => {
    expect(range.toString()).toBe('wrng')
    const owner = range.startContainer.parentElement!.closest('.page-hf, .ProseMirror')!
    return owner.classList.contains('doc-page') ? 'body' : owner.classList[0]
  })

function bodyText(editor: Editor): Text {
  return editor.view.dom.querySelector('p')!.firstChild as Text
}

beforeEach(() => {
  words = []
  vi.stubGlobal('gladofficeDesktop', desktop)
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
  document.getSelection()?.removeAllRanges()
})

/** what the red lines are drawn in, as jsdom has no highlights */
function stubHighlights() {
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
  return highlights
}

describe('desktop spelling in the documents editor', () => {
  it('misspelled words in body, header and text box text get the spelling highlight', async () => {
    const { wrap, editor } = page()
    const highlights = stubHighlights()
    const stop = startSpellMarks(wrap)
    await vi.waitFor(() => expect(highlights.has(SPELL_HIGHLIGHT)).toBe(true))
    const drawn = highlights.get(SPELL_HIGHLIGHT)!.ranges
    // a word split by formatting is one word
    expect(owners(drawn)).toEqual(['page-hf', 'body', 'body', 'doc-textbox-editor'])
    // desktop-spelling.css takes Chromium's own line away there: a word never gets two
    expect(wrap.hasAttribute('data-own-spelling')).toBe(true)
    stop()
    expect(highlights.has(SPELL_HIGHLIGHT)).toBe(false)
    expect(wrap.hasAttribute('data-own-spelling')).toBe(false)
    editor.destroy()
  })

  it('the word at the caret is not marked while it is typed', () => {
    const { wrap, editor } = page()
    document.getSelection()!.collapse(bodyText(editor), 4)
    expect(owners(misspelledRanges(wrap))).toEqual(['page-hf', 'body', 'doc-textbox-editor'])
    editor.destroy()
  })

  it('only blocks near the window are read', () => {
    const { wrap, editor } = page()
    const far = { top: 5000, bottom: 5020 } as DOMRect
    const second = editor.view.dom.children[1]!
    vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(far)
    expect(owners(misspelledRanges(wrap))).toEqual(['page-hf', 'body', 'doc-textbox-editor'])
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
    // the text box's text is not the body editor's
    expect(spellTargetAt(document.querySelector('.doc-textbox-editor')!.firstChild, 5)).toBeNull()
    const first = () => editor.state.doc.firstChild!.textContent
    replaceSpelling(target, 'wrong')
    expect(first()).toBe('a wrong word')
    // typing right after the correction is its own undo step
    editor.view.dispatch(editor.state.tr.insertText('!', target.from + 5))
    expect(first()).toBe('a wrong! word')
    editor.commands.undo()
    expect(first()).toBe('a wrong word')
    editor.commands.undo()
    expect(first()).toBe('a wrng word')
    // the word has changed since the right-click: nothing is replaced
    editor.view.dispatch(editor.state.tr.insertText('X', target.from + 1))
    replaceSpelling(target, 'wrong')
    expect(first()).toBe('a wXrng word')
    // a word split by formatting is replaced whole
    const split = editor.view.dom.children[1]!.firstChild!
    const whole = spellTargetAt(split.firstChild ?? split, 3)!
    expect(whole.word).toBe('wrng')
    replaceSpelling(whole, 'wrong')
    expect(editor.state.doc.lastChild!.textContent).toBe('x wrong')
    editor.destroy()
  })

  it('the spelling entries lead the context menu with Add to Dictionary and the languages', async () => {
    vi.stubGlobal('CSS', { highlights: new Map() })
    vi.stubGlobal('Highlight', class {})
    const { wrap, editor } = page()
    const stop = startSpellMarks(wrap)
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
    stop()
    editor.destroy()
  })

  it("our lines replace Chromium's, but on Windows only Chromium's shows", () => {
    const highlights = stubHighlights()
    const { wrap } = page()
    for (const [system, ours] of [
      ['X11; Linux x86_64', true],
      ['Macintosh; Intel Mac OS X 10_15_7', true],
      ['Windows NT 10.0; Win64; x64', false],
    ] as const) {
      vi.stubGlobal('navigator', { userAgent: `Mozilla/5.0 (${system})` })
      const stop = startSpellMarks(wrap)
      expect('ownSpelling' in wrap.dataset, system).toBe(ours)
      vi.useFakeTimers()
      document.dispatchEvent(new Event('selectionchange'))
      vi.runAllTimers()
      vi.useRealTimers()
      expect(highlights.has(SPELL_HIGHLIGHT), system).toBe(ours)
      stop()
    }
  })

  it('on Windows the languages are offered on a right word too, while spelling is on', async () => {
    stubHighlights()
    const { wrap, editor } = page()
    const labels = () =>
      contextMenuItems(
        { editor, menu: { x: 0, y: 0, spell: null } } as unknown as EditorContextMenuProps,
        'en',
        true,
      ).map((item) => item.label)
    for (const [system, offered] of [
      ['X11; Linux x86_64', false],
      ['Windows NT 10.0; Win64; x64', true],
    ] as const) {
      vi.stubGlobal('navigator', { userAgent: `Mozilla/5.0 (${system})` })
      invoke.mockClear()
      const stop = startSpellMarks(wrap)
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('spell_languages'))
      await Promise.resolve()
      expect(labels().includes('Spelling Language'), system).toBe(offered)
      if (offered) expect(labels().at(-1)).toBe('Spelling Language')
      // Review › Spelling turned off
      stop()
      expect(labels(), system).not.toContain('Spelling Language')
    }
    editor.destroy()
  })

  it('on Windows two languages offer no corrections, as they came for a right word', async () => {
    const { wrap, editor } = page()
    stubHighlights()
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
    for (const active of [['de-DE'], ['en-US', 'de-DE']]) {
      invoke.mockResolvedValueOnce({ active, available: ['en-US', 'de-DE'], words: [] })
      const stop = startSpellMarks(wrap)
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('spell_languages'))
      await Promise.resolve()
      expect(spellTargetAt(bodyText(editor), 3) !== null, active.join()).toBe(active.length === 1)
      stop()
      invoke.mockClear()
    }
    editor.destroy()
  })

  it('a word added to the dictionary loses its line, though the checker still refuses it', async () => {
    const { wrap, editor } = page()
    const highlights = stubHighlights()
    const stop = startSpellMarks(wrap)
    await vi.waitFor(() => expect(highlights.get(SPELL_HIGHLIGHT)?.ranges).toHaveLength(4))
    await addToDictionary('wrng')
    await vi.waitFor(() => expect(highlights.get(SPELL_HIGHLIGHT)!.ranges).toHaveLength(0))
    expect(spellTargetAt(bodyText(editor), 3)).toBeNull()
    stop()
    editor.destroy()
  })
})
