// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import type { SectionSettings, TabStop } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { runUiOps } from '@gladoffice/docs-core/ai/ops'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import MarginDialog from '../src/web-svelte/MarginDialog.svelte'
import PaperSizeDialog from '../src/web-svelte/PaperSizeDialog.svelte'
import LengthInput from '../src/web-svelte/LengthInput.svelte'
import Ruler from '../src/web-svelte/Ruler.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { IndentAttrs } from '../src/renderer/ruler-model'
import { setMeasurementUnit } from '../src/renderer/units'

vi.mock('react', () => {
  throw new Error('Svelte page setup must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setActiveSubEditor(null)
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  setMeasurementUnit(null)
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
const section: SectionSettings = {
  pageWidth: 12240,
  pageHeight: 15840,
  orientation: 'portrait',
  marginTop: 1440,
  marginRight: 1440,
  marginBottom: 1440,
  marginLeft: 1440,
  pageBorder: false,
  columns: 1,
}
const margins = { top: 1440, right: 1440, bottom: 1440, left: 1440 }
function render<P extends object>(component: Component<P>, initial: NoInfer<P>) {
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps(initial)
  const instance = flushSync(() => mount(component, { target, props }))
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(instance)
      target.remove()
    }
  }
  disposers.push(dispose)
  return { target, props, dispose }
}
function type(input: HTMLInputElement, text: string) {
  flushSync(() => {
    input.focus()
    input.value = text
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })
}
function key(target: EventTarget, value: string, shiftKey = false) {
  flushSync(() =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: value, shiftKey, bubbles: true, cancelable: true }),
    ),
  )
}
function mouse(target: EventTarget, type: string, clientX: number, clientY = 20) {
  flushSync(() =>
    target.dispatchEvent(
      new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true }),
    ),
  )
}
function input(target: HTMLElement, name: string) {
  return target.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!
}
function makeEditor(attrs: Record<string, unknown> = {}) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', attrs, content: [{ type: 'text', text: 'First paragraph' }] },
        { type: 'docParagraph', content: [{ type: 'text', text: 'Second paragraph' }] },
      ],
    },
  })
  disposers.push(() => editor.destroy())
  editor.commands.setTextSelection(2)
  return editor
}
function ruler(editor = makeEditor({ tabStops: JSON.stringify([{ pos: 1440, val: 'left' }]) })) {
  const tabs = vi.fn((stops: TabStop[] | null, target = editor) => {
    runUiOps(
      target,
      [
        {
          op: 'setParagraphAttrs',
          target: { scope: 'selection' },
          attrs: { tabStops: stops ? JSON.stringify(stops) : null },
        },
      ],
      { focus: false },
    )
  })
  const indents = vi.fn((attrs: IndentAttrs, target = editor) => {
    runUiOps(
      target,
      [{ op: 'setParagraphAttrs', target: { scope: 'selection' }, attrs: { ...attrs } }],
      {
        focus: false,
      },
    )
  })
  const marginsChange = vi.fn()
  const view = render(Ruler, {
    editor,
    section,
    lang: 'en',
    onTabStopsChange: tabs,
    onIndentsChange: indents,
    onMarginsChange: marginsChange,
  } as ComponentProps<typeof Ruler>)
  const element = view.target.querySelector<HTMLElement>('.ruler')!
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    left: 100,
    right: 508,
    top: 10,
    bottom: 34,
    width: 408,
    height: 24,
    x: 100,
    y: 10,
    toJSON: () => ({}),
  })
  return { ...view, element, editor, tabs, indents, marginsChange }
}

it('Svelte page setup validates margins and applies mirror settings on Enter', () => {
  setMeasurementUnit('in')
  const onApply = vi.fn()
  const onClose = vi.fn()
  const { target } = render(MarginDialog, {
    margins,
    mirror: false,
    pageWidth: 12240,
    pageHeight: 15840,
    onApply,
    onClose,
    lang: 'en',
  })
  const ok = target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!
  type(input(target, 'Left'), '8 in')
  expect(ok.disabled).toBe(true)
  key(input(target, 'Left'), 'Enter')
  expect(onApply).not.toHaveBeenCalled()
  const select = target.querySelector('select')!
  flushSync(() => {
    select.value = 'mirror'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(input(target, 'Inside')).not.toBeNull()
  expect(input(target, 'Outside')).not.toBeNull()
  type(input(target, 'Inside'), '2 cm')
  key(input(target, 'Inside'), 'Enter')
  expect(onApply).toHaveBeenCalledExactlyOnceWith({ ...margins, left: 1134 }, true)
  expect(onClose).toHaveBeenCalledOnce()
})

it('Svelte paper size preserves orientation, validates limits and applies scope', () => {
  setMeasurementUnit('in')
  const onApply = vi.fn()
  const { target } = render(PaperSizeDialog, {
    section: { ...section, pageWidth: 15840, pageHeight: 12240, orientation: 'landscape' },
    multiSection: true,
    onApply,
    onClose: vi.fn(),
    lang: 'en',
  })
  expect(input(target, 'Width').value).toBe('11')
  expect(input(target, 'Height').value).toBe('8.5')
  const scope = target.querySelector('select')!
  expect(scope.value).toBe('section')
  const ok = target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!
  type(input(target, 'Width'), '23 in')
  expect(ok.disabled).toBe(true)
  expect(target.querySelector('[role="alert"]')).not.toBeNull()
  type(input(target, 'Width'), '2 in')
  expect(ok.disabled).toBe(true)
  expect(target.querySelector('[role="alert"]')?.textContent).toBe(
    translate('en', 'ribbonMarginTooLarge'),
  )
  type(input(target, 'Width'), '10 in')
  flushSync(() => {
    scope.value = 'document'
    scope.dispatchEvent(new Event('change', { bubbles: true }))
  })
  type(input(target, 'Height'), '7 in')
  key(input(target, 'Height'), 'Enter')
  expect(onApply).toHaveBeenCalledExactlyOnceWith(14400, 10080, 'document')
})

it('Svelte paper size defaults to document scope for a single section and keeps square dimensions', () => {
  setMeasurementUnit('in')
  const onApply = vi.fn()
  const { target } = render(PaperSizeDialog, {
    section,
    multiSection: false,
    onApply,
    onClose: vi.fn(),
    lang: 'en',
  })
  expect(target.querySelector('select')?.value).toBe('document')
  type(input(target, 'Width'), '8 in')
  type(input(target, 'Height'), '8 in')
  flushSync(() => target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click())
  expect(onApply).toHaveBeenCalledExactlyOnceWith(11520, 11520, 'document')
})

it('Svelte page setup traps focus, dismisses without applying and restores its opener', async () => {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const onApply = vi.fn()
  const onClose = vi.fn()
  const view = render(MarginDialog, {
    margins,
    mirror: false,
    pageWidth: 12240,
    pageHeight: 15840,
    onApply,
    onClose,
    lang: 'en',
  })
  const first = view.target.querySelector('input')!
  expect(document.activeElement).toBe(first)
  // a native modal dialog keeps Tab inside (browser E2E covers it)
  expect(view.target.querySelector('dialog')!.open).toBe(true)
  key(first, 'Escape')
  expect(onClose).toHaveBeenCalledOnce()
  expect(onApply).not.toHaveBeenCalled()
  await view.dispose()
  expect(document.activeElement).toBe(opener)
})

it('Svelte page setup only dismisses a backdrop press outside the dialog', () => {
  const onClose = vi.fn()
  const { target } = render(PaperSizeDialog, {
    section,
    multiSection: false,
    onApply: vi.fn(),
    onClose,
    lang: 'en',
  })
  // the backdrop is the dialog itself, outside its box; its padding is inside
  const dialog = target.querySelector('dialog')!
  dialog.getBoundingClientRect = () => new DOMRect(100, 0, 400, 300)
  mouse(dialog, 'mousedown', 110)
  expect(onClose).not.toHaveBeenCalled()
  mouse(dialog, 'mousedown', 10)
  expect(onClose).toHaveBeenCalledOnce()
})

it('Svelte length fields keep drafts and exact twips across live unit changes', () => {
  setMeasurementUnit('cm')
  const commit = vi.fn()
  const view = render(LengthInput, { value: 1080, onCommit: commit } as ComponentProps<
    typeof LengthInput
  >)
  const field = view.target.querySelector('input')!
  expect(field.value).toBe('1.91')
  field.focus()
  flushSync(() => setMeasurementUnit('pt'))
  expect(field.value).toBe('1.91')
  key(field, 'Enter')
  expect(commit).not.toHaveBeenCalled()
  expect(field.value).toBe('54')
  expect(view.target.querySelector('.gladoffice-unit')!.textContent).toBe('pt')
  type(field, '2.')
  flushSync(() => setMeasurementUnit('in'))
  expect(field.value).toBe('2.')
  type(field, '0.7 in')
  key(field, 'Enter')
  field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  expect(commit).toHaveBeenCalledExactlyOnceWith(1008)
})

it('Svelte length fields retain partial input, revert invalid text and commit empty and stepped values', () => {
  setMeasurementUnit('in')
  const commit = vi.fn()
  const view = render(LengthInput, {
    value: 0,
    onCommit: commit,
    min: -720,
    max: 2880,
    live: true,
    allowEmpty: true,
  })
  const field = view.target.querySelector('input')!
  type(field, '-')
  expect(field.value).toBe('-')
  expect(commit).not.toHaveBeenCalled()
  key(field, 'Enter')
  expect(field.value).toBe('0')
  type(field, '99 in')
  expect(commit).toHaveBeenLastCalledWith(2880)
  key(field, 'Enter')
  expect(field.value).toBe('2')
  type(field, '-3 in')
  key(field, 'ArrowUp')
  expect(commit).toHaveBeenLastCalledWith(-720)
  type(field, '')
  expect(commit).toHaveBeenLastCalledWith(null)
  key(field, 'ArrowUp')
  expect(commit).toHaveBeenLastCalledWith(144)
})

it('Svelte page setup and ruler switch all 21 languages without losing drafts or focus', () => {
  const rulerView = ruler()
  const view = render(MarginDialog, {
    margins,
    mirror: false,
    pageWidth: 12240,
    pageHeight: 15840,
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof MarginDialog>)
  const paper = render(PaperSizeDialog, {
    section,
    multiSection: false,
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof PaperSizeDialog>)
  const field = view.target.querySelector('input')!
  type(field, '2.')
  for (const lang of LANGS) {
    flushSync(() => {
      view.props.lang = lang
      paper.props.lang = lang
      rulerView.props.lang = lang
    })
    expect(field.value).toBe('2.')
    expect(document.activeElement).toBe(field)
    expect(view.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonMarginDialogTitle'),
    )
    expect(paper.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonPaperSizeDialogTitle'),
    )
    expect(rulerView.element.getAttribute('aria-label')).toBe(translate(lang, 'appRulerLabel'))
    expect(rulerView.element.querySelector('.ruler-ind-left')?.getAttribute('aria-label')).toBe(
      translate(lang, 'appRulerLeftIndent'),
    )
  }
})

it('selection changes cancel pending ruler writes', () => {
  const view = ruler()
  const marker = view.element.querySelector('.ruler-tab')!
  mouse(marker, 'mousedown', 148)
  mouse(document, 'mousemove', 196)
  flushSync(() => view.editor.commands.setTextSelection(20))
  mouse(document, 'mouseup', 196)
  expect(view.tabs).not.toHaveBeenCalled()
  expect(marker.getAttribute('style')).toContain('96px')
})

it('ruler active-editor changes refresh paragraph markers and cancel drags', () => {
  const view = ruler()
  const sub = makeEditor({
    tabStops: JSON.stringify([{ pos: 2880, val: 'right' }]),
    indentLeft: 720,
  })
  const marker = view.element.querySelector('.ruler-tab')!
  mouse(marker, 'mousedown', 148)
  flushSync(() => setActiveSubEditor(sub))
  mouse(document, 'mouseup', 196)
  expect(view.tabs).not.toHaveBeenCalled()
  expect(view.element.querySelector('.ruler-tab')?.getAttribute('aria-valuenow')).toBe('2880')
  expect(view.element.querySelector('.ruler-ind-left')?.getAttribute('aria-valuenow')).toBe('2160')
  const before = sub.state.selection
  key(view.element.querySelector('.ruler-ind-left')!, 'ArrowRight')
  expect(sub.getAttributes('docParagraph').indentLeft).toBe(810)
  expect(sub.state.selection.eq(before)).toBe(true)
  expect(view.editor.getAttributes('docParagraph').indentLeft).toBeNull()
  flushSync(() => sub.commands.undo())
  expect(sub.getAttributes('docParagraph').indentLeft).toBe(720)
})

it('ruler commits once through undoable paragraph operations', () => {
  const view = ruler()
  const selection = view.editor.state.selection
  const marker = view.element.querySelector('.ruler-tab')!
  mouse(marker, 'mousedown', 148)
  mouse(document, 'mousemove', 180)
  mouse(document, 'mousemove', 196)
  expect(view.tabs).not.toHaveBeenCalled()
  mouse(document, 'mouseup', 196)
  expect(view.tabs).toHaveBeenCalledOnce()
  expect(JSON.parse(view.editor.getAttributes('docParagraph').tabStops)).toEqual([
    { pos: 2880, val: 'left' },
  ])
  expect(view.editor.state.selection.eq(selection)).toBe(true)
  flushSync(() => view.editor.commands.undo())
  expect(JSON.parse(view.editor.getAttributes('docParagraph').tabStops)).toEqual([
    { pos: 1440, val: 'left' },
  ])
})

it('ruler deletion preserves inherited cancellation and relative tabs', () => {
  const view = ruler(
    makeEditor({
      tabStops: JSON.stringify([
        { pos: 1440, val: 'left', inherited: true },
        { pos: 50, val: 'right', rel: 'margin' },
      ]),
    }),
  )
  mouse(view.element.querySelector('.ruler-tab')!, 'mousedown', 148)
  mouse(document, 'mouseup', 160, 70)
  expect(JSON.parse(view.editor.getAttributes('docParagraph').tabStops)).toEqual([
    { pos: 1440, val: 'clear' },
    { pos: 50, val: 'right', rel: 'margin' },
  ])
  expect(view.element.querySelectorAll('.ruler-tab-default').length).toBe(12)
})

it('read-only mode and disposal cancel ruler guides and pending writes', async () => {
  const view = ruler()
  const marker = view.element.querySelector('.ruler-ind-left')!
  mouse(marker, 'mousedown', 148)
  mouse(document, 'mousemove', 196)
  flushSync(() => view.editor.setEditable(false))
  mouse(document, 'mouseup', 196)
  key(marker, 'ArrowRight')
  expect(view.indents).not.toHaveBeenCalled()
  expect(document.querySelector('.ruler-drag-guide')).toBeNull()
  flushSync(() => view.editor.setEditable(true))
  mouse(marker, 'mousedown', 148)
  mouse(document, 'mousemove', 196)
  await view.dispose()
  mouse(document, 'mouseup', 196)
  expect(view.indents).not.toHaveBeenCalled()
  expect(document.querySelector('.ruler-drag-guide')).toBeNull()
})

it('page setup dialogs reject a draft submission after entering read-only mode', () => {
  const onApply = vi.fn()
  const onClose = vi.fn()
  const margin = render(MarginDialog, {
    margins,
    mirror: false,
    pageWidth: 12240,
    pageHeight: 15840,
    onApply,
    onClose,
    lang: 'en',
    canEdit: true,
  })
  const paper = render(PaperSizeDialog, {
    section,
    multiSection: false,
    onApply,
    onClose,
    lang: 'en',
    canEdit: true,
  })
  for (const view of [margin, paper]) {
    const field = view.target.querySelector('input')!
    type(field, '3 in')
    flushSync(() => {
      view.props.canEdit = false
    })
    key(field, 'Enter')
    expect(onApply).not.toHaveBeenCalled()
    expect(
      view.target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.disabled,
    ).toBe(true)
    expect(field.disabled).toBe(true)
    expect(view.target.querySelector('select')!.disabled).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
  }
})

it('page setup restores a stable launcher after its menu item is removed', async () => {
  const launcher = document.body.appendChild(document.createElement('button'))
  const menuItem = document.body.appendChild(document.createElement('button'))
  menuItem.focus()
  const view = render(PaperSizeDialog, {
    section,
    multiSection: false,
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
    returnFocus: launcher,
  })
  menuItem.remove()
  await view.dispose()
  expect(document.activeElement).toBe(launcher)
})
