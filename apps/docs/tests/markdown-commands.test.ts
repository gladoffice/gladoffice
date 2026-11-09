// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { importMarkdownFile, exportMarkdownFile } from '../src/renderer/markdown-files'
import { MarkdownMetadata } from '../src/renderer/markdown-metadata'
import { createMarkdownCommands, type MarkdownCommandId } from '../src/renderer/markdown-commands'

const editors: Editor[] = []
afterEach(() => {
  setActiveSubEditor(null)
  for (const editor of editors.splice(0)) editor.destroy()
})
async function open(markdown = 'Original **bold**\n\nAfter\n') {
  const imported = await importMarkdownFile(new TextEncoder().encode(markdown))
  if (!imported.ok) throw new Error(JSON.stringify(imported.diagnostics))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [...editorExtensions, MarkdownMetadata],
    editorProps: { handleScrollToSelection: () => true },
    content: imported.document,
  })
  editors.push(editor)
  let editable = true
  let key: unknown = imported.source.id
  const commands = createMarkdownCommands(
    () => editor,
    () => editable,
    () => key,
  )
  const save = async () => {
    const result = await exportMarkdownFile(editor.getJSON(), imported.source)
    expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)
    if (!result.ok) throw new Error('Export failed')
    return result.markdown
  }
  const at = (text: string) => {
    let position = -1
    editor.state.doc.descendants((node, pos) => {
      if (position < 0 && node.isText && node.text?.includes(text))
        position = pos + node.text.indexOf(text)
    })
    if (position < 0) throw new Error(`Missing text: ${text}`)
    editor.commands.setTextSelection(position)
    return position
  }
  return {
    editor,
    commands,
    save,
    at,
    source: imported.source,
    editable: (value: boolean) => {
      editable = value
    },
    key: (value: unknown) => {
      key = value
    },
  }
}
async function applyAndUndo(
  view: Awaited<ReturnType<typeof open>>,
  id: MarkdownCommandId,
  expected: string,
) {
  const before = view.editor.getJSON()
  const selection = view.editor.state.selection.toJSON()
  expect(view.commands.canExecute(id)).toBe(true)
  expect(view.commands.execute(id)).toBe(true)
  expect(await view.save()).toContain(expected)
  expect(view.editor.commands.undo()).toBe(true)
  expect(view.editor.getJSON()).toEqual(before)
  expect(view.editor.state.selection.toJSON()).toEqual(selection)
}

it('Markdown commands convert text and all heading levels with one-step undo', async () => {
  const view = await open()
  for (const level of [1, 2, 3, 4, 5, 6]) {
    await applyAndUndo(
      view,
      `heading-${level}` as MarkdownCommandId,
      `${'#'.repeat(level)} Original **bold**`,
    )
  }
  view.commands.execute('heading-3')
  await applyAndUndo(view, 'text', 'Original **bold**')
  expect((await view.save()).startsWith('### ')).toBe(true)
  expect(view.editor.state.doc.attrs.markdownId).toBe(view.source.id)
})

it('Markdown commands wrap quotes and retain nested list content', async () => {
  const view = await open('7. Seven\n\n   Continuation\n\n   - Nested\n8. Eight\n\nTail\n')
  await applyAndUndo(view, 'quote', '> 7. Seven')
  view.commands.execute('quote')
  const saved = await view.save()
  expect(saved).toContain('Continuation')
  expect(saved).toContain('Nested')
  expect(saved).toContain('8. Eight')
  view.commands.execute('text')
  expect(await view.save()).not.toContain('> ')
})

it('Markdown commands convert fenced code with its language and preserve inline code', async () => {
  const view = await open('Text `literal`\n\nAfter\n')
  const before = view.editor.getJSON()
  expect(view.commands.execute('code-block', undefined, { language: 'ts' })).toBe(true)
  expect(await view.save()).toContain('```ts\nText literal\n```')
  expect(view.commands.state()?.language).toBe('ts')
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
  view.editor.commands.setTextSelection({ from: 1, to: 5 })
  await applyAndUndo(view, 'inline-code', '`Text`')
  view.editor.commands.setTextSelection(1)
  expect(view.commands.execute('inline-code')).toBe(true)
  expect(view.editor.state.storedMarks?.some((mark) => mark.type.name === 'markdownCode')).toBe(
    true,
  )
  expect(view.editor.state.storedMarks?.some((mark) => mark.attrs.fontAscii === 'Consolas')).toBe(
    true,
  )
  view.editor.commands.insertContent('new')
  expect(await view.save()).toContain('`new`')
})

it('Markdown inline code keeps the link it is applied to', async () => {
  const view = await open('See [the docs](https://example.com) now\n')
  const from = view.at('the docs')
  view.editor.commands.setTextSelection({ from, to: from + 'the docs'.length })
  expect(view.commands.execute('inline-code')).toBe(true)
  expect(await view.save()).toContain('[`the docs`](https://example.com)')
  // code typed at a caret inside a link stays linked
  const caret = await open('See [the docs](https://example.com) now\n')
  caret.editor.commands.setTextSelection(caret.at('docs') + 2)
  expect(caret.commands.execute('inline-code')).toBe(true)
  const marks = caret.editor.state.storedMarks?.map((mark) => mark.type.name)
  expect(marks).toContain('markdownCode')
  expect(marks).toContain('link')
})

it('Markdown commands create and toggle tasks without orphaning list metadata', async () => {
  const view = await open('Work **now**\n\nLater\n')
  await applyAndUndo(view, 'task-list', '- [ ] Work **now**')
  view.commands.execute('task-list')
  expect(view.commands.state()?.checked).toBe(false)
  await applyAndUndo(view, 'task-toggle', '- [x] Work **now**')
  view.commands.execute('task-toggle')
  expect(view.commands.state()?.checked).toBe(true)
  view.commands.execute('text')
  const saved = await view.save()
  expect(saved).toContain('Work **now**')
  expect(saved).not.toContain('[x]')
  expect(saved).not.toContain('☑')
})

it('Markdown commands switch bullet and ordered lists and preserve surrounding quotes', async () => {
  const view = await open('> Work\n>\n> Next\n\nAfter\n')
  view.commands.execute('bullet-list')
  expect(await view.save()).toContain('> - Work')
  view.commands.execute('ordered-list')
  expect(await view.save()).toContain('> 1. Work')
  view.commands.execute('task-list')
  expect(await view.save()).toContain('> - [ ] Work')
  expect(await view.save()).toContain('> Next')
  expect(await view.save()).toContain('After')
})

it('Markdown commands insert dividers and editable blocks with atomic slash queries', async () => {
  const view = await open('/heading\n\nAfter\n')
  view.editor.commands.setTextSelection(9)
  const before = view.editor.getJSON()
  expect(view.commands.execute('heading-2', undefined, { range: { from: 1, to: 9 } })).toBe(true)
  expect(view.editor.state.doc.firstChild?.type.name).toBe('docHeading')
  expect(view.editor.state.doc.firstChild?.textContent).toBe('')
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
  view.at('After')
  await applyAndUndo(view, 'divider', '---')
  expect(view.commands.execute('add-below', undefined, { slash: true })).toBe(true)
  expect(view.editor.state.selection.$from.parent.textContent).toBe('/')
  expect(view.editor.state.selection.$from.parentOffset).toBe(1)
  expect(await view.save()).toContain('/')
})

it('Markdown commands duplicate logical containers with fresh identities', async () => {
  const view = await open('> Quote\n>\n> More\n\nAfter\n')
  const before = view.editor.getJSON()
  expect(view.commands.execute('duplicate')).toBe(true)
  expect((await view.save()).match(/Quote/g)).toHaveLength(2)
  expect(view.editor.state.doc.childCount).toBe(5)
  const nodes = view.editor.state.doc
  expect(nodes.child(0).attrs.markdown.containers[0].id).not.toBe(
    nodes.child(2).attrs.markdown.containers[0].id,
  )
  expect(nodes.child(2).attrs.docxIndex).toBeNull()
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
  const list = await open('3. First\n4. Second\n\nTail\n')
  list.commands.execute('duplicate')
  expect((await list.save()).match(/3\. First/g)).toHaveLength(2)
})

it('Markdown commands move logical blocks and keep the selected content', async () => {
  const view = await open('Before\n\n> Quote\n>\n> More\n\nAfter\n')
  view.at('Quote')
  const before = view.editor.getJSON()
  expect(view.commands.execute('move-down')).toBe(true)
  const moved = await view.save()
  expect(moved.indexOf('After')).toBeLessThan(moved.indexOf('Quote'))
  expect(view.editor.state.selection.$from.parent.textContent).toBe('Quote')
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
  const source = view.commands.capture()
  const destination = view.commands.capture(0)
  expect(view.commands.move(source, destination)).toBe(true)
  expect((await view.save()).startsWith('> Quote')).toBe(true)
  expect(view.commands.execute('move-up')).toBe(false)
  expect(view.commands.move(view.commands.capture(), null)).toBe(true)
  expect((await view.save()).trimEnd().endsWith('> More')).toBe(true)
})

it('Markdown commands delete whole logical blocks and retain an editable document', async () => {
  const view = await open('7. First\n\n   More\n8. Second\n')
  const before = view.editor.getJSON()
  expect(view.commands.execute('delete')).toBe(true)
  expect(view.editor.state.doc.childCount).toBe(1)
  expect(view.editor.state.doc.firstChild?.type.name).toBe('docParagraph')
  expect(view.editor.state.doc.textContent).toBe('')
  expect(view.editor.state.doc.attrs.markdownId).toBe(view.source.id)
  expect((await view.save()).trim()).toBe('')
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
})

it('Markdown commands guard captured documents, permissions and active sub-editors', async () => {
  const view = await open()
  const target = view.commands.capture()
  const before = view.editor.getJSON()
  view.editable(false)
  expect(view.commands.execute('heading-1', target)).toBe(false)
  view.editable(true)
  view.editor.setEditable(false)
  expect(view.commands.execute('heading-1', target)).toBe(false)
  view.editor.setEditable(true)
  view.key('different')
  expect(view.commands.execute('heading-1', target)).toBe(false)
  view.key(view.source.id)
  const sub = await open('Sub\n')
  setActiveSubEditor(sub.editor)
  expect(view.commands.execute('heading-1', target)).toBe(false)
  expect(view.commands.capture()).toBeNull()
  setActiveSubEditor(null)
  expect(view.editor.getJSON()).toEqual(before)
  view.editor.commands.insertContent('Changed')
  expect(view.commands.execute('heading-1', target)).toBe(false)
  const fresh = view.commands.capture()
  view.commands.dispose()
  expect(view.commands.execute('heading-1', fresh)).toBe(false)
  expect(view.commands.capture()).toBeNull()
})

it('Markdown commands expose current state without changing the selection', async () => {
  const view = await open('# Heading\n\n- [x] Done\n\n```js\ncode\n```\n')
  const selection = view.editor.state.selection
  expect(view.commands.state()?.kind).toBe('heading-1')
  const pos = view.editor.state.doc.firstChild!.nodeSize
  const task = view.commands.capture(pos)
  expect(view.commands.state(task)).toMatchObject({ kind: 'task-list', checked: true })
  expect(view.editor.state.selection).toBe(selection)
  view.at('code')
  expect(view.commands.state()).toMatchObject({ kind: 'code-block', language: 'js' })
  expect(view.commands.capture(-1)).toBeNull()
  expect(view.commands.capture(1e9)).toBeNull()
})

it('Markdown commands clear only the captured slash query for external insertions', async () => {
  const view = await open('/image\n\nAfter\n')
  view.editor.commands.setTextSelection(7)
  const target = view.commands.capture()
  expect(view.commands.clearSlash(target, { from: 1, to: 100 })).toBeNull()
  expect(view.commands.clearSlash(target, { from: 2, to: 7 })).toBeNull()
  const current = view.commands.clearSlash(target, { from: 1, to: 7 })
  expect(current).toBeTruthy()
  expect(view.editor.state.doc.firstChild?.textContent).toBe('')
  expect(view.commands.canExecute('add-below', current)).toBe(true)
  expect(view.commands.clearSlash(target, { from: 1, to: 7 })).toBeNull()
  view.editor.commands.undo()
  expect(await view.save()).toContain('/image')
})

it('Markdown commands refuse lossy code conversions and invalid drag targets', async () => {
  const view = await open('Before ![image](picture.png) after\n\nTail\n')
  const before = view.editor.getJSON()
  expect(view.commands.canExecute('code-block')).toBe(false)
  expect(view.commands.execute('code-block')).toBe(false)
  const source = view.commands.capture()
  expect(view.commands.move(source, source)).toBe(false)
  const other = await open()
  expect(view.commands.move(source, other.commands.capture())).toBe(false)
  expect(view.editor.getJSON()).toEqual(before)
  view.editor.view.dispatch(view.editor.state.tr.setDocAttribute('markdownId', null))
  expect(view.commands.capture()).toBeNull()
  expect(view.commands.state()).toBeNull()
})

it('Markdown commands change grouped image paragraphs without losing references', async () => {
  const view = await open('Before ![image](picture.png) after\n\nTail\n')
  await applyAndUndo(view, 'heading-2', '## Before ![image](picture.png) after')
  await applyAndUndo(view, 'quote', '> Before ![image](picture.png) after')
  const table = await open('| A | B |\n|---|---|\n| c | d |\n')
  const before = table.editor.getJSON()
  expect(table.commands.execute('quote')).toBe(true)
  expect(await table.save()).toContain('> | A')
  expect(table.commands.execute('text')).toBe(true)
  expect(await table.save()).not.toContain('> ')
  expect(table.editor.getJSON().content?.[0].content).toEqual(before.content?.[0].content)
})

it('Markdown commands retain list continuations and nested items during kind changes', async () => {
  const view = await open('7. Work\n\n   Continuation\n\n   - Child\n8. Next\n')
  await applyAndUndo(view, 'task-list', '- [ ] Work')
  view.commands.execute('task-list')
  const task = await view.save()
  expect(task).toContain('Continuation')
  expect(task).toContain('- Child')
  view.commands.execute('text')
  const plain = await view.save()
  expect(plain).not.toContain('[ ]')
  expect(plain).toContain('Work')
  expect(plain).toContain('Continuation')
  expect(plain).toContain('- Child')
  expect(plain).not.toMatch(/7\. Continuation/)
})

it('Markdown commands retain ordered starts and remove obsolete code presentation', async () => {
  const view = await open('7. Seven\n8. Eight\n')
  const numId = view.editor.state.doc.firstChild?.attrs.numId
  expect(view.commands.execute('ordered-list')).toBe(true)
  expect(await view.save()).toContain('7. Seven')
  expect(view.editor.state.doc.firstChild?.attrs.numId).toBe(numId)
  const code = await open('```ts\nconst value = 1\n```\n')
  expect(code.commands.execute('text')).toBe(true)
  expect(await code.save()).not.toContain('```')
  expect(code.editor.state.doc.firstChild?.attrs.shadingFill).toBeNull()
  expect(
    code.editor.state.doc.firstChild?.firstChild?.marks.some(
      (mark) => mark.attrs.font === 'Consolas',
    ),
  ).toBe(false)
})

it('Markdown commands use converter-compatible quote, task and code presentation', async () => {
  const view = await open('Content\n')
  view.commands.execute('quote')
  expect(view.editor.state.doc.firstChild?.attrs).toMatchObject({ indentLeft: 360, borders: 'l' })
  view.commands.execute('heading-2')
  expect(view.editor.state.doc.firstChild?.attrs).toMatchObject({ indentLeft: 360, borders: 'l' })
  expect(await view.save()).toContain('> ## Content')
  view.commands.execute('text')
  expect(view.editor.state.doc.firstChild?.attrs).toMatchObject({ indentLeft: null, borders: null })
  view.commands.execute('task-list')
  expect(view.editor.state.doc.firstChild?.attrs.indentLeft).toBe(360)
  view.commands.execute('text')
  expect(view.editor.state.doc.firstChild?.attrs.indentLeft).toBeNull()
  view.commands.execute('code-block')
  expect(view.editor.state.doc.firstChild?.attrs.shadingFill).toBe('F2F3F5')
  expect(
    view.editor.state.doc.firstChild?.firstChild?.marks.find(
      (mark) => mark.type.name === 'docTextStyle',
    )?.attrs,
  ).toMatchObject({ fontAscii: 'Consolas', sizeHalfPoints: 19 })
})

it('Markdown commands set and clear the Quote and Code styles', async () => {
  const view = await open('Plain words\n\nAfter\n')
  const first = () => view.editor.state.doc.child(0)
  view.at('Plain')
  expect(view.commands.execute('quote')).toBe(true)
  expect(first().attrs).toMatchObject({ styleId: 'Quote', align: 'left', indentRight: 0 })
  expect(view.commands.execute('text')).toBe(true)
  expect(first().attrs).toMatchObject({ styleId: null, align: null, indentRight: null })
  expect(view.commands.execute('code-block')).toBe(true)
  expect(first().attrs.styleId).toBe('HTMLPreformatted')
  expect(view.commands.execute('text')).toBe(true)
  expect(first().attrs.styleId).toBeNull()
  view.editor.commands.setTextSelection({ from: 1, to: 6 })
  expect(view.commands.execute('inline-code')).toBe(true)
  const styled = () =>
    first()
      .firstChild!.marks.filter((mark) => mark.type.name === 'docTextStyle')
      .map((mark) => mark.attrs.styleId)
  expect(styled()).toEqual(['HTMLCode'])
  view.editor.commands.setTextSelection({ from: 1, to: 6 })
  expect(view.commands.execute('inline-code')).toBe(true)
  expect(styled()).toEqual([])
  expect(await view.save()).toBe('Plain words\n\nAfter\n')
})
