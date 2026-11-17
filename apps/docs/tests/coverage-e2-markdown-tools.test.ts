// SPDX-License-Identifier: Apache-2.0
// Markdown block tools whose user paths the other Markdown tests leave out
// (docs/testing/coverage.md): Move block up, the toolbar drag handle, the hover "+"
// and a click on a slash-menu option.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { encodeText } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import MarkdownTools from '../src/web-svelte/MarkdownTools.svelte'
import { MarkdownMetadata } from '../src/renderer/markdown-metadata'
import { importMarkdownFile, exportMarkdownFile } from '../src/renderer/markdown-files'
import type { MarkdownToolsProps } from '../src/renderer/markdown-tools'

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of cleanup.splice(0)) await dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function ui(markdown = 'First\n\nSecond\n\nThird\n') {
  const source = await importMarkdownFile(encodeText(markdown, 'utf-8', false))
  if (!source.ok) throw new Error(JSON.stringify(source.diagnostics))
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [...editorExtensions, MarkdownMetadata],
    editorProps: { handleScrollToSelection: () => true },
    content: source.document,
  })
  const props: MarkdownToolsProps = createComponentProps({
    editor,
    lang: 'en',
    documentKey: 'a',
    canEdit: true,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(MarkdownTools, { target, props })
  cleanup.push(
    () => unmount(component),
    () => editor.destroy(),
  )
  flushSync()
  const texts = () =>
    Array.from(
      { length: editor.state.doc.childCount },
      (_, index) => editor.state.doc.child(index).textContent,
    )
  /** the start of top-level block `index` */
  const blockPos = (index: number) => {
    let pos = 0
    for (let i = 0; i < index; i++) pos += editor.state.doc.child(i).nodeSize
    return pos
  }
  const save = async () => {
    const result = await exportMarkdownFile(editor.getJSON(), source.source)
    expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)
    return result.ok ? result.markdown : ''
  }
  return { editor, target, texts, blockPos, save }
}

function dragEvent(type: string, dataTransfer: DataTransfer, clientY = 0) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY })
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  return event
}
function transfer() {
  const values = new Map<string, string>()
  return {
    setData: (type: string, value: string) => values.set(type, value),
    getData: (type: string) => values.get(type) ?? '',
    setDragImage: vi.fn(),
  } as unknown as DataTransfer
}

it('Markdown Move block up from the block menu moves the selected block above its neighbour', async () => {
  const v = await ui()
  v.editor.commands.setTextSelection(v.blockPos(2) + 2)
  await tick()
  const before = v.editor.getJSON()
  v.target.querySelector<HTMLButtonElement>('[data-md-actions]')!.click()
  await tick()
  const moveUp = v.target.querySelector<HTMLButtonElement>(
    '[data-md-block-menu] [data-md-command="move-up"]',
  )!
  expect(moveUp.disabled).toBe(false)
  moveUp.click()
  await tick()
  expect(v.texts()).toEqual(['First', 'Third', 'Second'])
  expect(await v.save()).toBe('First\n\nThird\n\nSecond\n')
  expect(v.editor.state.selection.$from.parent.textContent).toBe('Third')
  expect(v.editor.commands.undo()).toBe(true)
  expect(v.editor.getJSON()).toEqual(before)
})

it('Markdown toolbar drag handle moves the selected block to the drop position', async () => {
  const v = await ui()
  v.editor.commands.setTextSelection(1)
  await tick()
  const before = v.editor.getJSON()
  const data = transfer()
  v.target
    .querySelector<HTMLElement>('[data-md-actions]')!
    .dispatchEvent(dragEvent('dragstart', data))
  const third = v.blockPos(2)
  vi.spyOn(v.editor.view, 'posAtCoords').mockReturnValue({ pos: third + 1, inside: third })
  const block = v.editor.view.nodeDOM(third) as HTMLElement
  vi.spyOn(block, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140 } as DOMRect)
  // the lower half of the last block: the dragged block goes after it
  v.editor.view.dom.dispatchEvent(dragEvent('drop', data, 135))
  await tick()
  expect(v.texts()).toEqual(['Second', 'Third', 'First'])
  expect(await v.save()).toBe('Second\n\nThird\n\nFirst\n')
  expect(v.editor.commands.undo()).toBe(true)
  expect(v.editor.getJSON()).toEqual(before)
})

it('Markdown hover gutter plus adds a block below the hovered block, not the selected one', async () => {
  const v = await ui()
  v.editor.commands.setTextSelection(1)
  await tick()
  const second = v.blockPos(1)
  vi.spyOn(v.editor.view, 'posAtCoords').mockReturnValue({ pos: second + 1, inside: second })
  v.editor.view.dom.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 50 }))
  await tick()
  const before = v.editor.getJSON()
  const plus = v.target.querySelector<HTMLButtonElement>(
    '[data-md-grip] button:not([data-md-drag])',
  )!
  expect(plus.textContent).toBe('+')
  plus.click()
  await tick()
  expect(v.texts()).toEqual(['First', 'Second', '/', 'Third'])
  expect(v.editor.state.selection.$from.parent.textContent).toBe('/')
  expect(v.target.querySelector('[data-md-slash]')).not.toBeNull()
  expect(v.editor.commands.undo()).toBe(true)
  expect(v.editor.getJSON()).toEqual(before)
})

it('Markdown slash menu option click applies the entry and removes the query text', async () => {
  const v = await ui('')
  v.editor.commands.insertContent('/heading-2')
  await tick()
  const option = v.target.querySelector<HTMLButtonElement>('[data-md-slash] [role="option"]')!
  option.click()
  await tick()
  expect(v.editor.state.doc.firstChild?.type.name).toBe('docHeading')
  expect(v.editor.state.doc.firstChild?.attrs.level).toBe(2)
  expect(v.editor.getText()).toBe('')
  expect(v.target.querySelector('[data-md-slash]')).toBeNull()
  v.editor.commands.insertContent('Picked')
  expect(await v.save()).toBe('## Picked\n')
})
