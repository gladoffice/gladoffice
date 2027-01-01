// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { LANGS } from '@gladoffice/i18n'
import { parseDocx } from '@gladoffice/docx-engine'
import { saveEditorDocx } from './helpers/save-editor'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { TABLE_BORDER_MENU } from '@gladoffice/docs-core/editor/table-borders'
import {
  TABLE_PRESETS,
  TABLE_LOOK_OPTIONS,
  TABLE_BORDER_ITEMS,
  CELL_ALIGN_GRID,
  CELL_TEXT_DIRECTIONS,
} from '../src/renderer/table-ribbon-model'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { setMeasurementUnit } from '../src/renderer/units'
import Design from '../src/web-svelte/TableDesign.svelte'
import Layout from '../src/web-svelte/TableLayout.svelte'
import TableCellsDialog from '../src/web-svelte/TableCellsDialog.svelte'
vi.mock('react', () => {
  throw new Error('Svelte table tabs must not import React')
})
const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setActiveSubEditor(null)
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  setMeasurementUnit(null)
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
function makeEditor() {
  const table = {
    type: 'docTable',
    attrs: { tblStyleId: 'Existing' },
    content: [0, 1, 2].map((r) => ({
      type: 'docTableRow',
      content: [0, 1, 2].map((c) => ({
        type: 'docTableCell',
        attrs: { colwidth: [100] },
        content: [{ type: 'docParagraph', content: [{ type: 'text', text: `${r}${c}` }] }],
      })),
    })),
  }
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [table, { type: 'docParagraph', content: [{ type: 'text', text: 'Gap' }] }, table],
    },
  })
  editor.commands.setTextSelection(4)
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
function setup(kind: 'design' | 'layout', editor = makeEditor(), documentKey = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps({
    editor,
    canEdit: true,
    documentKey,
    dropdown: null as string | null,
    setDropdown: (_: (previous: string | null) => string | null) => {},
    lang: 'en' as ComponentProps<typeof Layout>['lang'],
    sectionContentWidthPx: 600,
    maxRowHeightTwips: 5000,
    tableGridlines: false,
    onToggleTableGridlines: vi.fn(),
    onTableDialog: vi.fn(),
    styles: new Map(),
  })
  props.setDropdown = (update) => {
    props.dropdown = update(props.dropdown)
  }
  const instance = flushSync(() =>
    kind === 'design' ? mount(Design, { target, props }) : mount(Layout, { target, props }),
  )
  let disposed = false
  const dispose = async () => {
    if (!disposed) {
      disposed = true
      await unmount(instance)
    }
  }
  cleanups.push(dispose)
  return { target, props, dispose }
}
function click(element: HTMLElement) {
  flushSync(() => element.click())
}
function button(target: HTMLElement, label: string) {
  const value = [...target.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) => el.getAttribute('aria-label') === label || el.textContent?.trim() === label,
  )
  expect(value, label).toBeDefined()
  return value!
}
function menu(target: HTMLElement, name: string) {
  click(target.querySelector(`[data-table-menu="${name}"]`)!)
}
function option(target: HTMLElement, label: string) {
  return [...target.querySelectorAll<HTMLButtonElement>('.layout-menu button')].find(
    (el) => el.textContent?.trim() === label,
  )!
}
function positions(editor: Editor) {
  const result: number[] = []
  editor.state.doc.child(0).descendants((node, pos) => {
    if (node.type.name === 'docTableCell') result.push(pos + 1)
  })
  return result
}
function select(editor: Editor, a = 0, b = a) {
  const pos = positions(editor)
  flushSync(() =>
    editor.view.dispatch(
      editor.state.tr.setSelection(CellSelection.create(editor.state.doc, pos[a], pos[b])),
    ),
  )
}
function attrs(editor: Editor, index = 0) {
  return editor.state.doc.nodeAt(positions(editor)[index])!.attrs
}
function type(field: HTMLInputElement, value: string) {
  flushSync(() => {
    field.focus()
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function blur(field: HTMLInputElement) {
  flushSync(() => field.blur())
}
function field(target: HTMLElement, key: 'ribbonRowHeight' | 'ribbonColumnWidth') {
  return target.querySelector<HTMLInputElement>(`input[aria-label="${translate('en', key)}"]`)!
}

/** the editor saved the way the app saves it */
const saved = saveEditorDocx
/** the first table reopened from saved bytes, as the editor shows it */
async function reopenedTable(bytes: Uint8Array) {
  const reopened = new Editor({
    extensions: editorExtensions,
    content: blocksToPmDoc((await parseDocx(bytes)).blocks) as never,
  })
  cleanups.push(() => reopened.destroy())
  let table: typeof reopened.state.doc | null = null
  reopened.state.doc.forEach((node) => {
    if (!table && node.type.name === 'docTable') table = node
  })
  return table!
}
/** each row as [text, colspan, rowspan] per cell */
function structure(table: Editor['state']['doc']) {
  const rows: Array<Array<[string, number, number]>> = []
  table.forEach((row) => {
    const cells: Array<[string, number, number]> = []
    row.forEach((cell) => cells.push([cell.textContent, cell.attrs.colspan, cell.attrs.rowspan]))
    rows.push(cells)
  })
  return rows
}
const rowTexts = (table: Editor['state']['doc']) =>
  Array.from({ length: table.childCount }, (_, i) => table.child(i).textContent)

it('Svelte Table Design retains styles, look toggles and previews', () => {
  const view = setup('design')
  // an opened file sets it: the looks of the cells come from there
  view.props.editor.storage.listNumbering.styles = new Map()
  flushSync(() => {
    view.props.styles = new Map([
      [
        'Existing',
        {
          styleId: 'Existing',
          type: 'table',
          name: 'Imported style',
          tableDisplay: { fill: '123ABC' },
        },
      ],
      ['TableNormal', { styleId: 'TableNormal', type: 'table', name: 'Hidden default' }],
    ])
  })
  expect(view.target.querySelectorAll('.table-style-card')).toHaveLength(7)
  click(button(view.target, translate('en', 'ribbonNoStyle')))
  expect(view.props.editor.getAttributes('docTable').tblStyleId).toBeNull()
  click(button(view.target, 'Imported style'))
  expect(view.props.editor.getAttributes('docTable').tblStyleId).toBe('Existing')
  expect(button(view.target, 'Imported style').classList.contains('active')).toBe(true)
  for (const preset of TABLE_PRESETS) {
    const before = view.props.editor.state.doc.toJSON()
    click(button(view.target, translate('en', preset.label)))
    expect(attrs(view.props.editor).styleFill).toBe(preset.headerFill)
    flushSync(() => view.props.editor.commands.undo())
    expect(view.props.editor.state.doc.toJSON()).toEqual(before)
  }
  for (const [key, label] of TABLE_LOOK_OPTIONS) {
    const trigger = button(view.target, translate('en', label))
    const before = trigger.getAttribute('aria-pressed')
    click(trigger)
    expect(trigger.getAttribute('aria-pressed')).not.toBe(before)
    expect(view.props.editor.getAttributes('docTable').tblLook[key]).toBe(before !== 'true')
  }
})

it('Svelte Table Design retains shading and every border pen option', () => {
  const view = setup('design'),
    editor = view.props.editor
  select(editor, 0, 3)
  menu(view.target, 'tableShading')
  click(view.target.querySelector('[data-pos="6-0"]')!)
  expect(attrs(editor, 0).fill).toBe('C00000')
  expect(attrs(editor, 3).fill).toBe('C00000')
  expect(attrs(editor, 1).fill).toBeNull()
  const style = button(view.target, translate('en', 'ribbonBorderStyle'))
  click(style)
  expect(view.target.querySelectorAll('[role="option"]')).toHaveLength(8)
  click(view.target.querySelector('[role="option"][data-value="double"]')!)
  click(button(view.target, translate('en', 'ribbonBorderWidth')))
  expect(view.target.querySelectorAll('[role="option"]')).toHaveLength(5)
  click(view.target.querySelector('[role="option"][data-value="12"]')!)
  menu(view.target, 'tableBorderColor')
  click(view.target.querySelector('[data-pos="6-1"]')!)
  for (const mode of TABLE_BORDER_MENU) {
    menu(view.target, 'tableBorders')
    expect(view.target.querySelectorAll('.layout-menu button')).toHaveLength(12)
    click(option(view.target, translate('en', TABLE_BORDER_ITEMS[mode].label)))
    expect(view.props.dropdown).toBeNull()
  }
  menu(view.target, 'tableBorders')
  click(option(view.target, translate('en', 'ribbonBorderBottom')))
  expect(attrs(editor, 3).borders.bottom).toMatchObject({
    style: 'double',
    szEighths: 12,
    color: 'FF0000',
  })
  select(editor, 1)
  click(view.target.querySelector('.table-split-main')!)
  expect(attrs(editor, 1).borders.bottom.color).toBe('FF0000')
})

it('a new row or column has the fill and lines of the one beside it', () => {
  const design = setup('design'),
    { editor } = design.props
  click(button(design.target, translate('en', 'ribbonTablePresetBlueHeader')))
  const layout = setup('layout', editor)
  for (const [name, caret, added, like] of [
    ['ribbonInsertAbove', 3, 3, 6],
    ['ribbonInsertBelow', 0, 3, 0],
    ['ribbonInsertLeft', 1, 1, 2],
    ['ribbonInsertRight', 1, 2, 1],
  ] as const) {
    select(editor, caret)
    click(button(layout.target, translate('en', name)))
    const { fill, borders } = attrs(editor, like)
    expect(borders.top, name).toBeTruthy()
    expect(attrs(editor, added), name).toMatchObject({ fill, borders })
    flushSync(() => editor.commands.undo())
  }
})

it('Svelte Table Layout retains structure, selection and dialog commands', () => {
  const view = setup('layout'),
    editor = view.props.editor
  for (const [name, rows, cols] of [
    ['ribbonInsertAbove', 4, 3],
    ['ribbonInsertBelow', 4, 3],
    ['ribbonInsertLeft', 3, 4],
    ['ribbonInsertRight', 3, 4],
  ] as const) {
    click(button(view.target, translate('en', name)))
    expect(editor.state.doc.child(0).childCount).toBe(rows)
    expect(TableMap.get(editor.state.doc.child(0)).width).toBe(cols)
    flushSync(() => editor.commands.undo())
  }
  for (const [name, kind] of [
    ['ribbonTableProperties', 'properties'],
    ['ribbonInsertCells', 'insertCells'],
    ['ribbonSplitCells', 'splitCells'],
    ['ribbonCellMarginsCmd', 'cellMargins'],
  ] as const) {
    click(button(view.target, translate('en', name)))
    expect(view.props.onTableDialog).toHaveBeenLastCalledWith(
      kind,
      undefined,
      expect.any(HTMLElement),
    )
  }
  menu(view.target, 'tableDelete')
  click(option(view.target, translate('en', 'ribbonDeleteCells')))
  expect(view.props.onTableDialog.mock.lastCall?.[0]).toBe('deleteCells')
  select(editor, 0, 1)
  click(button(view.target, translate('en', 'ribbonMergeCells')))
  expect(attrs(editor).colspan).toBe(2)
  flushSync(() => editor.commands.undo())
  select(editor, 3)
  click(button(view.target, translate('en', 'ribbonSplitTable')))
  expect(editor.state.doc.child(0).childCount).toBe(1)
  flushSync(() => editor.commands.undo())
  const texts = (node: typeof editor.state.doc) =>
    Array.from({ length: node.childCount }, (_, i) => node.child(i).textContent)
  for (const [name, check] of [
    [
      'ribbonDeleteColumn',
      () => {
        const table = editor.state.doc.child(0)
        expect(table.childCount).toBe(3)
        expect(TableMap.get(table).width).toBe(2)
        expect(texts(table)).toEqual(['0002', '1012', '2022'])
      },
    ],
    [
      'ribbonDeleteRow',
      () => {
        const table = editor.state.doc.child(0)
        expect(TableMap.get(table).width).toBe(3)
        expect(texts(table)).toEqual(['000102', '202122'])
      },
    ],
    [
      'ribbonDeleteTable',
      () => {
        expect(editor.state.doc.childCount).toBe(2)
        expect(editor.state.doc.child(0).textContent).toBe('Gap')
        expect(editor.state.doc.child(1).type.name).toBe('docTable')
      },
    ],
  ] as const) {
    const before = editor.state.doc.toJSON()
    select(editor, 4)
    menu(view.target, 'tableDelete')
    click(option(view.target, translate('en', name)))
    check()
    flushSync(() => editor.commands.undo())
    expect(editor.state.doc.toJSON()).toEqual(before)
  }
  for (const name of [
    'ribbonSelectCell',
    'ribbonSelectColumn',
    'ribbonSelectRow',
    'ribbonSelectTable',
  ] as const) {
    menu(view.target, 'tableSelect')
    click(option(view.target, translate('en', name)))
    expect(editor.state.selection).toBeInstanceOf(
      name === 'ribbonSelectTable' ? NodeSelection : CellSelection,
    )
  }
  click(button(view.target, translate('en', 'ribbonViewGridlines')))
  expect(view.props.onToggleTableGridlines).toHaveBeenCalledOnce()
})

it('Svelte Table Layout retains sizing, AutoFit, distribution and cell formatting', () => {
  const view = setup('layout'),
    editor = view.props.editor
  type(field(view.target, 'ribbonRowHeight'), '0.5 in')
  blur(field(view.target, 'ribbonRowHeight'))
  expect(editor.state.doc.child(0).child(0).attrs.heightTwips).toBe(720)
  type(field(view.target, 'ribbonColumnWidth'), '1.5 in')
  blur(field(view.target, 'ribbonColumnWidth'))
  expect(attrs(editor).colwidth).toEqual([144])
  for (const [mode, label] of [
    ['contents', 'ribbonAutoFitContents'],
    ['window', 'ribbonAutoFitWindow'],
    ['fixed', 'ribbonFixedColumnWidth'],
  ] as const) {
    menu(view.target, 'tableAutoFit')
    click(option(view.target, translate('en', label)))
    expect(editor.getAttributes('docTable').tblAutoFit).toBe(mode)
  }
  select(editor, 0, 8)
  click(button(view.target, translate('en', 'ribbonDistributeColumns')))
  const widths = [0, 1, 2].map((i) => attrs(editor, i).colwidth[0])
  expect(new Set(widths).size).toBeLessThanOrEqual(2)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    height: 30,
  } as DOMRect)
  click(button(view.target, translate('en', 'ribbonDistributeRows')))
  expect(editor.state.doc.child(0).child(0).attrs.heightTwips).toBe(450)
  for (const [vertical, horizontal, label] of CELL_ALIGN_GRID) {
    click(button(view.target, translate('en', label)))
    expect(attrs(editor).vAlign ?? 'top').toBe(vertical)
    expect(editor.state.doc.nodeAt(positions(editor)[0])!.firstChild!.attrs.align ?? 'left').toBe(
      horizontal,
    )
  }
  for (const [direction, label] of CELL_TEXT_DIRECTIONS) {
    menu(view.target, 'cellTextDirection')
    click(option(view.target, translate('en', label)))
    expect(attrs(editor).textDirection ?? 'lrTb').toBe(direction)
  }
  select(editor, 0)
  click(button(view.target, translate('en', 'ribbonRepeatHeaderRows')))
  expect(editor.state.doc.child(0).child(0).attrs.repeatHeader).toBe(true)
})

it('Svelte table tabs reject stale menus and focused dimension drafts', () => {
  for (const kind of ['design', 'layout'] as const)
    for (const change of [
      'selection',
      'key',
      'permission',
      'document',
      'destroy',
      'textbox',
    ] as const) {
      const view = setup(kind),
        editor = view.props.editor
      menu(view.target, kind === 'design' ? 'tableShading' : 'tableDelete')
      const submit =
        kind === 'design'
          ? view.target.querySelector<HTMLButtonElement>('[data-pos="6-0"]')!
          : option(view.target, translate('en', 'ribbonDeleteTable'))
      flushSync(() => {
        if (change === 'selection') editor.commands.setTextSelection(10)
        if (change === 'key') view.props.documentKey = {}
        if (change === 'permission') view.props.canEdit = false
        if (change === 'document') editor.commands.insertContent('changed')
        if (change === 'destroy') editor.destroy()
        if (change === 'textbox') setActiveSubEditor(makeEditor())
        const before = editor.state.doc
        submit.click()
        expect(editor.state.doc).toBe(before)
      })
      setActiveSubEditor(null)
    }
  const view = setup('layout'),
    editor = view.props.editor,
    input = field(view.target, 'ribbonRowHeight')
  type(input, '1 in')
  flushSync(() =>
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, positions(editor)[3] + 2),
      ),
    ),
  )
  blur(input)
  expect(editor.state.doc.child(0).child(0).attrs.heightTwips).toBeNull()
  expect(editor.state.doc.child(0).child(1).attrs.heightTwips).toBeNull()
  expect(field(view.target, 'ribbonRowHeight').value).toBe('')
})

it('Svelte table tabs preserve focus, drafts and labels in all 21 languages', () => {
  setMeasurementUnit('in')
  const design = setup('design'),
    layout = setup('layout'),
    input = field(layout.target, 'ribbonRowHeight')
  menu(design.target, 'tableBorders')
  type(input, '2.')
  for (const lang of LANGS) {
    flushSync(() => {
      design.props.lang = lang
      layout.props.lang = lang
    })
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('2.')
    expect(input.getAttribute('aria-label')).toBe(translate(lang, 'ribbonRowHeight'))
    expect(option(design.target, translate(lang, 'ribbonBorderBottom'))).toBeDefined()
  }
})

it('Svelte table navigation remains available read-only and restores menu focus', () => {
  const view = setup('layout'),
    editor = view.props.editor
  const before = editor.state.doc
  flushSync(() => {
    view.props.canEdit = false
    editor.setEditable(false)
  })
  expect(button(view.target, translate('en', 'ribbonInsertAbove')).disabled).toBe(true)
  click(button(view.target, translate('en', 'ribbonViewGridlines')))
  expect(view.props.onToggleTableGridlines).toHaveBeenCalledOnce()
  menu(view.target, 'tableSelect')
  const trigger = view.target.querySelector<HTMLButtonElement>('[data-table-menu="tableSelect"]')!
  trigger.focus()
  flushSync(() =>
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    ),
  )
  expect(document.activeElement).toBe(option(view.target, translate('en', 'ribbonSelectCell')))
  flushSync(() =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }),
    ),
  )
  expect(document.activeElement).toBe(option(view.target, translate('en', 'ribbonSelectTable')))
  flushSync(() =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  expect(view.props.dropdown).toBeNull()
  expect(document.activeElement).toBe(trigger)
  menu(view.target, 'tableSelect')
  click(option(view.target, translate('en', 'ribbonSelectTable')))
  expect(editor.state.selection).toBeInstanceOf(NodeSelection)
  expect(editor.state.doc).toBe(before)
})

it('Svelte table border preferences survive remount and dialogs preserve whole-table selection', async () => {
  const editor = makeEditor(),
    first = setup('design', editor)
  click(button(first.target, translate('en', 'ribbonBorderStyle')))
  click(first.target.querySelector('[role="option"][data-value="dashed"]')!)
  menu(first.target, 'tableBorders')
  click(option(first.target, translate('en', 'ribbonBorderTop')))
  await first.dispose()
  const second = setup('design', editor)
  expect(
    button(second.target, translate('en', 'ribbonBorderStyle')).getAttribute('data-value'),
  ).toBe('dashed')
  select(editor, 1)
  click(second.target.querySelector('.table-split-main')!)
  expect(attrs(editor, 1).borders.top.style).toBe('dashed')
  const view = setup('layout', editor)
  flushSync(() =>
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0))),
  )
  const trigger = button(view.target, translate('en', 'ribbonSplitCells'))
  click(trigger)
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
  const selected = editor.state.selection as CellSelection
  expect(selected.$anchorCell.pos).toBe(positions(editor)[0])
  expect(selected.$headCell.pos).toBe(positions(editor)[8])
  expect(document.activeElement).toBe(trigger)
  expect(view.props.onTableDialog).toHaveBeenCalledWith('splitCells', undefined, trigger)
})

it('Svelte table dimension resets preserve the next input focus', () => {
  const view = setup('layout'),
    height = field(view.target, 'ribbonRowHeight'),
    width = field(view.target, 'ribbonColumnWidth')
  type(height, '1 in')
  flushSync(() => width.focus())
  expect(document.activeElement).toBe(width)
  expect(view.props.editor.state.doc.child(0).child(0).attrs.heightTwips).toBe(1440)
  type(width, '2 cm')
  blur(width)
  expect(attrs(view.props.editor).colwidth).toEqual([76])
})

it('Svelte table menus retain their target when the same raw document key is reassigned', () => {
  for (const kind of ['design', 'layout'] as const) {
    const documentKey = {},
      view = setup(kind, makeEditor(), documentKey)
    menu(view.target, kind === 'design' ? 'tableShading' : 'tableAutoFit')
    flushSync(() => {
      Object.assign(view.props, { documentKey })
    })
    if (kind === 'design') {
      click(view.target.querySelector('[data-pos="6-0"]')!)
      expect(attrs(view.props.editor).fill).toBe('C00000')
    } else {
      click(option(view.target, translate('en', 'ribbonAutoFitWindow')))
      expect(view.props.editor.getAttributes('docTable').tblAutoFit).toBe('window')
    }
  }
})

it('Svelte table palette inputs retain native keyboard handling', async () => {
  const view = setup('design')
  menu(view.target, 'tableShading')
  // the More Colors row loads on the palette's first open
  const more = await vi.waitFor(() => {
    flushSync()
    const row = view.target.querySelector<HTMLButtonElement>('.gcp-more')
    expect(row).not.toBeNull()
    return row!
  })
  flushSync(() => more.click())
  await vi.waitFor(() => {
    flushSync()
    expect(view.target.querySelector('.gcp-hex')).not.toBeNull()
  })
  const input = view.target.querySelector<HTMLInputElement>('.gcp-hex')!
  input.focus()
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    flushSync(() => input.dispatchEvent(event))
    expect(event.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(input)
  }
})

it('Svelte Table Layout Insert Above puts the empty row above the caret row, saves it and undoes exactly', async () => {
  const view = setup('layout'),
    editor = view.props.editor
  select(editor, 4)
  const before = editor.state.doc.toJSON()
  click(button(view.target, translate('en', 'ribbonInsertAbove')))
  const table = editor.state.doc.child(0)
  expect(rowTexts(table)).toEqual(['000102', '', '101112', '202122'])
  expect(table.child(1).childCount).toBe(3)
  const { bytes, tables } = await saved(editor)
  expect(tables[0]!.match(/<w:tr[ >]/g)).toHaveLength(4)
  expect(rowTexts(await reopenedTable(bytes))).toEqual(['000102', '', '101112', '202122'])
  flushSync(() => editor.commands.undo())
  expect(editor.state.doc.toJSON()).toEqual(before)
})

it('Svelte Table Layout Delete Column saves two w:gridCol and two w:tc per row', async () => {
  const view = setup('layout'),
    editor = view.props.editor
  const before = editor.state.doc.toJSON()
  select(editor, 4)
  menu(view.target, 'tableDelete')
  click(option(view.target, translate('en', 'ribbonDeleteColumn')))
  const { bytes, tables } = await saved(editor)
  expect(tables[0]!.match(/<w:gridCol [^>]*\/>/g)).toHaveLength(2)
  const rows = tables[0]!.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g)!
  expect(rows).toHaveLength(3)
  for (const row of rows) expect(row.match(/<w:tc>/g)).toHaveLength(2)
  // the second table keeps its three columns
  expect(tables[1].match(/<w:gridCol [^>]*\/>/g)).toHaveLength(3)
  expect(rowTexts(await reopenedTable(bytes))).toEqual(['0002', '1012', '2022'])
  flushSync(() => editor.commands.undo())
  expect(editor.state.doc.toJSON()).toEqual(before)
})

it('Svelte Table Layout Split Cells 2x2 gives the cells per row and saves gridSpan and vMerge that reopen the same', async () => {
  const view = setup('layout'),
    editor = view.props.editor
  select(editor, 4)
  const before = editor.state.doc.toJSON()
  click(button(view.target, translate('en', 'ribbonSplitCells')))
  const [kind, , launcher] = view.props.onTableDialog.mock.lastCall!
  expect(kind).toBe('splitCells')
  // the host mounts the cells dialog for that kind (DocsDialogs.svelte)
  const target = document.body.appendChild(document.createElement('div'))
  const close = vi.fn()
  const dialog = flushSync(() =>
    mount(TableCellsDialog, {
      target,
      props: createComponentProps({
        kind,
        editor,
        sectionContentWidthPx: 600,
        onClose: close,
        returnFocus: launcher,
        lang: 'en',
      } as ComponentProps<typeof TableCellsDialog>),
    }),
  )
  cleanups.push(() => unmount(dialog))
  const number = (index: number) =>
    target.querySelectorAll<HTMLInputElement>('input[type="number"]')[index]
  type(number(0), '2')
  type(number(1), '2')
  click(
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (el) => el.textContent?.trim() === translate('en', 'ribbonOk'),
    )!,
  )
  expect(close).toHaveBeenCalledOnce()
  const expected: Array<Array<[string, number, number]>> = [
    [
      ['00', 1, 1],
      ['01', 2, 1],
      ['02', 1, 1],
    ],
    [
      ['10', 1, 2],
      ['11', 1, 1],
      ['', 1, 1],
      ['12', 1, 2],
    ],
    [
      ['', 1, 1],
      ['', 1, 1],
    ],
    [
      ['20', 1, 1],
      ['21', 2, 1],
      ['22', 1, 1],
    ],
  ]
  const table = editor.state.doc.child(0)
  expect(TableMap.get(table).width).toBe(4)
  expect(structure(table)).toEqual(expected)
  const { bytes, tables } = await saved(editor)
  const xml = tables[0]!
  expect(xml.match(/<w:gridCol [^>]*\/>/g)).toHaveLength(4)
  const rows = xml.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g)!
  expect(rows.map((row) => row.match(/<w:tc>/g)!.length)).toEqual([3, 4, 4, 3])
  expect(rows.map((row) => (row.match(/<w:gridSpan w:val="2"\/>/g) ?? []).length)).toEqual([
    1, 0, 0, 1,
  ])
  expect(rows[1].match(/<w:vMerge w:val="restart"\/>/g)).toHaveLength(2)
  expect(rows[2].match(/<w:vMerge\/>/g)).toHaveLength(2)
  expect(structure(await reopenedTable(bytes))).toEqual(expected)
  flushSync(() => editor.commands.undo())
  expect(editor.state.doc.toJSON()).toEqual(before)
})

it.each([
  ['contents', 'ribbonAutoFitContents', '<w:tblW w:w="0" w:type="auto"/>', 'autofit'],
  ['window', 'ribbonAutoFitWindow', '<w:tblW w:w="5000" w:type="pct"/>', 'autofit'],
  ['fixed', 'ribbonFixedColumnWidth', '<w:tblW w:w="4500" w:type="dxa"/>', 'fixed'],
] as const)(
  'Svelte Table Layout AutoFit sets widths, saves w:tblLayout and w:tblW, and undo restores the previous mode: %s',
  async (mode, label, tblW, layout) => {
    const view = setup('layout'),
      editor = view.props.editor
    const before = editor.state.doc.toJSON()
    menu(view.target, 'tableAutoFit')
    click(option(view.target, translate('en', label)))
    const table = editor.state.doc.child(0)
    const widths = positions(editor).map((_, i) => attrs(editor, i).colwidth)
    expect(table.attrs.tblAutoFit).toBe(mode)
    if (mode === 'contents') {
      expect(widths.every((width) => width === null)).toBe(true)
      expect(table.attrs).toMatchObject({ widthPx: null, widthPct: null })
    } else {
      expect(widths.every((width) => width?.[0] === 100)).toBe(true)
      expect(table.attrs).toMatchObject(
        mode === 'window' ? { widthPx: null, widthPct: 100 } : { widthPx: 300, widthPct: null },
      )
    }
    const { bytes, tables } = await saved(editor)
    expect(tables[0]).toContain(tblW)
    expect(tables[0]).toContain(`<w:tblLayout w:type="${layout}"/>`)
    expect(
      (await parseDocx(bytes)).blocks.find((block) => block.type === 'table')?.table?.autoFit,
    ).toBe(mode)
    // the untouched second table keeps its own mode
    expect(editor.state.doc.child(2).toJSON()).toEqual(before.content[2])
    flushSync(() => editor.commands.undo())
    expect(editor.state.doc.toJSON()).toEqual(before)
    // a second mode on top undoes back to the first one
    menu(view.target, 'tableAutoFit')
    click(option(view.target, translate('en', label)))
    menu(view.target, 'tableAutoFit')
    click(
      option(
        view.target,
        translate('en', mode === 'fixed' ? 'ribbonAutoFitWindow' : 'ribbonFixedColumnWidth'),
      ),
    )
    flushSync(() => editor.commands.undo())
    expect(editor.state.doc.child(0).attrs.tblAutoFit).toBe(mode)
  },
)
