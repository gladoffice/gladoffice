// SPDX-License-Identifier: Apache-2.0
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import type { SectionInfo } from '@gladoffice/docx-engine'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount, unmount, flushSync, tick, type ComponentProps } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { editorExtensions, searchPluginKey } from '@gladoffice/docs-core/editor/extensions'
import { textBoxNode } from '@gladoffice/docs-core/ai/floating-ops'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import Find from '../src/web-svelte/Find.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { loadSelect } from '@gladoffice/ui/svelte/lazy-select'
import { pickOption } from './helpers/select'

vi.mock('react', () => {
  throw new Error('Svelte Find must not import React')
})
const disposers: (() => unknown)[] = []
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn()
})
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
it('Replace All leaves the text of a locked content control and replaces the rest', async () => {
  const pr = '<w:sdtPr><w:id w:val="4"/><w:lock w:val="contentLocked"/></w:sdtPr>'
  const { editor, fill, enter, button } = setup([
    {
      type: 'docParagraph',
      content: [
        { type: 'text', text: 'cat ' },
        { type: 'text', text: 'cat', marks: [{ type: 'inlineSdt', attrs: { key: 1, pr } }] },
        { type: 'text', text: ' cat' },
      ],
    },
  ])
  button('appReplace').click()
  await tick()
  await enter(await fill('.find-input', 'cat'))
  await fill('input[aria-label="Replace with"]', 'dog')
  const said: string[] = []
  setToastEmitter(({ text }) => said.push(text))
  button('appReplaceAll').click()
  setToastEmitter(null)
  await tick()
  expect(said).toEqual([])
  expect(editor.state.doc.textContent).toBe('dog cat dog')
  expect(document.querySelector('.find-elsewhere')?.textContent?.trim()).toBe(
    'Replaced 2. 1 matches are in locked content controls and were not replaced.',
  )
})

function setup(
  content: JSONContent[] = [
    {
      type: 'docParagraph',
      content: [
        { type: 'text', text: 'Cat cat cats ABC ' + String.fromCodePoint(0xff21, 0xff22, 0xff23) },
      ],
    },
  ],
) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: { type: 'doc', content },
  })
  disposers.push(() => editor.destroy())
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps<ComponentProps<typeof Find>>({
    editor,
    lang: 'en',
    onClose: vi.fn(),
    focusFindNonce: 0,
    focusReplaceNonce: 0,
    focusGoToNonce: 0,
  })
  const component = mount(Find, { target, props })
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  flushSync()
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) =>
        b.textContent?.trim() === translate(props.lang, key) ||
        b.getAttribute('aria-label') === translate(props.lang, key),
    )!
  const fill = async (selector: string, value: string) => {
    const input = target.querySelector<HTMLInputElement>(selector)!
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    return input
  }
  const enter = async (input: HTMLElement, shiftKey = false) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true }))
    await tick()
  }
  // the Go To fields are LazySelect: Select itself loads, then a pick is the user's
  const combobox = async (selector = '[role="combobox"]') => {
    await loadSelect()
    await tick()
    return target.querySelector<HTMLButtonElement>(selector)!
  }
  const pick = async (trigger: HTMLElement, value: string) => {
    pickOption(trigger, value)
    await tick()
    await tick()
  }
  return { editor, target, props, button, fill, enter, combobox, pick, dispose }
}
it('Escape in the panel gives the focus back to the text', async () => {
  const { editor, target, props } = setup()
  const input = target.querySelector<HTMLInputElement>('input')!
  input.focus()
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  expect(props.onClose).toHaveBeenCalledOnce()
  expect(document.activeElement).toBe(editor.view.dom)
})
it('Docs Svelte Find refreshes options, validates patterns and navigates capped results', async () => {
  const ui = setup()
  const input = await ui.fill('.find-input', 'cat')
  await ui.enter(input)
  expect(ui.target.querySelector('.find-count')?.textContent).toBe('1/3')
  ui.button('appMatchCase').click()
  await tick()
  expect(ui.target.querySelector('.find-count')?.textContent).toBe('1/2')
  ui.button('appWholeWord').click()
  await tick()
  expect(ui.target.querySelector('.find-count')?.textContent).toBe('1/1')
  ui.button('appUseRegex').click()
  await ui.fill('.find-input', '(')
  await ui.enter(input)
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(ui.target.querySelector('[role=alert]')).not.toBeNull()
  // the field names its error (docs/spec/quality.md, Web platform: form errors)
  expect(document.getElementById(input.getAttribute('aria-describedby')!)).toBe(
    ui.target.querySelector('[role=alert]'),
  )
})
it('Docs Svelte Find replaces fresh matches, groups and paragraph marks with undo', async () => {
  const ui = setup()
  ui.button('appReplace').click()
  await tick()
  await ui.fill('.find-input', 'cat')
  await ui.fill('input[aria-label="Replace with"]', 'dog')
  const replacement = ui.target.querySelector<HTMLInputElement>('input[aria-label="Replace with"]')!
  await ui.enter(replacement)
  expect(ui.editor.state.doc.textContent).toBe(
    'dog cat cats ABC ' + String.fromCodePoint(0xff21, 0xff22, 0xff23),
  )
  ui.editor.commands.undo()
  expect(ui.editor.state.doc.textContent.startsWith('Cat cat cats')).toBe(true)
})
it('Docs Svelte Find focuses shortcut targets and preserves inputs across language changes', async () => {
  const ui = setup()
  await ui.fill('.find-input', 'cat')
  ui.props.focusReplaceNonce = 1
  await tick()
  await tick()
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    translate('en', 'appReplacePlaceholder'),
  )
  ui.props.lang = 'fr'
  await tick()
  expect(ui.target.querySelector<HTMLInputElement>('.find-input')!.value).toBe('cat')
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    translate('fr', 'appReplacePlaceholder'),
  )
  ui.props.focusGoToNonce = 1
  await tick()
  await tick()
  expect(document.activeElement?.classList.contains('find-goto-input')).toBe(true)
})
it('Docs Svelte search cancels stale scans and clears decorations on disposal', async () => {
  const ui = setup()
  const input = await ui.fill('.find-input', 'cat')
  await ui.enter(input)
  expect(searchPluginKey.getState(ui.editor.state)?.find().length).toBe(3)
  await ui.dispose()
  expect(searchPluginKey.getState(ui.editor.state)?.find().length).toBe(0)
})

it('Docs Svelte Find replaces wildcard groups and paragraph marks and undoes Replace All atomically', async () => {
  const ui = setup([{ type: 'docParagraph', content: [{ type: 'text', text: 'cat cat' }] }])
  ui.button('appReplace').click()
  await tick()
  ui.button('appUseWildcards').click()
  await tick()
  const input = await ui.fill('.find-input', '(c)(at)')
  await ui.enter(input)
  await ui.fill('input[aria-label="Replace with"]', '\\2\\1^pnext')
  ui.button('appReplaceAll').click()
  await tick()
  expect(ui.editor.state.doc.childCount).toBe(3)
  expect(ui.editor.state.doc.textBetween(0, ui.editor.state.doc.content.size, '|')).toBe(
    'atc|next atc|next',
  )
  ui.editor.commands.undo()
  await tick()
  expect(ui.editor.state.doc.childCount).toBe(1)
  expect(ui.editor.state.doc.textContent).toBe('cat cat')
})
it('Docs Svelte Find says how many Replace All changed, and names the places that keep the text', async () => {
  const box = textBoxNode({ text: 'A cat', width: 90, height: 40, x: 0, y: 0 })
  if ('error' in box) throw new Error(box.error)
  const ui = setup([
    { type: 'docParagraph', content: [{ type: 'text', text: 'cat cat' }] },
    { ...box.node, attrs: { ...box.node.attrs, previewText: 'as read' } },
  ])
  const notes = ['5', '7'].map((id) => ({
    name: `footnote ${id}`,
    kind: 'footnote' as const,
    text: 'cat',
  }))
  const header = { name: 'header', kind: 'header' as const, text: 'Page\nOld cat' }
  ui.props.outsideBody = () => [header, ...notes, { name: 'footer', kind: 'footer', text: 'dog' }]
  const said = () => ui.target.querySelector('.find-elsewhere')?.textContent?.trim()
  ui.button('appReplace').click()
  await tick()
  const input = await ui.fill('.find-input', 'cat')
  await ui.enter(input)
  expect(said()).toBeUndefined()
  ui.button('appReplaceAll').click()
  await tick()
  expect(said()).toBe('Replaced 2. Still in other places: Header, Footnote, Text Box.')
  ui.props.outsideBody = () => []
  const kept = ui.editor.state.doc.child(1)
  const textboxes = [{ ...kept.attrs.textboxes[0], paras: [{ runs: [{ text: 'A dog' }] }] }]
  const at = ui.editor.state.doc.child(0).nodeSize
  ui.editor.view.dispatch(
    ui.editor.state.tr.setNodeMarkup(at, undefined, { ...kept.attrs, textboxes }),
  )
  await tick()
  expect(said()).toBe('Replaced 2.')
  await ui.fill('.find-input', 'other')
  expect(said()).toBeUndefined()
})
it('Docs Svelte Find replaces all in the other places too, also where the body has no match', async () => {
  const ui = setup()
  let header = 'Contract cat'
  const asked = vi.fn()
  ui.props.outsideBody = () => [{ name: 'header', kind: 'header', text: header }]
  ui.props.replaceElsewhere = async (op: { find?: unknown; replace?: unknown }, joins: boolean) => {
    asked(op.find, op.replace, joins)
    header = header.replace(String(op.find), String(op.replace))
    return 1
  }
  const said = () => ui.target.querySelector('.find-elsewhere')?.textContent?.trim()
  const button = () => ui.button('appReplaceAll')
  ui.button('appReplace').click()
  await tick()
  await ui.enter(await ui.fill('.find-input', 'Contract'))
  expect(button().disabled).toBe(false)
  await ui.fill('input[aria-label="Replace with"]', 'Offer')
  button().click()
  await vi.waitFor(() => expect(said()).toBe('Replaced 1.'))
  expect(asked).toHaveBeenLastCalledWith('Contract', 'Offer', false)
  // the new text holds the old one: nothing is left all the same
  await ui.enter(await ui.fill('.find-input', 'cat'))
  await ui.fill('input[aria-label="Replace with"]', 'cat food')
  button().click()
  await vi.waitFor(() => expect(said()).toBe('Replaced 4.'))
  expect(asked).toHaveBeenLastCalledWith('cat', 'cat food', true)
})
it('Docs Svelte Find names the places that hold a text the body does not', async () => {
  const ui = setup()
  ui.props.outsideBody = () => [{ name: 'header', kind: 'header', text: 'Contract' }]
  const input = await ui.fill('.find-input', 'contract')
  await ui.enter(input)
  const said = () => ui.target.querySelector('.find-elsewhere')?.textContent?.trim()
  expect(ui.target.querySelector('.find-count')!.textContent).toBe('No results')
  expect(said()).toBe('Still in other places: Header.')
  ui.button('appMatchCase').click()
  await tick()
  expect(said()).toBeUndefined()
})
it('Docs Svelte Find searches full-width text and exposes selectable result context', async () => {
  const ui = setup()
  const input = await ui.fill('.find-input', 'ABC')
  await ui.enter(input)
  expect(ui.target.querySelector('.find-count')!.textContent).toBe('1/2')
  ui.target.querySelector<HTMLButtonElement>('.find-results-toggle')!.click()
  await tick()
  expect(ui.target.querySelectorAll('[role=option]')).toHaveLength(2)
  ui.target.querySelectorAll<HTMLButtonElement>('[role=option]')[1].click()
  await tick()
  expect(ui.target.querySelector('.find-count')!.textContent).toBe('2/2')
  await ui.enter(input, true)
  expect(ui.target.querySelector('.find-count')!.textContent).toBe('1/2')
  ui.button('appMatchWidth').click()
  await tick()
  expect(ui.target.querySelector('.find-count')!.textContent).toBe('1/1')
})
it('Docs Svelte Find fences read-only replacement and disposes the previous editor on replacement', async () => {
  const ui = setup()
  const input = await ui.fill('.find-input', 'cat')
  await ui.enter(input)
  ui.button('appReplace').click()
  await tick()
  await ui.fill('input[aria-label="Replace with"]', 'X')
  const replace = ui.target.querySelector<HTMLButtonElement>('.find-action')!
  ui.editor.setEditable(false)
  replace.click()
  await tick()
  expect(ui.editor.state.doc.textContent.startsWith('Cat cat')).toBe(true)
  expect(ui.target.querySelectorAll('[role=tab]')).toHaveLength(2)
  ui.props.focusReplaceNonce = 1
  await tick()
  expect(document.activeElement).toBe(input)
  const second = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: '<p>Other</p>',
  })
  disposers.push(() => second.destroy())
  ui.props.editor = second
  await tick()
  await tick()
  expect(searchPluginKey.getState(ui.editor.state)?.find()).toHaveLength(0)
  expect(ui.target.querySelector<HTMLInputElement>('.find-input')!.value).toBe('')
})

it('Docs Svelte Find routes every Go To target and relative movement', async () => {
  const paragraph = (text: string, attrs = {}): JSONContent => ({
    type: 'docParagraph',
    attrs,
    content: [{ type: 'text', text }],
  })
  const ui = setup([
    { type: 'docHeading', attrs: { level: 1 }, content: [{ type: 'text', text: 'First' }] },
    paragraph('Bookmark text', { bookmarks: ['anchor'] }),
    {
      type: 'docParagraph',
      content: [
        { type: 'text', text: 'Comment', marks: [{ type: 'comment', attrs: { ids: 'c1' } }] },
      ],
    },
    {
      type: 'docParagraph',
      content: [
        { type: 'text', text: 'Notes' },
        { type: 'docNoteRef', attrs: { kind: 'footnote', num: 1, id: '1' } },
        { type: 'docNoteRef', attrs: { kind: 'endnote', num: 1, id: '2' } },
      ],
    },
    {
      type: 'docTable',
      content: [
        { type: 'docTableRow', content: [{ type: 'docTableCell', content: [paragraph('Cell')] }] },
      ],
    },
    { type: 'docHeading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Last' }] },
  ])
  const blocks = [...ui.editor.view.dom.children].map((el, i) => ({
    el: el as HTMLElement,
    docxIndex: i,
    section: i < 5 ? 0 : 1,
    top: i * 30,
    height: 30,
  }))
  ui.props.layout = () => ({
    blocks,
    sections: [{} as SectionInfo, {} as SectionInfo],
    slices: [
      { start: 0, end: 150, section: 0 },
      { start: 150, end: 180, section: 0 },
    ],
  })
  ui.props.focusGoToNonce = 1
  await tick()
  await tick()
  const select = await ui.combobox()
  const selectTarget = (value: string) => ui.pick(select, value)
  const go = async (value: string) => {
    const input = await ui.fill('.find-goto-input', value)
    await ui.enter(input)
  }
  for (const [target, number, expected] of [
    ['page', '2', 'Last'],
    ['section', '2', 'Last'],
    ['line', '2', 'Bookmark text'],
    ['heading', '1', 'First'],
    ['table', '1', 'Cell'],
    ['comment', '1', 'Comment'],
  ] as const) {
    await selectTarget(target)
    await go(number)
    expect(ui.editor.state.selection.$from.parent.textContent, target).toBe(expected)
    expect(ui.target.querySelector('.find-hint-miss')).toBeNull()
  }
  for (const target of ['footnote', 'endnote']) {
    await selectTarget(target)
    await go('1')
    expect(ui.editor.state.selection.$from.nodeAfter?.type.name, target).toBe('docNoteRef')
    expect(ui.editor.state.selection.$from.nodeAfter?.attrs.kind, target).toBe(target)
  }
  await selectTarget('bookmark')
  const bookmarks = ui.target.querySelector<HTMLButtonElement>('.find-goto-input')!
  expect(bookmarks.getAttribute('role')).toBe('combobox')
  expect(document.activeElement).toBe(bookmarks)
  await ui.pick(bookmarks, 'anchor')
  expect(bookmarks.value).toBe('anchor')
  await ui.enter(bookmarks)
  expect(ui.editor.state.selection.$from.parent.textContent).toBe('Bookmark text')
  await selectTarget('heading')
  await go('1')
  await go('+1')
  expect(ui.editor.state.selection.$from.parent.textContent).toBe('Last')
  await go('-1')
  expect(ui.editor.state.selection.$from.parent.textContent).toBe('First')
  ui.button('appGoToNext').click()
  await tick()
  expect(ui.editor.state.selection.$from.parent.textContent).toBe('Last')
  ui.button('appGoToPrevious').click()
  await tick()
  expect(ui.editor.state.selection.$from.parent.textContent).toBe('First')
  await go('wrong')
  expect(ui.target.querySelector('.find-hint-miss')!.textContent).toBe(
    translate('en', 'appGoToNotFound'),
  )
  const field = ui.target.querySelector<HTMLInputElement>('.find-goto-input')!
  expect(field.getAttribute('aria-invalid')).toBe('true')
  expect(document.getElementById(field.getAttribute('aria-describedby')!)).toBe(
    ui.target.querySelector('.find-hint-miss'),
  )
  ui.props.layout = () => null
  await selectTarget('page')
  await go('1')
  expect(ui.target.querySelector('.find-hint-miss')).not.toBeNull()
})

it('the results of Find are one Tab stop that takes the arrow keys', async () => {
  const { enter, fill } = setup()
  await enter(await fill('.find-input', 'cat'))
  document.querySelector<HTMLButtonElement>('.find-results-toggle')!.click()
  await tick()
  const results = [...document.querySelectorAll<HTMLElement>('.find-result')]
  expect(results).toHaveLength(3)
  expect(results.filter((result) => result.tabIndex === 0)).toHaveLength(1)
  results[0]!.focus()
  results[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  expect(document.activeElement).toBe(results[1])
  expect(results.map((result) => result.tabIndex)).toEqual([-1, 0, -1])
})

it('Docs Svelte Find caps the visible result list while retaining navigation across all matches', async () => {
  const ui = setup([
    { type: 'docParagraph', content: [{ type: 'text', text: 'hit '.repeat(503) }] },
  ])
  const input = await ui.fill('.find-input', 'hit')
  await ui.enter(input)
  ui.target.querySelector<HTMLButtonElement>('.find-results-toggle')!.click()
  await tick()
  expect(ui.target.querySelector('.find-count')!.textContent).toBe('1/503')
  expect(ui.target.querySelectorAll('[role=option]')).toHaveLength(500)
  expect(ui.target.querySelector('.find-results-note')!.textContent).toContain('503')
  await ui.enter(input, true)
  expect(ui.target.querySelector('.find-count')!.textContent).toBe('503/503')
})

it('Docs Svelte Go To synchronizes the document caret without losing field focus', async () => {
  const ui = setup([
    { type: 'docHeading', attrs: { level: 1 }, content: [{ type: 'text', text: 'First' }] },
    { type: 'docHeading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Last' }] },
  ])
  ui.editor.commands.setTextSelection(1)
  ui.editor.view.focus()
  ui.props.focusGoToNonce = 1
  await tick()
  await tick()
  await ui.pick(await ui.combobox(), 'heading')
  const input = await ui.fill('.find-goto-input', '2')
  await ui.enter(input)
  expect(ui.editor.state.selection.$from.parent.textContent).toBe('Last')
  expect(document.activeElement).toBe(input)
  ui.editor.view.dom.focus()
  await tick()
  const selection = document.getSelection()!
  const position = ui.editor.view.posAtDOM(selection.anchorNode!, selection.anchorOffset)
  expect(TextSelection.near(ui.editor.state.doc.resolve(position)).$from.parent.textContent).toBe(
    'Last',
  )
})
