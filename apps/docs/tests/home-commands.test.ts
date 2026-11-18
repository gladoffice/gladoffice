// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import { Editor, type JSONContent } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createCommandRegistry } from '@gladoffice/docs-core/commands'
import { homeCommandDefinitions } from '../src/renderer/home-commands'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

vi.mock('react', () => {
  throw new Error('Home commands must not load React')
})

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
})

function makeEditor(content?: JSONContent[]): Editor {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: content ?? [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original' }] }],
    },
  })
  editors.push(editor)
  editor.commands.selectAll()
  return editor
}

function setup(editor = makeEditor()) {
  let target = editor
  let loaded = true
  let styles = false
  let marks = false
  const find = vi.fn()
  const replace = vi.fn()
  const commands = createCommandRegistry(
    homeCommandDefinitions({
      editor,
      target: () => target,
      hasDocument: () => loaded,
      find,
      replace,
      stylesVisible: () => styles,
      showStyles: (value) => {
        styles = value
      },
      marksVisible: () => marks,
      showMarks: (value) => {
        marks = value
      },
    }),
  )
  return {
    editor,
    commands,
    find,
    replace,
    target: (value: Editor) => {
      target = value
    },
    loaded: (value: boolean) => {
      loaded = value
    },
  }
}

it.each(['bold', 'italic', 'underline', 'strike'] as const)(
  'Docs Home character commands preserve selection, run attributes and undo (%s)',
  async (mark) => {
    const editor = makeEditor([
      {
        type: 'docParagraph',
        content: [
          {
            type: 'text',
            text: 'Original',
            marks: [
              {
                type: 'docTextStyle',
                attrs: { fontAscii: 'Georgia', sizeHalfPoints: 27, color: '123456' },
              },
            ],
          },
        ],
      },
    ])
    editor.commands.setTextSelection({ from: 2, to: 6 })
    const before = editor.getJSON()
    const selection = editor.state.selection.toJSON()
    const { commands } = setup(editor)
    expect(commands.state(mark).checked).toBe(false)
    expect(await commands.execute(mark)).toBe(true)
    expect(editor.state.selection.toJSON()).toEqual(selection)
    expect(commands.state(mark).checked).toBe(true)
    expect(editor.getAttributes('docTextStyle')).toMatchObject({
      fontAscii: 'Georgia',
      sizeHalfPoints: 27,
      color: '123456',
    })
    const after = editor.getJSON()
    expect(editor.commands.undo()).toBe(true)
    expect(editor.getJSON()).toEqual(before)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.getJSON()).toEqual(after)
  },
)

it.each(['subscript', 'superscript'] as const)(
  'Docs Home character commands preserve stored marks and toggle vertical alignment (%s)',
  async (kind) => {
    const { editor, commands } = setup()
    editor.commands.setTextSelection(4)
    editor.commands.setMark('docTextStyle', { fontAscii: 'Georgia', color: '123456' })
    await commands.execute(kind)
    editor.view.dispatch(editor.state.tr.insertText('x'))
    expect(editor.getAttributes('docTextStyle')).toMatchObject({
      vertAlign: kind,
      fontAscii: 'Georgia',
      color: '123456',
    })
    expect(commands.state(kind).checked).toBe(true)
    await commands.execute(kind)
    editor.view.dispatch(editor.state.tr.insertText('y'))
    expect(editor.getAttributes('docTextStyle')).toMatchObject({
      vertAlign: null,
      fontAscii: 'Georgia',
      color: '123456',
    })
  },
)

it('Docs Home Superscript in the ribbon saves w:vertAlign superscript on the selected run, and undo restores the plain run', async () => {
  const view = await nativeRetirementDocs()
  const editor = view.controller.editor
  const paragraph = editor.schema.nodeFromJSON({
    type: 'docParagraph',
    content: [{ type: 'text', text: 'E=mc2' }],
  })
  editor.view.dispatch(
    editor.state.tr
      .replaceWith(0, editor.state.doc.content.size, paragraph)
      .setMeta('addToHistory', false),
  )
  // "2" is 5..6
  editor.commands.setTextSelection({ from: 5, to: 6 })
  flushSync()
  const before = editor.getJSON()
  const documentXml = async () =>
    strFromU8(unzipSync((await view.controller.serializeDocument()).bytes)['word/document.xml']!)
  const superscript = view.target.querySelector<HTMLButtonElement>(
    '[data-command="home.superscript"]',
  )!
  superscript.click()
  flushSync()
  expect(superscript.getAttribute('aria-pressed')).toBe('true')
  expect(editor.getAttributes('docTextStyle').vertAlign).toBe('superscript')
  expect([editor.state.selection.from, editor.state.selection.to]).toEqual([5, 6])
  const xml = await documentXml()
  expect(xml).toMatch(/<w:vertAlign w:val="superscript"\/>(?:(?!<\/w:r>)[\s\S])*<w:t[^>]*>2<\/w:t>/)
  expect(xml).toMatch(/<w:t[^>]*>E=mc<\/w:t>/)
  expect(xml.match(/<w:vertAlign /g)).toHaveLength(1)
  editor.commands.undo()
  flushSync()
  expect(editor.getJSON()).toEqual(before)
  expect(await documentXml()).not.toContain('<w:vertAlign')
})

it('Docs Home clear formatting preserves paragraph layout and undoes exactly', async () => {
  const editor = makeEditor([
    {
      type: 'docParagraph',
      attrs: { align: 'center', indentLeft: 720 },
      content: [
        {
          type: 'text',
          text: 'Formatted',
          marks: [
            { type: 'bold' },
            { type: 'italic' },
            {
              type: 'docTextStyle',
              attrs: { fontAscii: 'Georgia', sizeHalfPoints: 30, highlight: 'yellow' },
            },
          ],
        },
      ],
    },
  ])
  const { commands } = setup(editor)
  const before = editor.getJSON()
  await commands.execute('clear-formatting')
  expect(editor.state.doc.firstChild!.firstChild!.marks).toEqual([])
  expect(editor.state.doc.firstChild!.attrs).toMatchObject({ align: 'center', indentLeft: 720 })
  expect(editor.state.doc.textContent).toBe('Formatted')
  editor.commands.undo()
  expect(editor.getJSON()).toEqual(before)
})

it.each(['left', 'center', 'right', 'justify'] as const)(
  'Docs Home paragraph commands preserve direction, indentation and undo (%s)',
  async (align) => {
    const editor = makeEditor([
      {
        type: 'docParagraph',
        attrs: { indentLeft: 720 },
        content: [{ type: 'text', text: 'First' }],
      },
      {
        type: 'docParagraph',
        attrs: { bidi: true, indentLeft: 1440 },
        content: [{ type: 'text', text: 'Second' }],
      },
    ])
    const { commands } = setup(editor)
    const before = editor.getJSON()
    await commands.execute(`align-${align}`)
    expect(editor.state.doc.child(0).attrs).toMatchObject({
      align: align === 'left' ? null : align,
      indentLeft: 720,
    })
    expect(editor.state.doc.child(1).attrs).toMatchObject({
      align: align === 'right' ? null : align,
      bidi: true,
      indentLeft: 1440,
    })
    expect(editor.state.doc.textContent).toBe('FirstSecond')
    editor.commands.undo()
    expect(editor.getJSON()).toEqual(before)
  },
)

it('Docs Home direction and indent commands use the existing paragraph operations', async () => {
  const { editor, commands } = setup()
  const before = editor.getJSON()
  await commands.execute('direction-rtl')
  expect(editor.state.doc.firstChild!.attrs.bidi).toBe(true)
  expect(commands.state('align-right').checked).toBe(true)
  editor.commands.undo()
  expect(editor.getJSON()).toEqual(before)
  await commands.execute('indent-increase')
  expect(editor.state.doc.firstChild!.attrs.indentLeft).toBe(720)
  await commands.execute('indent-decrease')
  expect(editor.state.doc.firstChild!.attrs.indentLeft).toBeNull()
})

it('Docs Home commands target the active sub-editor and fence read-only edits', async () => {
  const { editor, commands, target } = setup()
  const sub = makeEditor()
  target(sub)
  const body = editor.getJSON()
  await commands.execute('bold')
  expect(sub.isActive('bold')).toBe(true)
  expect(editor.getJSON()).toEqual(body)
  expect(commands.state('indent-increase').enabled).toBe(false)
  expect(await commands.execute('direction-rtl')).toBe(false)
  const subBefore = sub.getJSON()
  const depth = undoDepth(sub.state)
  editor.setEditable(false)
  expect(await commands.execute('italic')).toBe(false)
  expect(sub.getJSON()).toEqual(subBefore)
  expect(undoDepth(sub.state)).toBe(depth)
  editor.setEditable(true)
  sub.setEditable(false)
  expect(await commands.execute('clear-formatting')).toBe(false)
  expect(sub.getJSON()).toEqual(subBefore)
})

it('Docs Home Editing and view commands share enabled state and dispatch', async () => {
  const { editor, commands, find, replace, loaded } = setup()
  await commands.execute('find')
  await commands.execute('replace')
  expect(find).toHaveBeenCalledOnce()
  expect(replace).toHaveBeenCalledOnce()
  editor.setEditable(false)
  await commands.execute('find')
  expect(find).toHaveBeenCalledTimes(2)
  expect(await commands.execute('replace')).toBe(false)
  editor.commands.setTextSelection(2)
  expect(await commands.execute('select-all')).toBe(true)
  expect(editor.state.selection.from).toBe(0)
  expect(editor.state.selection.to).toBe(editor.state.doc.content.size)
  expect(await commands.execute('styles-pane')).toBe(true)
  expect(commands.state('styles-pane').checked).toBe(true)
  expect(await commands.execute('show-marks')).toBe(true)
  expect(commands.state('show-marks').checked).toBe(true)
  loaded(false)
  for (const item of commands.list()) expect(item.enabled).toBe(false)
  expect(await commands.execute('find')).toBe(false)
  expect(find).toHaveBeenCalledTimes(2)
})

it('Docs Home shortcuts share character dispatch and ignore a destroyed editor', async () => {
  const { editor, commands } = setup()
  const event = new KeyboardEvent('keydown', { code: 'KeyB', ctrlKey: true, cancelable: true })
  const handled = commands.dispatchShortcut(event, { inEditor: true })
  expect(event.defaultPrevented).toBe(true)
  expect(await handled).toBe(true)
  expect(editor.isActive('bold')).toBe(true)
  editor.destroy()
  for (const item of commands.list()) expect(item.enabled).toBe(false)
  expect(await commands.execute('bold')).toBe(false)
})
