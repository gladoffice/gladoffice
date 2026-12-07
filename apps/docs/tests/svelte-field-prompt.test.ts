// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import {
  collectFields,
  fieldRangeAt,
  setFieldInstr,
} from '@gladoffice/docs-core/editor/field-codes'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import FieldDialog from '../src/web-svelte/FieldDialog.svelte'
import PromptModal from '../src/web-svelte/PromptModal.svelte'
import type { FieldDialogProps, PromptModalProps } from '../src/renderer/field-prompt-props'
import type { Lang } from '@gladoffice/i18n'

vi.mock('react', () => {
  throw new Error('Svelte field and prompt dialogs must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  setActiveSubEditor(null)
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
function render<P extends object>(component: Component<P>, initial: NoInfer<P>) {
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps(initial)
  const instance = flushSync(() => mount(component, { target, props }))
  let mounted = true
  const dispose = async () => {
    if (!mounted) return
    mounted = false
    await unmount(instance)
    target.remove()
  }
  disposers.push(dispose)
  return { target, props, dispose }
}
function prompt(extra: Partial<PromptModalProps> = {}) {
  const submit = vi.fn()
  const close = vi.fn()
  const view = render(PromptModal, {
    title: 'Prompt title',
    initial: 'Initial value',
    onSubmit: submit,
    onClose: close,
    lang: 'en',
    ...extra,
  } as PromptModalProps & { lang: Lang })
  return { ...view, submit, close }
}
function field(extra: Partial<FieldDialogProps> = {}) {
  const submit = vi.fn()
  const close = vi.fn()
  const view = render(FieldDialog, {
    instr: 'PAGE',
    onSubmit: submit,
    onClose: close,
    lang: 'en',
    ...extra,
  } as FieldDialogProps & { lang: Lang })
  return { ...view, submit, close }
}
function input(target: HTMLElement) {
  return target.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!
}
function ok(target: HTMLElement) {
  return target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!
}
function click(element: HTMLElement) {
  flushSync(() => element.click())
}
function type(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  flushSync(() => {
    element.focus()
    element.value = value
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function key(element: Element, key: string, extra: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra })
  flushSync(() => element.dispatchEvent(event))
  return event
}
function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            { type: 'text', text: 'Before ' },
            {
              type: 'text',
              text: '3',
              marks: [{ type: 'bold' }, { type: 'instrField', attrs: { instr: 'PAGE' } }],
            },
            { type: 'text', text: ' after' },
          ],
        },
      ],
    },
  })
  editor.commands.setTextSelection(8)
  disposers.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}

it.each([
  'DATE \\@ "yyyy-MM-dd"',
  'TIME \\@ "HH:mm"',
  'PAGE \\* ROMAN',
  'NUMPAGES',
  'FILENAME \\p',
  'REF _Ref1 \\h',
  'UNKNOWN "Keep  internal  spaces"',
])('Svelte field dialog preserves arbitrary instructions and rejects empty codes: %s', (instr) => {
  const view = field()
  const code = input(view.target)
  expect(code.getAttribute('spellcheck')).toBe('false')
  type(code, '   ')
  expect(ok(view.target).disabled).toBe(true)
  key(code, 'Enter')
  expect(view.submit).not.toHaveBeenCalled()
  type(code, `  ${instr}  `)
  key(code, 'Enter')
  click(ok(view.target))
  expect(view.submit).toHaveBeenCalledExactlyOnceWith(instr)
  expect(view.close).toHaveBeenCalledOnce()
  expect(view.submit.mock.invocationCallOrder[0]).toBeLessThan(
    view.close.mock.invocationCallOrder[0],
  )
})

it.each(['9', ''])(
  'Svelte field confirmation preserves cached results, marks and isolated undo: %s',
  (value) => {
    const editor = makeEditor()
    const original = editor.state.doc.toJSON()
    editor.commands.insertContentAt(1, 'Earlier ')
    const before = editor.state.doc.toJSON()
    const range = collectFields(editor.state.doc)[0]
    editor.commands.setTextSelection(range.from)
    const view = field({ editor, onSubmit: (instr) => setFieldInstr(editor, range, instr, value) })
    type(input(view.target), 'REF _Ref1 \\h')
    click(ok(view.target))
    const edited = editor.state.doc.toJSON()
    expect(fieldRangeAt(editor.state, range.from)?.instr).toBe('REF _Ref1 \\h')
    expect(editor.state.doc.nodeAt(range.from)?.text).toBe(value || '3')
    expect(
      editor.state.doc.nodeAt(range.from)?.marks.some((mark) => mark.type.name === 'bold'),
    ).toBe(true)
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' Later')
    editor.commands.undo()
    expect(editor.state.doc.toJSON()).toEqual(edited)
    editor.commands.undo()
    expect(editor.state.doc.toJSON()).toEqual(before)
    editor.commands.undo()
    expect(editor.state.doc.toJSON()).toEqual(original)
  },
)

it.each([
  'readonly',
  'permission',
  'selection',
  'editor',
  'document',
  'key',
  'instruction',
  'subeditor',
  'destroyed',
] as const)(
  'Svelte field dialog rejects stale targets and late permission changes: %s',
  (reason) => {
    const editor = makeEditor()
    const view = field({ editor, documentKey: 'document-a' })
    type(input(view.target), 'NUMPAGES')
    flushSync(() => {
      if (reason === 'readonly') editor.setEditable(false)
      if (reason === 'permission') view.props.canEdit = false
      if (reason === 'selection') editor.commands.setTextSelection(2)
      if (reason === 'editor') view.props.editor = makeEditor()
      if (reason === 'document') editor.commands.insertContentAt(1, 'External ')
      if (reason === 'key') view.props.documentKey = 'document-b'
      if (reason === 'instruction') view.props.instr = 'FILENAME'
      if (reason === 'subeditor') setActiveSubEditor(makeEditor())
      if (reason === 'destroyed') editor.destroy()
    })
    expect(ok(view.target).disabled).toBe(true)
    key(input(view.target), 'Enter')
    click(ok(view.target))
    expect(view.submit).not.toHaveBeenCalled()
    expect(view.close).not.toHaveBeenCalled()
  },
)

it('Svelte field dialog accepts its captured active editor', () => {
  const editor = makeEditor()
  setActiveSubEditor(editor)
  const range = collectFields(editor.state.doc)[0]
  const view = field({ editor, onSubmit: (instr) => setFieldInstr(editor, range, instr, '8') })
  type(input(view.target), 'NUMPAGES')
  click(ok(view.target))
  expect(collectFields(editor.state.doc)[0].instr).toBe('NUMPAGES')
})

it('Svelte field dialog restores editor focus after its context-menu opener disappears', async () => {
  const editor = makeEditor()
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const view = field({ editor })
  opener.remove()
  key(input(view.target), 'Escape')
  await view.dispose()
  expect(document.activeElement).toBe(editor.view.dom)
  expect(editor.state.selection.from).toBe(8)
})

it('Svelte prompt keeps its draft across input mode and initial-value updates', () => {
  const view = prompt()
  type(input(view.target), 'Draft text')
  const updated = vi.fn()
  flushSync(() => {
    view.props.initial = 'Different initial value'
    view.props.multiline = true
    view.props.onSubmit = updated
    view.props.placeholder = 'Updated placeholder'
  })
  const text = input(view.target)
  expect(text.tagName).toBe('TEXTAREA')
  expect(text.value).toBe('Draft text')
  expect(text.placeholder).toBe('Updated placeholder')
  expect(document.activeElement).toBe(text)
  expect([text.selectionStart, text.selectionEnd]).toEqual([0, 10])
  key(text, 'Enter', { metaKey: true })
  expect(updated).toHaveBeenCalledExactlyOnceWith('Draft text')
  expect(view.submit).not.toHaveBeenCalled()
})

it.each([false, true])(
  'Svelte prompt preserves initial selection, trimming and optional empty values: %s',
  (allowEmpty) => {
    const view = prompt({ allowEmpty, placeholder: 'Placeholder' })
    const text = input(view.target)
    expect(document.activeElement).toBe(text)
    expect([text.selectionStart, text.selectionEnd]).toEqual([0, 'Initial value'.length])
    expect(text.placeholder).toBe('Placeholder')
    type(text, '  ')
    expect(ok(view.target).disabled).toBe(!allowEmpty)
    if (!allowEmpty) {
      key(text, 'Enter')
      expect(view.submit).not.toHaveBeenCalled()
      type(text, '  Trim me  ')
    }
    click(ok(view.target))
    key(text, 'Enter')
    expect(view.submit).toHaveBeenCalledExactlyOnceWith(allowEmpty ? '' : 'Trim me')
    expect(view.close).toHaveBeenCalledOnce()
  },
)

it.each(['single', 'ctrl', 'meta'] as const)(
  'Svelte prompt retains single-line and multiline keyboard confirmation: %s',
  (mode) => {
    const multiline = mode !== 'single'
    const view = prompt({ multiline })
    const text = input(view.target)
    expect(text.tagName).toBe(multiline ? 'TEXTAREA' : 'INPUT')
    if (multiline) {
      expect(text.getAttribute('rows')).toBe('4')
      const enter = key(text, 'Enter')
      expect(enter.defaultPrevented).toBe(false)
      expect(view.submit).not.toHaveBeenCalled()
    }
    type(text, multiline ? '  First\nSecond  ' : '  First  ')
    const enter = key(text, 'Enter', { ctrlKey: mode === 'ctrl', metaKey: mode === 'meta' })
    expect(enter.defaultPrevented).toBe(true)
    expect(view.submit).toHaveBeenCalledExactlyOnceWith(multiline ? 'First\nSecond' : 'First')
    expect(view.close).toHaveBeenCalledOnce()
  },
)

it.each(['field', 'single', 'multi'] as const)('Svelte prompts ignore composition: %s', (kind) => {
  const view = kind === 'field' ? field() : prompt({ multiline: kind === 'multi' })
  const text = input(view.target)
  key(text, 'Enter', { isComposing: true, ctrlKey: true })
  key(text, 'Escape', { isComposing: true })
  expect(view.submit).not.toHaveBeenCalled()
  expect(view.close).not.toHaveBeenCalled()
})

it.each(['permission', 'document'] as const)(
  'Svelte prompts reject stale document permissions: %s',
  (reason) => {
    const view = prompt({ documentKey: 'a' })
    flushSync(() => {
      if (reason === 'permission') view.props.canSubmit = false
      else view.props.documentKey = 'b'
    })
    expect(ok(view.target).disabled).toBe(true)
    key(input(view.target), 'Enter')
    click(ok(view.target))
    expect(view.submit).not.toHaveBeenCalled()
    click(view.target.querySelector('.gladoffice-dialog-actions button:first-child')!)
    expect(view.close).toHaveBeenCalledOnce()
  },
)

it.each(['field', 'single', 'multi'] as const)(
  'Svelte field and prompt dialogs preserve drafts and focus in all 21 languages: %s',
  (kind) => {
    const view = kind === 'field' ? field() : prompt({ multiline: kind === 'multi' })
    const text = input(view.target)
    type(text, 'Unfinished draft')
    text.setSelectionRange(2, 8)
    for (const lang of LANGS) {
      flushSync(() => {
        view.props.lang = lang
        if ('title' in view.props) view.props.title = translate(lang, 'appEditFootnote')
        if ('placeholder' in view.props)
          view.props.placeholder = translate(lang, 'appFootnotePlaceholder')
      })
      expect(input(view.target)).toBe(text)
      expect(text.value).toBe('Unfinished draft')
      expect(document.activeElement).toBe(text)
      expect([text.selectionStart, text.selectionEnd]).toEqual([2, 8])
      expect(ok(view.target).textContent).toBe(
        translate(lang, kind === 'field' ? 'ribbonOk' : 'appOk'),
      )
      expect(view.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
        translate(lang, kind === 'field' ? 'appFieldDialogTitle' : 'appEditFootnote'),
      )
    }
  },
)

it.each(['button', 'escape', 'outside', 'backdrop', 'dispose'] as const)(
  'Svelte prompts cancel once, restore focus and release retained callbacks: %s',
  async (mode) => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const view = prompt()
    const text = input(view.target)
    const confirm = ok(view.target)
    // a native modal dialog keeps Tab inside (browser E2E covers it)
    expect(view.target.querySelector('dialog')!.open).toBe(true)
    if (mode === 'button')
      click(view.target.querySelector('.gladoffice-dialog-actions button:first-child')!)
    if (mode === 'escape') key(text, 'Escape')
    if (mode === 'outside') {
      text.blur()
      key(document.body, 'Escape')
    }
    if (mode === 'backdrop') {
      // the backdrop: the dialog itself, outside its box
      const dialog = view.target.querySelector('dialog')!
      dialog.getBoundingClientRect = () => new DOMRect(100, 100, 400, 200)
      flushSync(() =>
        dialog.dispatchEvent(
          new MouseEvent('mousedown', { bubbles: true, clientX: 5, clientY: 5 }),
        ),
      )
    }
    if (mode === 'dispose') await view.dispose()
    click(confirm)
    key(text, 'Enter')
    expect(view.submit).not.toHaveBeenCalled()
    expect(view.close).toHaveBeenCalledTimes(mode === 'dispose' ? 0 : 1)
    await view.dispose()
    expect(document.activeElement).toBe(opener)
    key(document.body, 'Escape')
    expect(view.close).toHaveBeenCalledTimes(mode === 'dispose' ? 0 : 1)
  },
)
