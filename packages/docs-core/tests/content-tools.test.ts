// SPDX-License-Identifier: Apache-2.0
import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { executeTool } from '../src/ai/tools'
import { editorExtensions } from '../src/editor/extensions'

const ids = { bullet: null, ordered: null }

// a chart's editing loads its number reader by itself
afterEach(() => vi.dynamicImportSettled())

it('non-string html leaves the document intact', async () => {
  const editor = new Editor({ extensions: editorExtensions, content: '<p>First</p>' })
  editor.commands.setTextSelection({ from: 1, to: 6 })
  const before = editor.getJSON()
  for (const name of ['replace_blocks', 'insert_content', 'replace_selection']) {
    const input =
      name === 'replace_blocks'
        ? { startBlockIndex: 0, endBlockIndex: 0, html: { text: 'New' } }
        : { html: { text: 'New' } }
    const result = await executeTool(editor, { id: 'edit', name, input }, ids)
    expect(editor.getJSON()).toEqual(before)
    expect(result.isError).toBe(true)
    expect(result.output).toContain('html')
  }
  editor.destroy()
})

it('a raised character given in a selection keeps its font and leaves the words beside it', async () => {
  const editor = new Editor({
    extensions: editorExtensions,
    content:
      '<p>10<span style="font-family: Arial; font-size: 16pt; vertical-align: super">2</span> m</p>',
  })
  editor.commands.setTextSelection({ from: 3, to: 6 })
  const input = { html: '<sup>3</sup> km' }
  const result = await executeTool(editor, { id: 'edit', name: 'replace_selection', input }, ids)
  expect(result.isError).toBeFalsy()
  const words = editor.getJSON().content![0]!.content!
  const style = (i: number) => words[i]!.marks?.find((m) => m.type === 'docTextStyle')?.attrs
  expect(words).toMatchObject([{ text: '10' }, { text: '3' }, { text: ' km' }])
  expect(style(1)).toMatchObject({ vertAlign: 'superscript', sizeHalfPoints: 32, font: 'Arial' })
  expect(style(2)).toMatchObject({ vertAlign: null, sizeHalfPoints: 32, font: 'Arial' })
  editor.destroy()
})

it('insertions reject a missing block without appending', async () => {
  for (const content of ['<p>First</p>', '<p></p>']) {
    const editor = new Editor({ extensions: editorExtensions, content })
    const before = editor.getJSON()
    for (const name of ['insert_content', 'insert_chart']) {
      const input =
        name === 'insert_content'
          ? { html: '<p>New</p>', afterBlockIndex: 1 }
          : { kind: 'bar', categories: ['A'], series: [{ values: [1] }], afterBlockIndex: 1 }
      const result = await executeTool(editor, { id: 'edit', name, input }, ids)
      expect(editor.getJSON()).toEqual(before)
      expect(result.isError).toBe(true)
      expect(result.output).toContain('afterBlockIndex')
    }
    editor.destroy()
  }
})

it('content and charts can still be inserted before the first block', async () => {
  const editor = new Editor({ extensions: editorExtensions, content: '<p>First</p>' })
  await executeTool(
    editor,
    { id: 'a', name: 'insert_content', input: { html: '<p>New</p>', afterBlockIndex: -1 } },
    ids,
  )
  await executeTool(
    editor,
    {
      id: 'b',
      name: 'insert_chart',
      input: { kind: 'bar', categories: ['A'], series: [{ values: [1] }], afterBlockIndex: -1 },
    },
    ids,
  )
  expect(editor.state.doc.firstChild?.attrs.blockType).toBe('chart')
  expect(editor.state.doc.textContent).toBe('NewFirst')
  editor.destroy()
})
