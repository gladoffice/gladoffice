// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import { LANGS } from '@gladoffice/i18n'
import { encodeText } from '@gladoffice/platform'
import { editorExtensions, textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import MarkdownTools from '../src/web-svelte/MarkdownTools.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { loadSelect } from '@gladoffice/ui/svelte/lazy-select'
import { pickOption } from './helpers/select'
import { MarkdownMetadata } from '../src/renderer/markdown-metadata'
import { importMarkdownFile, exportMarkdownFile } from '../src/renderer/markdown-files'
import {
  markdownPopupPosition,
  type MarkdownToolsProps,
  type MarkdownInsertRequest,
} from '../src/renderer/markdown-tools'

vi.mock('react', () => {
  throw new Error('Markdown tools must not import React')
})
const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setActiveSubEditor(null)
  for (const dispose of cleanup.splice(0)) await dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function ui(
  markdown = 'First\n\nSecond\n\nThird\n',
  given = (props: MarkdownToolsProps) => props,
) {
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
  const component = mount(MarkdownTools, { target, props: given(props) })
  let disposed = false
  const dispose = async () => {
    if (!disposed) {
      disposed = true
      await unmount(component)
    }
  }
  cleanup.push(dispose, () => editor.destroy())
  flushSync()
  const button = (id: string) =>
    target.querySelector<HTMLButtonElement>(`[data-md-command="${id}"]`)!
  const click = async (id: string) => {
    button(id).click()
    await tick()
  }
  const key = async (key: string, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
    editor.view.dom.dispatchEvent(event)
    await tick()
    return event
  }
  const type = async (text: string) => {
    editor.commands.insertContent(text)
    await tick()
  }
  const save = async () => {
    const result = await exportMarkdownFile(editor.getJSON(), source.source)
    expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)
    return result.ok ? result.markdown : ''
  }
  return { editor, props, target, button, click, key, type, save, dispose }
}

it('Markdown block tools apply every block style and preserve single-step undo', async () => {
  await loadSelect()
  const v = await ui()
  const select = () => v.target.querySelector<HTMLButtonElement>('[data-md-style]')!
  const pick = async (id: string) => {
    select().dispatchEvent(new Event('pointerdown', { bubbles: true }))
    pickOption(select(), id)
    await tick()
  }
  select().click()
  flushSync()
  const rows = [...v.target.querySelectorAll<HTMLElement>('[role="option"]')]
  select().click()
  flushSync()
  expect(rows.map((o) => o.dataset.value)).toEqual([
    'text',
    'heading-1',
    'heading-2',
    'heading-3',
    'heading-4',
    'heading-5',
    'heading-6',
    'quote',
    'code-block',
  ])
  const before = v.editor.getJSON()
  for (const id of [
    'heading-1',
    'heading-2',
    'heading-3',
    'heading-4',
    'heading-5',
    'heading-6',
    'quote',
    'code-block',
  ]) {
    await pick(id)
    expect(select().getAttribute('value')).toBe(id)
    expect(undoDepth(v.editor.state)).toBe(1)
    expect(await v.save()).not.toBe('First\n\nSecond\n\nThird\n')
    v.editor.commands.undo()
    await tick()
    expect(v.editor.getJSON()).toEqual(before)
  }
  for (const id of ['heading-1', 'text']) await pick(id)
  expect(v.editor.state.doc.firstChild?.type.name).toBe('docParagraph')
  v.editor.commands.undo()
  expect(v.editor.state.doc.firstChild?.type.name).toBe('docHeading')
  v.editor.commands.redo()
  expect(v.editor.state.doc.firstChild?.textContent).toBe('First')
})

it('Markdown tools expose inline code lists task state and divider commands', async () => {
  const v = await ui()
  v.editor.commands.setTextSelection({ from: 1, to: 6 })
  await v.click('inline-code')
  expect(await v.save()).toContain('`First`')
  v.editor.commands.undo()
  for (const id of ['bullet-list', 'ordered-list', 'task-list']) {
    await v.click(id)
    expect(v.button(id).getAttribute('aria-pressed')).toBe('true')
    if (id === 'task-list') {
      await v.click('task-toggle')
      expect(await v.save()).toContain('[x]')
      v.editor.commands.undo()
    }
    v.editor.commands.undo()
    await tick()
  }
  await v.click('divider')
  expect(await v.save()).toMatch(/---|\*\*\*/)
})

it('Markdown tools disable unsupported documents and active subeditors', async () => {
  const v = await ui()
  const sub = new Editor({ extensions: textboxSubExtensions, content: '<p>Textbox</p>' })
  cleanup.push(() => sub.destroy())
  setActiveSubEditor(sub)
  await tick()
  expect(v.button('inline-code').disabled).toBe(true)
  expect(v.target.querySelector('[data-md-grip]')).toBeNull()
  const original = v.editor.getJSON()
  await v.click('task-list')
  expect(v.editor.getJSON()).toEqual(original)
  expect(sub.getText()).toBe('Textbox')
  setActiveSubEditor(null)
  v.editor.setEditable(false)
  vi.spyOn(v.editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: 0 })
  v.editor.view.dom.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
  await tick()
  expect(v.target.querySelector('[data-md-grip]')).toBeNull()
  v.editor.setEditable(true)
  v.editor.view.dispatch(v.editor.state.tr.setDocAttribute('markdownId', null))
  await tick()
  expect(v.button('inline-code').disabled).toBe(true)
})

it('Markdown tools reject permission document and editor changes before activation', async () => {
  const v = await ui()
  const before = v.editor.getJSON()
  for (const invalidate of [
    () => {
      v.props.canEdit = false
    },
    () => {
      v.props.documentKey = 'b'
    },
    () => {
      v.editor.setEditable(false)
    },
  ]) {
    const select = v.target.querySelector<HTMLSelectElement>('[data-md-style]')!
    select.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    invalidate()
    select.value = 'heading-1'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
    expect(v.editor.getJSON()).toEqual(before)
    v.props.canEdit = true
    v.editor.setEditable(true)
    await tick()
  }
})

it('Markdown slash commands filter and apply without leaving query text', async () => {
  const v = await ui('')
  await v.type('/heading-2')
  expect(v.target.querySelectorAll('[data-md-slash] [role="option"]')).toHaveLength(1)
  await v.key('Enter')
  expect(v.editor.state.doc.firstChild?.type.name).toBe('docHeading')
  expect(v.editor.state.doc.firstChild?.attrs.level).toBe(2)
  expect(v.editor.getText()).toBe('')
  expect(v.target.querySelector('[data-md-slash]')).toBeNull()
  v.editor.commands.undo()
  expect(v.editor.getText()).toBe('/heading-2')
})

it('Markdown slash menu stays open while its own list scrolls', async () => {
  const v = await ui('')
  await v.type('/')
  const popup = v.target.querySelector<HTMLElement>('[data-md-slash]')!
  popup.dispatchEvent(new Event('scroll'))
  await tick()
  expect(v.target.querySelector('[data-md-slash]')).not.toBeNull()
  // a scroll of the page outside the menu still closes it
  document.body.dispatchEvent(new Event('scroll'))
  await tick()
  expect(v.target.querySelector('[data-md-slash]')).toBeNull()
})

it('Markdown slash keyboard navigation wraps and Escape preserves authored text', async () => {
  const v = await ui('')
  await v.type('/')
  const options = () => [
    ...v.target.querySelectorAll('[data-md-slash] [role="option"]:not(:disabled)'),
  ]
  expect(options()[0]?.getAttribute('aria-selected')).toBe('true')
  await v.key('ArrowUp')
  expect(options().at(-1)?.getAttribute('aria-selected')).toBe('true')
  await v.key('ArrowDown')
  expect(options()[0]?.getAttribute('aria-selected')).toBe('true')
  expect((await v.key('Escape')).defaultPrevented).toBe(true)
  expect(v.editor.getText()).toBe('/')
  expect(v.target.querySelector('[data-md-slash]')).toBeNull()
})

it('Markdown slash commands ignore composition and modified keys', async () => {
  const v = await ui('')
  await v.type('/heading-1')
  // Observe propagation before ProseMirror handles its own Enter shortcuts.
  const downstream = vi.fn((event: KeyboardEvent) => {
    expect(event.defaultPrevented).toBe(false)
    event.stopImmediatePropagation()
  })
  v.editor.view.dom.addEventListener('keydown', downstream, true)
  expect((await v.key('Enter', { isComposing: true })).defaultPrevented).toBe(false)
  expect((await v.key('Enter', { ctrlKey: true })).defaultPrevented).toBe(false)
  expect(downstream).toHaveBeenCalledTimes(2)
  v.editor.view.dom.removeEventListener('keydown', downstream, true)
  expect(v.editor.getText()).toBe('/heading-1')
})

it.each(['selection', 'document'])(
  'Markdown slash commands refuse stale %s switches',
  async (change) => {
    const v = await ui('')
    await v.type('/heading-1')
    const option = v.target.querySelector<HTMLButtonElement>('[data-md-slash] [role="option"]')!
    if (change === 'selection') v.editor.commands.setTextSelection(1)
    else v.props.documentKey = 'new'
    option.click()
    await tick()
    expect(v.editor.getText()).toBe('/heading-1')
    expect(v.editor.state.doc.firstChild?.type.name).toBe('docParagraph')
  },
)

it('Markdown stale controls cannot mutate a replacement editor', async () => {
  const v = await ui(),
    replacement = await ui('Replacement\n')
  const select = v.target.querySelector<HTMLSelectElement>('[data-md-style]')!
  select.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  v.props.editor = replacement.editor
  select.value = 'heading-1'
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await tick()
  expect(v.editor.state.doc.firstChild?.type.name).toBe('docParagraph')
  expect(replacement.editor.state.doc.firstChild?.type.name).toBe('docParagraph')
  await v.click('task-list')
  expect(replacement.editor.state.doc.firstChild?.textContent).toContain('☐')
  expect(v.editor.getText()).toContain('First')
})

it('Markdown equation insertion delegates to the current host without creating a second editor', async () => {
  const v = await ui('')
  v.props.onInsertEquation = vi.fn((request) => {
    expect(request.restoreSelection()).toBe(true)
    expect(request.editor).toBe(v.editor)
  })
  await v.type('/equation')
  await v.key('Enter')
  expect(v.props.onInsertEquation).toHaveBeenCalledOnce()
  expect(v.editor.getText()).toBe('')
})

it('Markdown insertion callbacks receive captured guards and preserve cancellation semantics', async () => {
  const v = await ui('')
  let request: MarkdownInsertRequest | undefined
  v.props.onInsertImage = vi.fn((captured) => {
    request = captured
  })
  await v.type('/image')
  await v.key('Enter')
  expect(v.props.onInsertImage).toHaveBeenCalledOnce()
  expect(v.editor.getText()).toBe('')
  expect(request?.editor).toBe(v.editor)
  expect(request?.isCurrent()).toBe(true)
  v.props.documentKey = 'new'
  expect(request?.isCurrent()).toBe(false)
  expect(request?.restoreSelection()).toBe(false)
})

it('Markdown insertion entries are disabled without host capabilities', async () => {
  const v = await ui('')
  await v.type('/image')
  expect(
    v.target.querySelector<HTMLButtonElement>('[data-md-slash] [role="option"]')?.disabled,
  ).toBe(true)
  await v.key('Enter')
  expect(v.editor.getText()).toBe('/image')
})

it('Markdown block actions duplicate move delete and add below with undo', async () => {
  const v = await ui()
  const open = async () => {
    v.target.querySelector<HTMLButtonElement>('[data-md-actions]')!.click()
    await tick()
  }
  await open()
  await v.click('duplicate')
  expect(v.editor.state.doc.childCount).toBe(4)
  v.editor.commands.undo()
  await tick()
  await open()
  await v.click('move-down')
  expect(v.editor.state.doc.firstChild?.textContent).toBe('Second')
  v.editor.commands.undo()
  await tick()
  await open()
  await v.click('delete')
  expect(v.editor.state.doc.firstChild?.textContent).toBe('Second')
  v.editor.commands.undo()
  await tick()
  await open()
  await v.click('add-below')
  expect(v.editor.state.doc.child(1).textContent).toBe('/')
  expect(v.target.querySelector('[data-md-slash]')).not.toBeNull()
  v.editor.commands.undo()
  expect(v.editor.state.doc.childCount).toBe(3)
})

it('Markdown block menus restore keyboard focus and dismiss outside', async () => {
  const v = await ui()
  const launcher = v.target.querySelector<HTMLButtonElement>('[data-md-actions]')!
  launcher.focus()
  launcher.click()
  await tick()
  await tick()
  const menu = v.target.querySelector<HTMLElement>('[data-md-block-menu]')!
  expect(menu.contains(document.activeElement)).toBe(true)
  document.activeElement?.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  )
  await tick()
  expect(document.activeElement).toBe(launcher)
  launcher.click()
  await tick()
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  await tick()
  expect(v.target.querySelector('[data-md-block-menu]')).toBeNull()
})

it('Markdown tools switch all 21 languages without replacing controls or editor state', async () => {
  const v = await ui()
  const control = v.button('inline-code')
  control.focus()
  const original = v.editor.getJSON(),
    selection = v.editor.state.selection
  for (const lang of LANGS) {
    v.props.lang = lang
    await tick()
    expect(v.button('inline-code')).toBe(control)
    expect(control.textContent?.trim()).toBe(translate(lang, 'appMdInlineCode'))
    expect(v.target.querySelector('[dir]')?.getAttribute('dir')).toBe(
      ['ar', 'he'].includes(lang) ? 'rtl' : 'ltr',
    )
    expect(document.activeElement).toBe(control)
    expect(v.editor.getJSON()).toEqual(original)
    expect(v.editor.state.selection.eq(selection)).toBe(true)
  }
})

it('Markdown tools remove listeners and accessibility state on disposal', async () => {
  const v = await ui('')
  v.editor.view.dom.setAttribute('aria-controls', 'existing-controls')
  await v.type('/heading-1')
  expect(v.editor.view.dom.getAttribute('aria-controls')).not.toBe('existing-controls')
  await v.dispose()
  expect(v.editor.view.dom.getAttribute('aria-controls')).toBe('existing-controls')
  expect(v.editor.view.dom.hasAttribute('aria-activedescendant')).toBe(false)
  await v.key('Enter')
  expect(v.editor.state.doc.firstChild?.type.name).toBe('docParagraph')
})

it('Markdown tools immediately disable commands when their editor is destroyed', async () => {
  const v = await ui()
  v.editor.destroy()
  await tick()
  expect(v.button('inline-code').disabled).toBe(true)
  expect(v.target.querySelector('[data-md-grip]')).toBeNull()
  expect(v.target.querySelector<HTMLSelectElement>('[data-md-style]')?.disabled).toBe(true)
})

it('Markdown block grips follow the hovered block rather than the selection', async () => {
  const v = await ui()
  const second = v.editor.state.doc.firstChild!.nodeSize
  vi.spyOn(v.editor.view, 'posAtCoords').mockReturnValue({ pos: second + 1, inside: second })
  v.editor.view.dom.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 50 }))
  await tick()
  v.target.querySelector<HTMLButtonElement>('[data-md-drag]')!.click()
  await tick()
  await v.click('duplicate')
  expect(
    Array.from(
      { length: v.editor.state.doc.childCount },
      (_, index) => v.editor.state.doc.child(index).textContent,
    ),
  ).toEqual(['First', 'Second', 'Second', 'Third'])
  v.editor.commands.undo()
  expect(v.editor.state.doc.childCount).toBe(3)
})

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

it('Markdown block drags reorder only their captured current document', async () => {
  const v = await ui()
  const original = v.editor.getJSON()
  const data = transfer()
  v.target.querySelector<HTMLElement>('[data-md-drag]')!.dispatchEvent(dragEvent('dragstart', data))
  const third = v.editor.state.doc.child(0).nodeSize + v.editor.state.doc.child(1).nodeSize
  vi.spyOn(v.editor.view, 'posAtCoords').mockReturnValue({ pos: third + 1, inside: third })
  const block = v.editor.view.nodeDOM(third) as HTMLElement
  vi.spyOn(block, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 140 } as DOMRect)
  v.editor.view.dom.dispatchEvent(dragEvent('drop', data, 105))
  await tick()
  expect(
    Array.from(
      { length: v.editor.state.doc.childCount },
      (_, index) => v.editor.state.doc.child(index).textContent,
    ),
  ).toEqual(['Second', 'First', 'Third'])
  v.editor.commands.undo()
  await tick()
  expect(v.editor.getJSON()).toEqual(original)
  v.target.querySelector<HTMLElement>('[data-md-drag]')!.dispatchEvent(dragEvent('dragstart', data))
  v.editor.view.dom.dispatchEvent(dragEvent('drop', data, 145))
  await tick()
  expect(
    Array.from(
      { length: v.editor.state.doc.childCount },
      (_, index) => v.editor.state.doc.child(index).textContent,
    ),
  ).toEqual(['Second', 'Third', 'First'])
  v.editor.commands.undo()
  await tick()
  v.target.querySelector<HTMLElement>('[data-md-drag]')!.dispatchEvent(dragEvent('dragstart', data))
  v.props.documentKey = 'new'
  v.editor.view.dom.dispatchEvent(dragEvent('drop', data, 105))
  await tick()
  expect(v.editor.getJSON()).toEqual(original)
  // An external native drag cannot borrow this component's move operation.
  v.editor.view.dom.dispatchEvent(dragEvent('drop', transfer(), 105))
  expect(v.editor.getJSON()).toEqual(original)
})

it('Markdown pending block moves reject content edits and permission loss', async () => {
  const v = await ui()
  for (const invalidate of [
    () => {
      v.props.canEdit = false
    },
    () => {
      v.editor.commands.insertContent('changed ')
    },
  ]) {
    v.props.canEdit = true
    await tick()
    v.target.querySelector<HTMLButtonElement>('[data-md-actions]')!.click()
    await tick()
    const move = v.button('move-down')
    invalidate()
    const before = v.editor.getJSON()
    move.click()
    await tick()
    expect(v.editor.getJSON()).toEqual(before)
  }
})

it('Markdown menus clamp to narrow viewports', async () => {
  expect(
    markdownPopupPosition({ left: 365, right: 390, top: 790, bottom: 815 }, 240, 320, {
      width: 390,
      height: 844,
    }),
  ).toEqual({ left: 142, top: 466 })
  expect(
    markdownPopupPosition(
      { left: 0, right: 24, top: 0, bottom: 24 },
      240,
      320,
      { width: 390, height: 844 },
      true,
    ),
  ).toEqual({ left: 8, top: 28 })
  const v = await ui('')
  vi.spyOn(v.editor.view, 'coordsAtPos').mockReturnValue({
    left: 1000,
    right: 1020,
    top: 740,
    bottom: 768,
  })
  await v.type('/heading-1')
  await tick()
  const panel = v.target.querySelector<HTMLElement>('[data-md-slash]')!
  expect(Number.parseFloat(panel.style.left)).toBeLessThanOrEqual(window.innerWidth - 240)
  expect(Number.parseFloat(panel.style.top)).toBeLessThanOrEqual(window.innerHeight - 320)
})

it('Markdown slash menus require a word boundary and show an empty result state', async () => {
  const v = await ui('')
  await v.type('https://example.test')
  expect(v.target.querySelector('[data-md-slash]')).toBeNull()
  await v.type(' /no-such-command')
  expect(v.target.querySelector('[data-md-slash] [role="status"]')?.textContent).toBeTruthy()
  await v.key('Enter')
  expect(v.editor.getText()).toContain('/no-such-command')
})

it('Markdown host guards reject content selection permission and disposal changes', async () => {
  for (const invalidate of ['content', 'selection', 'permission', 'destroy', 'dispose']) {
    const v = await ui('')
    let request: MarkdownInsertRequest | undefined
    v.props.onInsertTable = (captured) => {
      request = captured
    }
    await v.type('/table')
    await v.key('Enter')
    expect(request?.isCurrent()).toBe(true)
    if (invalidate === 'content') v.editor.commands.insertContent('Later edit')
    if (invalidate === 'selection') {
      // A different selection invalidates the target even in an empty block.
      v.editor.commands.setNodeSelection(0)
    }
    if (invalidate === 'permission') v.props.canEdit = false
    if (invalidate === 'destroy') v.editor.destroy()
    if (invalidate === 'dispose') await v.dispose()
    expect(request?.isCurrent()).toBe(false)
  }
})

it('Markdown slash menu stays open while a save under another name ends', async () => {
  // the shell reads the document's key from its file record, made anew by each such save
  const file = createComponentProps({ record: {} })
  const v = await ui(
    '',
    (props) =>
      new Proxy(props, {
        get(target, key, receiver) {
          if (key === 'documentKey') void file.record
          return Reflect.get(target, key, receiver)
        },
      }),
  )
  await v.type('/')
  expect(v.target.querySelector('[data-md-slash]')).not.toBeNull()
  file.record = {}
  await tick()
  expect(v.target.querySelector('[data-md-slash]')).not.toBeNull()
})

it('a window resized over the Markdown tools raises no error', async () => {
  await ui()
  const errors: unknown[] = []
  const heard = (event: ErrorEvent) => {
    event.preventDefault()
    errors.push(event.error)
  }
  window.addEventListener('error', heard)
  cleanup.push(() => window.removeEventListener('error', heard))
  window.dispatchEvent(new Event('resize'))
  expect(errors).toEqual([])
})
