// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { CellSelection, TableMap, mergeCells, selectedRect } from '@tiptap/pm/tables'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import TableCellsDialog from '../src/web-svelte/TableCellsDialog.svelte'
import TablePropertiesDialog from '../src/web-svelte/TablePropertiesDialog.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { setMeasurementUnit } from '../src/renderer/units'
import { createTableDialogSession } from '../src/renderer/table-dialog-session'
import { pickOption } from './helpers/select'

vi.mock('react', () => {
  throw new Error('Svelte table dialogs must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  setActiveSubEditor(null)
  setMeasurementUnit(null)
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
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
function editor() {
  const instance = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [
        {
          type: 'docTable',
          attrs: { widthPx: 400, tblCaption: 'Original' },
          content: Array.from({ length: 2 }, (_, r) => ({
            type: 'docTableRow',
            content: Array.from({ length: 2 }, (_, c) => ({
              type: 'docTableCell',
              attrs: { colwidth: [200] },
              content: [{ type: 'docParagraph', content: [{ type: 'text', text: `${r}${c}` }] }],
            })),
          })),
        },
      ],
    },
  })
  instance.commands.setTextSelection(4)
  disposers.push(() => {
    if (!instance.isDestroyed) instance.destroy()
  })
  return instance
}
function field(target: HTMLElement, key: StringKey) {
  const label = translate('en', key)
  const input = [
    ...target.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea'),
  ].find(
    (el) =>
      el.getAttribute('aria-label') === label || el.closest('label')?.textContent?.trim() === label,
  )
  if (!input) throw new Error(`Missing field ${key}`)
  return input as HTMLInputElement
}
function button(target: HTMLElement, key: StringKey) {
  const found = [...target.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) => el.textContent?.trim() === translate('en', key),
  )
  if (!found) throw new Error(`Missing button ${key}`)
  return found
}
function click(element: HTMLElement) {
  // a press leaves the field that is typed in before its click
  const field = document.activeElement
  if (field instanceof HTMLInputElement && field !== element) flushSync(() => field.blur())
  flushSync(() => element.click())
}
function type(input: HTMLInputElement, value: string) {
  flushSync(() => {
    input.focus()
    input.value = value
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })
}
interface HostOptions {
  canEdit?: boolean
  documentKey?: unknown
  returnFocus?: HTMLElement | null
}
function small(
  kind: 'splitCells' | 'insertCells' | 'deleteCells' | 'cellMargins',
  targetEditor = editor(),
  host: HostOptions = {},
) {
  const close = vi.fn()
  const view = render(TableCellsDialog, {
    kind,
    editor: targetEditor,
    sectionContentWidthPx: 600,
    onClose: close,
    lang: 'en',
    ...host,
  } as ComponentProps<typeof TableCellsDialog>)
  return { ...view, editor: targetEditor, close }
}
function properties(
  initialTab: 'table' | 'row' | 'column' | 'cell' | 'alt' = 'table',
  targetEditor = editor(),
  host: HostOptions = {},
) {
  const close = vi.fn()
  const view = render(TablePropertiesDialog, {
    initialTab,
    editor: targetEditor,
    sectionContentWidthPx: 600,
    onClose: close,
    lang: 'en',
    ...host,
  } as ComponentProps<typeof TablePropertiesDialog>)
  return { ...view, editor: targetEditor, close }
}

it('Svelte split cells preserves dimensions, merge choice and undo', () => {
  const view = small('splitCells')
  const original = view.editor.state.doc.toJSON()
  type(field(view.target, 'ribbonTableColsLabel'), '1')
  expect(button(view.target, 'ribbonOk').disabled).toBe(true)
  type(field(view.target, 'ribbonTableColsLabel'), '2')
  type(field(view.target, 'ribbonTableRowsLabel'), '2')
  click(field(view.target, 'ribbonMergeBeforeSplit'))
  click(button(view.target, 'ribbonOk'))
  expect(TableMap.get(view.editor.state.doc.firstChild!).width).toBe(3)
  expect(TableMap.get(view.editor.state.doc.firstChild!).height).toBe(3)
  expect(view.close).toHaveBeenCalledOnce()
  view.editor.commands.undo()
  expect(view.editor.state.doc.toJSON()).toEqual(original)
})

it.each(['above', 'below', 'left', 'right'] as const)(
  'Svelte insert cells preserves every direction and count: %s',
  (where) => {
    const view = small('insertCells')
    const keys = {
      above: 'ribbonInsertAbove',
      below: 'ribbonInsertBelow',
      left: 'ribbonInsertLeft',
      right: 'ribbonInsertRight',
    } as const
    click(field(view.target, keys[where]))
    type(field(view.target, 'ribbonInsertCount'), '2')
    click(button(view.target, 'ribbonOk'))
    const map = TableMap.get(view.editor.state.doc.firstChild!)
    expect([map.height, map.width]).toEqual(
      where === 'above' || where === 'below' ? [4, 2] : [2, 4],
    )
    view.editor.commands.undo()
    expect(TableMap.get(view.editor.state.doc.firstChild!).width).toBe(2)
    expect(TableMap.get(view.editor.state.doc.firstChild!).height).toBe(2)
  },
)

it.each(['shiftLeft', 'shiftUp', 'row', 'column'] as const)(
  'Svelte delete cells preserves every mode: %s',
  (mode) => {
    const view = small('deleteCells')
    const original = view.editor.state.doc.toJSON()
    const keys = {
      shiftLeft: 'ribbonDeleteShiftLeft',
      shiftUp: 'ribbonDeleteShiftUp',
      row: 'ribbonDeleteEntireRow',
      column: 'ribbonDeleteEntireColumn',
    } as const
    click(field(view.target, keys[mode]))
    click(button(view.target, 'ribbonOk'))
    expect(view.editor.state.doc.toJSON()).not.toEqual(original)
    if (mode === 'shiftLeft')
      expect(view.editor.state.doc.firstChild!.firstChild!.firstChild!.textContent).toBe('01')
    if (mode === 'shiftUp')
      expect(view.editor.state.doc.firstChild!.firstChild!.firstChild!.textContent).toBe('10')
    view.editor.commands.undo()
    expect(view.editor.state.doc.toJSON()).toEqual(original)
  },
)

it('Svelte delete cells preserves merged-grid restrictions', () => {
  const target = editor()
  const map = TableMap.get(target.state.doc.firstChild!)
  target.view.dispatch(
    target.state.tr.setSelection(
      CellSelection.create(target.state.doc, 1 + map.map[0], 1 + map.map[1]),
    ),
  )
  mergeCells(target.state, target.view.dispatch)
  const view = small('deleteCells', target)
  expect(field(view.target, 'ribbonDeleteShiftLeft').disabled).toBe(true)
  expect(field(view.target, 'ribbonDeleteShiftUp').disabled).toBe(true)
  expect(field(view.target, 'ribbonDeleteEntireRow').checked).toBe(true)
})

it('Svelte cell margins changes only default margins and is undoable', () => {
  const view = small('cellMargins')
  const original = view.editor.state.doc.toJSON()
  for (const key of [
    'ribbonMarginTop',
    'ribbonMarginBottom',
    'ribbonMarginLeft',
    'ribbonMarginRight',
  ] as const)
    type(field(view.target, key), '0.5 in')
  click(button(view.target, 'ribbonOk'))
  expect(view.editor.getAttributes('docTable')).toMatchObject({
    cellMar: { top: 720, bottom: 720, left: 720, right: 720 },
    cellMarEdited: true,
    tblCaption: 'Original',
    widthPx: 400,
  })
  view.editor.commands.undo()
  expect(view.editor.state.doc.toJSON()).toEqual(original)
})

it('Svelte table properties preserves AutoFit, alignment, float settings and margins', () => {
  const view = properties()
  const original = view.editor.state.doc.toJSON()
  click(field(view.target, 'ribbonAutoFitWindow'))
  click(field(view.target, 'appAlignCenter'))
  click(field(view.target, 'appWrapSquareRight'))
  type(field(view.target, 'ribbonHorizontalPosition'), '-0.5 in')
  type(field(view.target, 'ribbonVerticalPosition'), '0.25 in')
  type(field(view.target, 'ribbonDistanceFromText'), '0.1 in')
  type(field(view.target, 'ribbonMarginTop'), '0.5 in')
  click(button(view.target, 'ribbonOk'))
  expect(view.editor.getAttributes('docTable')).toMatchObject({
    tblAutoFit: 'window',
    widthPct: 100,
    tblAlign: 'center',
    tblFloat: 'right',
    tblFloatXTwips: -720,
    tblFloatYTwips: 360,
    tblFloatDistance: { top: 144, bottom: 144, left: 144, right: 144 },
    cellMar: { top: 720 },
  })
  view.editor.commands.undo()
  expect(view.editor.state.doc.toJSON()).toEqual(original)
})

it('Table Properties reverses the columns, and Undo turns them back', () => {
  const view = properties()
  const box = field(view.target, 'ribbonTableRightToLeft')
  expect(box.checked).toBe(false)
  click(box)
  click(button(view.target, 'ribbonOk'))
  expect(view.editor.getAttributes('docTable').bidiVisual).toBe(true)
  expect(view.editor.view.dom.querySelector('table')!.dir).toBe('rtl')
  view.editor.commands.undo()
  expect(view.editor.getAttributes('docTable').bidiVisual).toBe(false)
})

it('Svelte table properties commits row and column navigation independently', () => {
  const view = properties('row')
  click(field(view.target, 'ribbonRowSpecifyHeight'))
  type(field(view.target, 'ribbonRowHeight'), '0.5 in')
  pickOption(
    view.target.querySelector<HTMLElement>('.table-properties-inline [role="combobox"]')!,
    'exact',
  )
  click(field(view.target, 'ribbonAllowRowBreak'))
  click(field(view.target, 'ribbonRepeatHeaderRows'))
  click(button(view.target, 'ribbonNextRow'))
  expect(selectedRect(view.editor.state).top).toBe(1)
  expect(view.editor.state.doc.firstChild!.firstChild!.attrs).toMatchObject({
    heightTwips: 720,
    heightRule: 'exact',
    cantSplit: true,
    repeatHeader: true,
  })
  expect(field(view.target, 'ribbonRepeatHeaderRows').disabled).toBe(true)
  click(button(view.target, 'ribbonTabColumn'))
  type(field(view.target, 'ribbonPreferredWidth'), '1 in')
  click(button(view.target, 'ribbonNextColumn'))
  expect(selectedRect(view.editor.state).left).toBe(1)
  expect(view.editor.state.doc.firstChild!.firstChild!.firstChild!.attrs.colwidth).toEqual([96])
  click(button(view.target, 'ribbonCancel'))
  view.editor.commands.undo()
  expect(view.editor.state.doc.firstChild!.firstChild!.firstChild!.attrs.colwidth).toEqual([200])
  expect(view.editor.state.doc.firstChild!.firstChild!.attrs.heightTwips).toBe(720)
  view.editor.commands.undo()
  expect(view.editor.state.doc.firstChild!.firstChild!.attrs.heightTwips).toBeNull()
})

it('Svelte table properties preserves cell size, alignment, margins and wrapping', () => {
  const view = properties('cell')
  type(field(view.target, 'ribbonPreferredWidth'), '1 in')
  click(field(view.target, 'ribbonAlignBottom'))
  expect(field(view.target, 'ribbonMarginLeft').disabled).toBe(true)
  click(field(view.target, 'ribbonSameAsTable'))
  type(field(view.target, 'ribbonMarginLeft'), '0.5 in')
  click(field(view.target, 'ribbonCellWrapText'))
  click(button(view.target, 'ribbonOk'))
  expect(view.editor.state.doc.firstChild!.firstChild!.firstChild!.attrs).toMatchObject({
    colwidth: [96],
    vAlign: 'bottom',
    noWrap: true,
    cellMar: { left: 720 },
  })
})

it('Svelte table properties trims alt text and leaves untouched attributes intact', () => {
  const view = properties('alt')
  const attrs = view.editor.getAttributes('docTable')
  type(field(view.target, 'ribbonAltTitle'), ' New title ')
  type(field(view.target, 'ribbonAltDescription'), ' Description ')
  click(button(view.target, 'ribbonOk'))
  expect(view.editor.getAttributes('docTable')).toEqual({
    ...attrs,
    tblCaption: 'New title',
    tblDescription: 'Description',
    tblAltEdited: true,
  })
})

it.each(['readOnly', 'destroyed', 'selection', 'editor', 'subEditor', 'document'] as const)(
  'Svelte table dialogs reject read-only, stale and destroyed editors: %s',
  (reason) => {
    const view = properties('alt')
    type(field(view.target, 'ribbonAltTitle'), 'Must not apply')
    const other = editor()
    flushSync(() => {
      if (reason === 'readOnly') view.editor.setEditable(false)
      if (reason === 'destroyed') view.editor.destroy()
      if (reason === 'selection') view.editor.commands.setTextSelection(10)
      if (reason === 'editor') view.props.editor = other
      if (reason === 'subEditor') setActiveSubEditor(other)
      if (reason === 'document') view.editor.commands.insertContent(' external')
    })
    const before = view.editor.state.doc.toJSON()
    const otherBefore = other.state.doc.toJSON()
    click(button(view.target, 'ribbonOk'))
    expect(view.editor.state.doc.toJSON()).toEqual(before)
    expect(other.state.doc.toJSON()).toEqual(otherBefore)
  },
)

it('Svelte table dialogs preserve drafts and focus in all 21 languages', () => {
  const smallView = small('cellMargins')
  const view = properties('alt')
  const input = field(view.target, 'ribbonAltTitle')
  type(input, 'Draft title')
  for (const lang of LANGS) {
    flushSync(() => {
      view.props.lang = lang
      smallView.props.lang = lang
    })
    expect(view.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonTableProperties'),
    )
    expect(smallView.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonTableOptions'),
    )
    expect(input.value).toBe('Draft title')
    expect(document.activeElement).toBe(input)
  }
})

it('Svelte table dialogs dismiss, restore focus and dispose without late writes', async () => {
  const target = editor()
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const view = small('insertCells', target)
  const before = target.state.doc.toJSON()
  // a native modal dialog keeps Tab inside (browser E2E covers it)
  expect(view.target.querySelector('dialog')!.open).toBe(true)
  button(view.target, 'ribbonOk').focus()
  flushSync(() =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  expect(view.close).toHaveBeenCalledOnce()
  await view.dispose()
  expect(document.activeElement).toBe(opener)
  expect(target.state.doc.toJSON()).toEqual(before)
})

it('disposed table sessions reject retained callbacks and release editor subscriptions', () => {
  const target = editor()
  const changed = vi.fn()
  const session = createTableDialogSession(target, () => target, changed)
  const retainedAction = vi.fn(() => target.commands.insertContent('Unexpected'))
  session.dispose()
  expect(session.apply(retainedAction)).toBe(false)
  expect(retainedAction).not.toHaveBeenCalled()
  target.commands.insertContent('An independent edit')
  setActiveSubEditor(editor())
  expect(changed).not.toHaveBeenCalled()
})

it('Svelte table properties navigates read-only rows without committing pending values', () => {
  const view = properties('row')
  const before = view.editor.state.doc.toJSON()
  click(field(view.target, 'ribbonRowSpecifyHeight'))
  type(field(view.target, 'ribbonRowHeight'), '1 in')
  flushSync(() => view.editor.setEditable(false))
  expect(button(view.target, 'ribbonOk').disabled).toBe(true)
  expect(button(view.target, 'ribbonNextRow').disabled).toBe(false)
  click(button(view.target, 'ribbonNextRow'))
  expect(selectedRect(view.editor.state).top).toBe(1)
  expect(view.editor.state.doc.toJSON()).toEqual(before)
  expect(button(view.target, 'ribbonPreviousRow').disabled).toBe(false)
})

it.each(['splitCells', 'insertCells', 'deleteCells', 'cellMargins'] as const)(
  'Svelte small table dialogs reject read-only writes: %s',
  (kind) => {
    const view = small(kind)
    const original = view.editor.state.doc.toJSON()
    flushSync(() => view.editor.setEditable(false))
    expect(button(view.target, 'ribbonOk').disabled).toBe(true)
    click(button(view.target, 'ribbonOk'))
    expect(view.editor.state.doc.toJSON()).toEqual(original)
  },
)

it.each(['ribbonAutoFitContents', 'ribbonAutoFitWindow', 'ribbonFixedColumnWidth'] as const)(
  'Svelte table properties exposes each AutoFit choice: %s',
  (key) => {
    const view = properties()
    click(field(view.target, key))
    click(button(view.target, 'ribbonOk'))
    expect(view.editor.getAttributes('docTable').tblAutoFit).toBe(
      {
        ribbonAutoFitContents: 'contents',
        ribbonAutoFitWindow: 'window',
        ribbonFixedColumnWidth: 'fixed',
      }[key],
    )
  },
)

it('Svelte table properties keeps defaults intact when cancelling drafts or confirming without changes', () => {
  const target = editor()
  const before = target.state.doc.toJSON()
  const first = properties('table', target)
  click(button(first.target, 'ribbonOk'))
  expect(target.state.doc.toJSON()).toEqual(before)
  expect(target.can().undo()).toBe(false)
  const next = properties('alt', target)
  type(field(next.target, 'ribbonAltTitle'), 'Do not write')
  click(button(next.target, 'ribbonCancel'))
  click(button(next.target, 'ribbonOk'))
  expect(target.state.doc.toJSON()).toEqual(before)
  expect(next.close).toHaveBeenCalledOnce()
})

it('Svelte table dialogs retain partial length drafts through all live languages', () => {
  const view = small('cellMargins')
  const input = field(view.target, 'ribbonMarginTop')
  type(input, '2.')
  for (const lang of LANGS) {
    flushSync(() => {
      view.props.lang = lang
    })
    expect(input.value).toBe('2.')
    expect(document.activeElement).toBe(input)
    expect(input.getAttribute('aria-label')).toBe(translate(lang, 'ribbonMarginTop'))
  }
})

it('Svelte table dialogs keep an editor replacement stale even if the original editor returns', () => {
  const view = properties('alt')
  const original = view.editor.state.doc.toJSON()
  const replacement = editor()
  type(field(view.target, 'ribbonAltTitle'), 'Stale draft')
  flushSync(() => {
    view.props.editor = replacement
  })
  flushSync(() => {
    view.props.editor = view.editor
  })
  expect(button(view.target, 'ribbonOk').disabled).toBe(true)
  click(button(view.target, 'ribbonOk'))
  expect(view.editor.state.doc.toJSON()).toEqual(original)
})

it.each([
  ['appAlignLeft', 'left'],
  ['appAlignCenter', 'center'],
  ['appAlignRight', 'right'],
] as const)('Svelte table properties preserves each table alignment: %s', (key, alignment) => {
  const view = properties()
  click(field(view.target, alignment === 'left' ? 'appAlignCenter' : 'appAlignLeft'))
  click(field(view.target, key))
  click(button(view.target, 'ribbonOk'))
  expect(view.editor.getAttributes('docTable').tblAlign).toBe(alignment)
})

it.each([
  ['appWrapInline', 'none'],
  ['appWrapSquareLeft', 'left'],
  ['appWrapSquareRight', 'right'],
] as const)('Svelte table properties preserves each wrapping mode: %s', (key, wrap) => {
  const view = properties()
  click(field(view.target, wrap === 'none' ? 'appWrapSquareLeft' : 'appWrapInline'))
  click(field(view.target, key))
  click(button(view.target, 'ribbonOk'))
  expect(view.editor.getAttributes('docTable').tblFloat).toBe(wrap)
  if (wrap === 'none') expect(view.editor.getAttributes('docTable').tblFloatDistance).toBeNull()
})

it.each([
  ['ribbonAlignTop', null],
  ['ribbonAlignMiddle', 'center'],
  ['ribbonAlignBottom', 'bottom'],
] as const)(
  'Svelte table properties preserves each vertical cell alignment: %s',
  (key, alignment) => {
    const view = properties('cell')
    click(field(view.target, key))
    click(button(view.target, 'ribbonOk'))
    expect(view.editor.state.doc.firstChild!.firstChild!.firstChild!.attrs.vAlign).toBe(alignment)
  },
)

it('Svelte table properties can restore inherited cell margins and wrapped text', () => {
  const target = editor()
  target.commands.updateAttributes('docTableCell', { cellMar: { top: 300 }, noWrap: true })
  const view = properties('cell', target)
  expect(field(view.target, 'ribbonSameAsTable').checked).toBe(false)
  click(field(view.target, 'ribbonSameAsTable'))
  click(field(view.target, 'ribbonCellWrapText'))
  click(button(view.target, 'ribbonOk'))
  expect(target.state.doc.firstChild!.firstChild!.firstChild!.attrs).toMatchObject({
    cellMar: null,
    noWrap: null,
  })
})

it('Svelte table dialog numeric limits normalize repeated out-of-range input', () => {
  const view = small('insertCells')
  const count = field(view.target, 'ribbonInsertCount')
  type(count, '101')
  expect(count.value).toBe('100')
  type(count, '999')
  expect(count.value).toBe('100')
  type(count, '0')
  expect(count.value).toBe('1')
  type(count, '-1')
  expect(count.value).toBe('1')
})

const dialogKinds = [
  'splitCells',
  'insertCells',
  'deleteCells',
  'cellMargins',
  'properties',
] as const
function tableDialog(kind: (typeof dialogKinds)[number], host: HostOptions = {}) {
  return kind === 'properties' ? properties('alt', editor(), host) : small(kind, editor(), host)
}

it.each(dialogKinds)(
  'Svelte table dialogs honor live host permission before editor editable updates: %s',
  (kind) => {
    const view = tableDialog(kind, { canEdit: false })
    const original = view.editor.state.doc
    expect(view.editor.isEditable).toBe(true)
    expect(button(view.target, 'ribbonOk').disabled).toBe(true)
    flushSync(() => {
      view.props.canEdit = true
    })
    expect(button(view.target, 'ribbonOk').disabled).toBe(false)
    if (kind === 'properties') type(field(view.target, 'ribbonAltTitle'), 'Pending title')
    flushSync(() => {
      view.props.canEdit = false
    })
    expect(button(view.target, 'ribbonOk').disabled).toBe(true)
    flushSync(() =>
      view.target
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    )
    click(button(view.target, 'ribbonOk'))
    expect(view.editor.state.doc).toBe(original)
    expect(view.close).not.toHaveBeenCalled()
  },
)

it.each(dialogKinds)(
  'Svelte table dialogs reject replaced document identities with unchanged editor state: %s',
  (kind) => {
    const documentKey = {}
    const view = tableDialog(kind, { documentKey })
    const original = view.editor.state.doc
    if (kind === 'properties') type(field(view.target, 'ribbonAltTitle'), 'Pending title')
    flushSync(() => {
      view.props.documentKey = {}
    })
    expect(view.editor.state.doc).toBe(original)
    expect(button(view.target, 'ribbonOk').disabled).toBe(true)
    flushSync(() => {
      view.props.documentKey = documentKey
    })
    expect(button(view.target, 'ribbonOk').disabled).toBe(true)
    click(button(view.target, 'ribbonOk'))
    expect(view.editor.state.doc).toBe(original)
    expect(view.close).not.toHaveBeenCalled()
  },
)

it('Svelte table properties navigates after host permission revocation without writing drafts', () => {
  const view = properties('row', editor(), { canEdit: true })
  const original = view.editor.state.doc
  click(field(view.target, 'ribbonRowSpecifyHeight'))
  type(field(view.target, 'ribbonRowHeight'), '1 in')
  flushSync(() => {
    view.props.canEdit = false
  })
  expect(view.editor.isEditable).toBe(true)
  expect(button(view.target, 'ribbonOk').disabled).toBe(true)
  expect(button(view.target, 'ribbonNextRow').disabled).toBe(false)
  click(button(view.target, 'ribbonNextRow'))
  expect(selectedRect(view.editor.state).top).toBe(1)
  expect(view.editor.state.doc).toBe(original)
})

it.each(dialogKinds)(
  'Svelte table dialogs restore the explicit launcher after dismissal: %s',
  async (kind) => {
    const launcher = document.body.appendChild(document.createElement('button'))
    const incidental = document.body.appendChild(document.createElement('button'))
    incidental.focus()
    const view = tableDialog(kind, { returnFocus: launcher })
    click(button(view.target, 'ribbonCancel'))
    await view.dispose()
    expect(document.activeElement).toBe(launcher)
  },
)

it('table sessions check host permission and document identity again at dispatch time', () => {
  const target = editor()
  let canEdit = true
  let documentKey: unknown = {}
  const session = createTableDialogSession(target, () => target, vi.fn(), {
    canEdit: () => canEdit,
    documentKey: () => documentKey,
  })
  disposers.push(() => session.dispose())
  const action = vi.fn()
  expect(session.canEdit()).toBe(true)
  canEdit = false
  expect(session.apply(action)).toBe(false)
  expect(session.canNavigate()).toBe(true)
  canEdit = true
  documentKey = {}
  expect(session.apply(action)).toBe(false)
  expect(session.canNavigate()).toBe(false)
  expect(action).not.toHaveBeenCalled()
})
