// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { parseMarkdown, serializeMarkdown } from '@gladoffice/markdown-docx'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { importMarkdownFile, exportMarkdownFile } from '../src/renderer/markdown-files'
import { MarkdownMetadata } from '../src/renderer/markdown-metadata'
import { MarkdownKeymap } from '../src/renderer/markdown-keymap'

const editors: Editor[] = []
const rangeMethods = ['getClientRects', 'getBoundingClientRect'] as const
const rangeDescriptors = rangeMethods.map((key) =>
  Object.getOwnPropertyDescriptor(Range.prototype, key),
)
beforeEach(() => {
  // jsdom has no layout; code boundary keys only need an empty geometry result.
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
})
afterEach(() => {
  setActiveSubEditor(null)
  rangeMethods.forEach((key, index) => {
    const descriptor = rangeDescriptors[index]
    if (descriptor) Object.defineProperty(Range.prototype, key, descriptor)
    else Reflect.deleteProperty(Range.prototype, key)
  })
  for (const editor of editors.splice(0)) editor.destroy()
})
function press(editor: Editor, key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key,
    keyCode:
      key === 'Enter'
        ? 13
        : key === 'Backspace'
          ? 8
          : key === 'ArrowUp'
            ? 38
            : key === 'ArrowDown'
              ? 40
              : 0,
    bubbles: true,
    cancelable: true,
    ...options,
  })
  editor.view.dom.dispatchEvent(event)
  return event
}
function at(editor: Editor, text: string, offset = 0) {
  let position = -1
  editor.state.doc.descendants((node, pos) => {
    if (position < 0 && node.isText && node.text?.includes(text))
      position = pos + node.text.indexOf(text) + offset
  })
  if (position < 0) throw new Error(`Missing text: ${text}`)
  editor.commands.setTextSelection(position)
  return position
}
function end(editor: Editor, text: string) {
  at(editor, text)
  editor.commands.setTextSelection(editor.state.selection.$from.end())
}
async function pair(markdown: string) {
  const imported = await importMarkdownFile(new TextEncoder().encode(markdown))
  if (!imported.ok) throw new Error(JSON.stringify(imported.diagnostics))
  let editable = true
  let current = true
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      ...editorExtensions,
      MarkdownMetadata,
      MarkdownKeymap.configure({ canEdit: () => editable, isCurrent: () => current }),
    ],
    content: imported.document,
    editorProps: { handleScrollToSelection: () => true },
  })
  // Legacy StyledTaskItem only overrides serialization; its keys are stock nested TaskItem.
  const legacy = new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, TaskList, TaskItem.configure({ nested: true })],
    content: await parseMarkdown(markdown),
    editorProps: { handleScrollToSelection: () => true },
  })
  editors.push(editor, legacy)
  const same = async () => {
    const result = await exportMarkdownFile(editor.getJSON(), imported.source)
    expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)
    if (!result.ok) throw new Error('Serialization failed')
    expect(result.markdown.trimEnd()).toBe((await serializeMarkdown(legacy.getJSON())).trimEnd())
    expect(editor.state.doc.attrs.markdownId).toBe(imported.source.id)
    return result.markdown
  }
  return {
    editor,
    legacy,
    same,
    source: imported.source,
    editable: (value: boolean) => {
      editable = value
    },
    current: (value: boolean) => {
      current = value
    },
  }
}
function keyBoth(view: Awaited<ReturnType<typeof pair>>, key: string, options?: KeyboardEventInit) {
  press(view.editor, key, options)
  press(view.legacy, key, options)
}
function atBoth(view: Awaited<ReturnType<typeof pair>>, text: string, offset = 0) {
  at(view.editor, text, offset)
  at(view.legacy, text, offset)
}
function endBoth(view: Awaited<ReturnType<typeof pair>>, text: string) {
  end(view.editor, text)
  end(view.legacy, text)
}

it.each([' ', 'x'])(
  'Markdown task Enter matches legacy checked-state splitting and undo (%s)',
  async (checked) => {
    const view = await pair(`- [${checked}] Work **now**\n- [ ] Later\n`)
    endBoth(view, 'now')
    const before = view.editor.getJSON(),
      selection = view.editor.state.selection.toJSON()
    keyBoth(view, 'Enter')
    expect(await view.same()).toContain('- [ ]')
    expect(view.editor.state.selection.$from.parent.textContent).toBe('☐ ')
    expect(view.editor.state.selection.$from.parentOffset).toBe(2)
    expect(view.editor.commands.undo()).toBe(true)
    expect(view.editor.getJSON()).toEqual(before)
    expect(view.editor.state.selection.toJSON()).toEqual(selection)
  },
)

it('Markdown task Enter replaces selected text and retains inline marks', async () => {
  const view = await pair('- [x] **ABCDEF**\n')
  for (const editor of [view.editor, view.legacy]) {
    const position = at(editor, 'ABCDEF', 2)
    editor.commands.setTextSelection({ from: position, to: position + 2 })
  }
  const before = view.editor.getJSON()
  keyBoth(view, 'Enter')
  expect(await view.same()).toContain('- [x] **AB**\n- [ ] **EF**')
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
})

it('Markdown task splits keep continuation paragraphs and nested children', async () => {
  const view = await pair('- [x] Work\n\n  Continuation\n\n  - [ ] Child\n- [ ] Next\n')
  atBoth(view, 'Work', 2)
  keyBoth(view, 'Enter')
  const saved = await view.same()
  expect(saved).toContain('- [ ] rk')
  expect(saved).toContain('Continuation')
  expect(saved).toContain('- [ ] Child')
  endBoth(view, 'Continuation')
  keyBoth(view, 'Enter')
  await view.same()
})

it.each(['- [ ] \n', '- [x] Parent\n  - [ ] \n', '> - [ ] \n'])(
  'Markdown empty task Enter matches legacy exit and nested lifting (%s)',
  async (source) => {
    const view = await pair(source)
    // The empty item is last in both trees; its marker lives outside legacy paragraph text.
    view.editor.commands.setTextSelection(view.editor.state.doc.content.size - 1)
    let last = 1
    view.legacy.state.doc.descendants((node, pos) => {
      if (node.isTextblock) last = pos + 1
    })
    view.legacy.commands.setTextSelection(last)
    const before = view.editor.getJSON()
    keyBoth(view, 'Enter')
    await view.same()
    expect(view.editor.commands.undo()).toBe(true)
    expect(view.editor.getJSON()).toEqual(before)
  },
)

it.each([{ shiftKey: true }, { ctrlKey: true }])(
  'Markdown task modified Enter matches legacy soft breaks (%j)',
  async (options) => {
    const view = await pair('- [ ] Work\n')
    atBoth(view, 'Work', 2)
    keyBoth(view, 'Enter', options)
    await view.same()
    expect(view.editor.state.doc.childCount).toBe(1)
  },
)

it('Markdown code Enter matches legacy newlines and selection replacement', async () => {
  const view = await pair('```ts\nABCDEF\n```\n')
  for (const editor of [view.editor, view.legacy]) {
    const position = at(editor, 'ABCDEF', 2)
    editor.commands.setTextSelection({ from: position, to: position + 2 })
  }
  const before = view.editor.getJSON()
  keyBoth(view, 'Enter')
  expect(await view.same()).toContain('```ts\nAB\nEF\n```')
  expect(view.editor.state.doc.childCount).toBe(1)
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
})

it('Markdown code triple Enter matches legacy exit and undo', async () => {
  const view = await pair('> ```js\n> code()\n> ```\n')
  endBoth(view, 'code()')
  keyBoth(view, 'Enter')
  keyBoth(view, 'Enter')
  const beforeExit = view.editor.getJSON()
  keyBoth(view, 'Enter')
  await view.same()
  expect(view.editor.state.selection.$from.parent.attrs.markdown.kind).toBe('paragraph')
  expect(view.editor.state.doc.firstChild?.textContent).toBe('code()')
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(beforeExit)
})

it.each([{ shiftKey: true }, { ctrlKey: true }])(
  'Markdown code modified Enter matches legacy exit without deleting content (%j)',
  async (options) => {
    const view = await pair('```js\nCode remains\n```\n\nAfter\n')
    for (const editor of [view.editor, view.legacy]) {
      const position = at(editor, 'Code remains')
      editor.commands.setTextSelection({ from: position, to: position + 4 })
    }
    const before = view.editor.getJSON()
    keyBoth(view, 'Enter', options)
    await view.same()
    expect(view.editor.state.doc.firstChild?.textContent).toBe('Code remains')
    expect(view.editor.state.selection.$from.parent.textContent).toBe('')
    view.editor.commands.undo()
    expect(view.editor.getJSON()).toEqual(before)
  },
)

it.each(['ArrowUp', 'ArrowDown'])(
  'Markdown code arrow exits match the legacy boundary behavior (%s)',
  async (key) => {
    const view = await pair('```js\nCode\n```\n')
    if (key === 'ArrowUp') atBoth(view, 'Code')
    else endBoth(view, 'Code')
    const before = view.editor.getJSON()
    keyBoth(view, key)
    await view.same()
    expect(view.editor.state.selection.$from.parent.attrs.markdown.kind).toBe('paragraph')
    expect(view.editor.state.selection.$from.parent.textContent).toBe('')
    view.editor.commands.undo()
    expect(view.editor.getJSON()).toEqual(before)
  },
)

it.each(['```js\nCode\n```\n', 'Before\n\n```js\n\n```\n\nAfter\n'])(
  'Markdown code Backspace matches legacy clear-code behavior (%s)',
  async (source) => {
    const view = await pair(source)
    if (source.startsWith('```')) atBoth(view, 'Code')
    else {
      view.editor.state.doc.descendants((node, pos) => {
        if (node.attrs.markdown?.kind === 'codeBlock')
          view.editor.commands.setTextSelection(pos + 1)
      })
      view.legacy.state.doc.descendants((node, pos) => {
        if (node.type.name === 'codeBlock') view.legacy.commands.setTextSelection(pos + 1)
      })
    }
    const before = view.editor.getJSON()
    keyBoth(view, 'Backspace')
    await view.same()
    expect(view.editor.state.selection.$from.parent.attrs.markdown.kind).toBe('paragraph')
    view.editor.commands.undo()
    expect(view.editor.getJSON()).toEqual(before)
  },
)

it('Markdown typing honors live permissions and main-editor ownership', async () => {
  const view = await pair('- [x] Work\n')
  endBoth(view, 'Work')
  const before = view.editor.getJSON()
  view.editable(false)
  press(view.editor, 'Enter')
  expect(view.editor.getJSON()).toEqual(before)
  view.editable(true)
  view.current(false)
  press(view.editor, 'Enter')
  expect(view.editor.getJSON()).toEqual(before)
  view.current(true)
  view.editor.setEditable(false)
  press(view.editor, 'Enter')
  expect(view.editor.getJSON()).toEqual(before)
  view.editor.setEditable(true)
  setActiveSubEditor(view.legacy)
  press(view.editor, 'Enter')
  expect(view.editor.getJSON()).toEqual(before)
  setActiveSubEditor(null)
  keyBoth(view, 'Enter')
  await view.same()
})

it.each([{ isComposing: true }, { keyCode: 229 }])(
  'Markdown typing preserves IME confirmation without preventing its default (%j)',
  async (options) => {
    const view = await pair('- [ ] Work\n')
    endBoth(view, 'Work')
    const before = view.editor.getJSON()
    const event = press(view.editor, 'Enter', options)
    expect(event.defaultPrevented).toBe(false)
    expect(view.editor.getJSON()).toEqual(before)
  },
)

it('Markdown typing leaves ordinary DOCX Enter behavior unchanged', async () => {
  const view = await pair('```js\nCode\n```\n')
  view.editor.view.dispatch(view.editor.state.tr.setDocAttribute('markdownId', null))
  const plain = new Editor({
    element: document.createElement('div'),
    extensions: [...editorExtensions, MarkdownMetadata],
    content: view.editor.getJSON() as JSONContent,
    editorProps: { handleScrollToSelection: () => true },
  })
  editors.push(plain)
  end(view.editor, 'Code')
  end(plain, 'Code')
  press(view.editor, 'Enter')
  press(plain, 'Enter')
  expect(view.editor.getJSON()).toEqual(plain.getJSON())
})

it.each([
  '- [ ] \n- [ ] Next\n',
  '- [x] Parent\n  - [ ] \n  - [ ] Next\n',
  '- [x] Parent\n\n  Continuation\n\n  - [ ] \n- [ ] Next\n',
  '- [x] Parent\n  - [ ] \n\n  Continuation\n',
])('Markdown empty task exits preserve following and enclosing items (%s)', async (source) => {
  const view = await pair(source)
  let found = false
  view.editor.state.doc.descendants((node, pos) => {
    if (!found && node.attrs.markdown?.taskPrefix && node.textContent === '☐ ') {
      view.editor.commands.setTextSelection(pos + 3)
      found = true
    }
  })
  found = false
  view.legacy.state.doc.descendants((node, pos) => {
    if (!found && node.type.name === 'taskItem' && !node.textContent) {
      view.legacy.commands.setTextSelection(pos + 2)
      found = true
    }
  })
  const before = view.editor.getJSON()
  keyBoth(view, 'Enter')
  await view.same()
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
})

it.each([
  '> Before\n>\n> ```js\n>\n> ```\n>\n> After\n',
  '- [ ] Parent\n\n  ```js\n\n  ```\n\n  After\n',
  '- Parent\n\n  ```js\n\n  ```\n\n  After\n',
  '> > Before\n> >\n> > ```js\n> >\n> > ```\n> >\n> > After\n',
])('Markdown empty code Backspace retains neighboring container content (%s)', async (source) => {
  const view = await pair(source)
  for (const editor of [view.editor, view.legacy])
    editor.state.doc.descendants((node, pos) => {
      if (node.attrs.markdown?.kind === 'codeBlock' || node.type.name === 'codeBlock')
        editor.commands.setTextSelection(pos + 1)
    })
  const before = view.editor.getJSON()
  keyBoth(view, 'Backspace')
  await view.same()
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
})

it.each(['```js\nCode\n```\n\nAfter\n', '> ```js\n> Code\n> ```\n>\n> - [ ] After\n'])(
  'Markdown code ArrowDown selects existing content without adding history (%s)',
  async (source) => {
    const view = await pair(source)
    endBoth(view, 'Code')
    const before = view.editor.getJSON()
    keyBoth(view, 'ArrowDown')
    await view.same()
    expect(view.editor.getJSON()).toEqual(before)
    expect(view.editor.state.selection.$from.parent.textContent).toContain('After')
    expect(view.editor.commands.undo()).toBe(false)
  },
)

it('Markdown code newline retains the code font for continued typing', async () => {
  const view = await pair('```js\nCode\n```\n')
  endBoth(view, 'Code')
  keyBoth(view, 'Enter')
  view.editor.commands.insertContent('More')
  view.legacy.commands.insertContent('More')
  await view.same()
  const marks = view.editor.state.doc.firstChild!.lastChild!.marks
  expect(marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs.font).toBe('Consolas')
})

it('Markdown task soft breaks preserve a selected checkbox marker', async () => {
  const view = await pair('- [x] Work\n')
  atBoth(view, 'Work')
  view.editor.commands.setTextSelection({ from: 1, to: 3 })
  const before = view.editor.getJSON()
  keyBoth(view, 'Enter', { shiftKey: true })
  await view.same()
  expect(view.editor.state.doc.firstChild!.textContent.startsWith('☑ ')).toBe(true)
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
})

it('Markdown typing refuses cross-block selections without deleting content', async () => {
  const view = await pair('```js\nCode\n```\n\nAfter\n')
  const from = at(view.editor, 'Code')
  const to = at(view.editor, 'After', 3)
  view.editor.commands.setTextSelection({ from, to })
  const before = view.editor.getJSON()
  expect(press(view.editor, 'Enter').defaultPrevented).toBe(true)
  expect(view.editor.getJSON()).toEqual(before)
  await view.same()
})

it('Markdown typing leaves arrows and Backspace to cross-block selections and read-only views', async () => {
  const task = await pair('- [ ] Work\n\nAfter\n\nMore\n')
  task.editor.commands.setTextSelection({
    from: at(task.editor, 'Work', 2),
    to: at(task.editor, 'After', 2),
  })
  expect(press(task.editor, 'ArrowDown', { shiftKey: true }).defaultPrevented).toBe(false)
  task.editor.setEditable(false)
  at(task.editor, 'Work', 2)
  expect(press(task.editor, 'ArrowDown').defaultPrevented).toBe(false)
  expect(press(task.editor, 'ArrowUp').defaultPrevented).toBe(false)

  const code = await pair('```js\nCode\n```\n\nAfter\n')
  code.editor.commands.setTextSelection({
    from: at(code.editor, 'Code'),
    to: at(code.editor, 'After', 3),
  })
  press(code.editor, 'Backspace')
  expect(code.editor.state.doc.textContent).toBe('er')
})
