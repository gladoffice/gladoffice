// SPDX-License-Identifier: Apache-2.0
import { presetPrompt } from './docs-preset-prompt'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { LANGS } from '@gladoffice/i18n'
import { parseDocx } from '@gladoffice/docx-engine'
import { saveEditorDocx } from './helpers/save-editor'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { bindDocsHost } from '@gladoffice/docs-core/host'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import ContextMenu from '../src/web-svelte/ContextMenu.svelte'
import type { EditorContextMenuProps } from '../src/renderer/context-menu-props'
import type { Lang } from '@gladoffice/i18n'

vi.mock('react', () => {
  throw new Error('Svelte context menu must not load React')
})
const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  setActiveSubEditor(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
  document.body.replaceChildren()
})

it.each([
  ['insertAbove', 3, 2],
  ['insertBelow', 3, 2],
  ['insertLeft', 2, 3],
  ['insertRight', 2, 3],
  ['deleteRow', 1, 2],
  ['deleteColumn', 2, 1],
  ['deleteTable', 0, 0],
] as const)(
  'Svelte context menu preserves every table structural command and undo: %s',
  async (id, rows, columns) => {
    const shaded = table()
    for (const row of shaded.content!) for (const { attrs } of row.content!) attrs!.fill = 'FFCC00'
    const editor = makeEditor([shaded, para('After')])
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
    const before = editor.state.doc.toJSON()
    const view = render(editor)
    click(view.target, id.startsWith('insert') ? 'tableInsert' : 'tableDelete')
    await settle()
    click(view.target, id)
    const result = editor.state.doc.firstChild!
    if (rows) {
      // a new cell takes its neighbour's fill, as in Word
      result.forEach((row) => row.forEach((cell) => expect(cell.attrs.fill).toBe('FFCC00')))
      expect(result.childCount).toBe(rows)
      expect(result.firstChild!.childCount).toBe(columns)
    } else expect(result.type.name).toBe('docParagraph')
    editor.commands.undo()
    expect(editor.state.doc.toJSON()).toEqual(before)
    expect(view.close).toHaveBeenCalledOnce()
  },
)

it.each(['row', 'column', 'table', 'cell'] as const)(
  'Svelte context menu preserves table selection in read-only mode: %s',
  async (kind) => {
    const editor = makeEditor([table()])
    editor.commands.setTextSelection(4)
    editor.setEditable(false)
    const before = editor.state.doc
    const view = render(editor)
    click(view.target, 'tableSelect')
    await settle()
    click(view.target, `select-${kind}`)
    expect(editor.state.doc).toBe(before)
    expect(editor.state.selection).toBeInstanceOf(kind === 'table' ? NodeSelection : CellSelection)
    expect(view.close).toHaveBeenCalledOnce()
  },
)

it.each(['insertCells', 'deleteCells', 'splitCells', 'properties'] as const)(
  'Svelte context menu preserves every table dialog route: %s',
  async (kind) => {
    const editor = makeEditor([table()])
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
    const callback = vi.fn()
    const view = render(editor, { onTableDialog: callback })
    if (kind === 'insertCells' || kind === 'deleteCells') {
      click(view.target, kind === 'insertCells' ? 'tableInsert' : 'tableDelete')
      await settle()
    }
    click(view.target, kind === 'properties' ? 'tableProperties' : kind)
    expect(callback).toHaveBeenCalledExactlyOnceWith(kind)
    if (kind === 'properties' || kind === 'splitCells')
      expect(editor.state.selection).not.toBeInstanceOf(NodeSelection)
  },
)

it.each(['top', 'center', 'bottom'] as const)(
  'Svelte context menu preserves nine table alignments: %s',
  async (vertical) => {
    for (const horizontal of ['left', 'center', 'right']) {
      const editor = makeEditor([table()])
      editor.commands.setTextSelection(4)
      const view = render(editor)
      click(view.target, 'tableAlign')
      await settle()
      click(view.target, `align-${vertical}-${horizontal}`)
      const selected = editor.state.doc.firstChild!.firstChild!.firstChild!
      expect(selected.attrs.vAlign).toBe(vertical === 'top' ? null : vertical)
      expect(selected.firstChild!.attrs.align).toBe(horizontal === 'left' ? null : horizontal)
      await view.dispose()
    }
  },
)

it.each(['lrTb', 'tbRl', 'btLr'] as const)(
  'Svelte context menu preserves all table text directions: %s',
  async (direction) => {
    const editor = makeEditor([table()])
    editor.commands.setTextSelection(4)
    const view = render(editor)
    click(view.target, 'tableTextDir')
    await settle()
    click(view.target, `direction-${direction}`)
    expect(editor.state.doc.firstChild!.firstChild!.firstChild!.attrs.textDirection).toBe(
      direction === 'lrTb' ? null : direction,
    )
  },
)

it.each(['contents', 'window', 'fixed'] as const)(
  'Svelte context menu preserves every AutoFit mode: %s',
  async (mode) => {
    const editor = makeEditor([table()])
    editor.commands.setTextSelection(4)
    const view = render(editor, { sectionContentWidthPx: 500 })
    click(view.target, 'tableAutoFit')
    await settle()
    click(view.target, `autofit-${mode}`)
    expect(editor.state.doc.firstChild!.attrs.tblAutoFit).toBe(mode)
    expect(editor.state.doc.firstChild!.attrs.tblAutoFitEdited).toBe(true)
  },
)

it.each([
  [
    'insertLeft',
    [
      ['', 'A1', 'B1'],
      ['', 'A2', 'B2'],
    ],
  ],
  [
    'insertRight',
    [
      ['A1', '', 'B1'],
      ['A2', '', 'B2'],
    ],
  ],
] as const)(
  'Svelte context menu inserts the empty column on the named side of the caret column: %s',
  async (id, expected) => {
    const editor = makeEditor([table(), para('After')])
    editor.commands.setTextSelection(4)
    expect(editor.state.selection.$from.parent.textContent).toBe('A1')
    const before = editor.state.doc.toJSON()
    const view = render(editor)
    click(view.target, 'tableInsert')
    await settle()
    click(view.target, id)
    expect(rowTexts(editor)).toEqual(expected)
    editor.commands.undo()
    expect(editor.state.doc.toJSON()).toEqual(before)
  },
)

it.each(['contents', 'window', 'fixed'] as const)(
  'Svelte context menu AutoFit sets the column widths, saves w:tblLayout and w:tblW, and undoes: %s',
  async (mode) => {
    const editor = makeEditor([table()])
    editor.commands.setTextSelection(4)
    const before = editor.state.doc.toJSON()
    const view = render(editor, { sectionContentWidthPx: 500 })
    click(view.target, 'tableAutoFit')
    await settle()
    click(view.target, `autofit-${mode}`)
    const result = editor.state.doc.firstChild!
    const widths = columnWidths(editor)
    if (mode === 'contents') {
      expect(widths).toEqual([null, null, null, null])
      expect(result.attrs).toMatchObject({ widthPx: null, widthPct: null })
    } else if (mode === 'window') {
      expect(widths).toEqual([[100], [100], [100], [100]])
      expect(result.attrs).toMatchObject({ widthPx: null, widthPct: 100 })
    } else {
      expect(widths).toEqual([[100], [100], [100], [100]])
      expect(result.attrs).toMatchObject({ widthPx: 200, widthPct: null })
      expect(result.attrs.colWidthsPct).toEqual([50, 50])
    }
    const xml = await savedTableXml(editor)
    expect(xml).toContain(`<w:tblLayout w:type="${mode === 'fixed' ? 'fixed' : 'autofit'}"/>`)
    expect(xml).toContain(
      {
        contents: '<w:tblW w:w="0" w:type="auto"/>',
        window: '<w:tblW w:w="5000" w:type="pct"/>',
        fixed: '<w:tblW w:w="3000" w:type="dxa"/>',
      }[mode],
    )
    if (mode !== 'contents')
      expect(xml.match(/<w:gridCol w:w="\d+"\/>/g)).toEqual([
        '<w:gridCol w:w="1500"/>',
        '<w:gridCol w:w="1500"/>',
      ])
    const reopened = await parseDocx((await saveEditorDocx(editor)).bytes)
    expect(reopened.blocks.find((block) => block.type === 'table')?.table?.autoFit).toBe(mode)
    editor.commands.undo()
    expect(editor.state.doc.toJSON()).toEqual(before)
  },
)

it('Svelte context menu merges cells through the existing table command', async () => {
  const editor = makeEditor([table()])
  const cells: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docTableCell') cells.push(pos)
  })
  editor.view.dispatch(
    editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0], cells[1])),
  )
  const view = render(editor)
  click(view.target, 'mergeCells')
  expect(editor.state.doc.firstChild!.firstChild!.childCount).toBe(1)
})

it('Svelte context menu splits tables and distributes row and column sizes', async () => {
  const editor = makeEditor([table()])
  const cells: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docTableCell') cells.push(pos)
  })
  editor.commands.setTextSelection(cells[2] + 2)
  const split = render(editor)
  click(split.target, 'splitTable')
  expect(editor.state.doc.childCount).toBe(3)
  await split.dispose()
  editor.commands.undo()
  editor.commands.setTextSelection(4)
  const rows = editor.view.dom.querySelectorAll('tr')
  rows.forEach((row, i) =>
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({ height: 20 + i * 20 } as DOMRect),
  )
  const distribute = render(editor)
  click(distribute.target, 'tableDistribute')
  await settle()
  click(distribute.target, 'distributeRows')
  expect(editor.state.doc.firstChild!.child(0).attrs.heightTwips).toBe(450)
  expect(editor.state.doc.firstChild!.child(1).attrs.heightTwips).toBe(450)
  await distribute.dispose()
  const columns = render(editor)
  click(columns.target, 'tableDistribute')
  await settle()
  click(columns.target, 'distributeColumns')
  const firstRow = editor.state.doc.firstChild!.firstChild!
  expect(firstRow.child(0).attrs.colwidth).toEqual(firstRow.child(1).attrs.colwidth)
})

it('Svelte context menu keeps hover submenus open when the pointer enters a child', async () => {
  const editor = makeEditor([table()])
  editor.commands.setTextSelection(4)
  const view = render(editor)
  await settle()
  flushSync(() => item(view.target, 'tableInsert').dispatchEvent(new MouseEvent('mouseenter')))
  await settle()
  flushSync(() => item(view.target, 'insertBelow').dispatchEvent(new MouseEvent('mouseenter')))
  expect(item(view.target, 'insertBelow')).toBeDefined()
  click(view.target, 'insertBelow')
  expect(editor.state.doc.firstChild!.childCount).toBe(3)
})

it.each(['selection', 'permission', 'documentKey', 'dispose', 'cancel'] as const)(
  'Svelte context menu discards late clipboard work: %s',
  async (reason) => {
    const editor = makeEditor()
    let done!: (items: ClipboardItem[]) => void
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        read: () =>
          new Promise<ClipboardItem[]>((resolve) => {
            done = resolve
          }),
      },
    })
    const view = render(editor, { documentKey: 'a' })
    click(view.target, 'paste')
    flushSync(() => {
      if (reason === 'selection') editor.commands.setTextSelection(10)
      if (reason === 'permission') view.props.canEdit = false
      if (reason === 'documentKey') view.props.documentKey = 'b'
      if (reason === 'cancel') key(item(view.target, 'paste'), 'Escape')
    })
    if (reason === 'dispose') await view.dispose()
    done([
      {
        types: ['text/plain'],
        getType: async () => ({ text: async () => 'Late paste' }),
      } as unknown as ClipboardItem,
    ])
    await settle()
    await settle()
    expect(editor.state.doc.textContent).toBe('EVs market research')
  },
)

it('Svelte context menu starts a new session for each opening, even at the same spot', async () => {
  const editor = makeEditor()
  const view = render(editor, { menu: { x: 10, y: 10, seq: 1, pos: 2 } })
  for (const menu of [
    { x: 10, y: 10, seq: 2, pos: 2 },
    { x: 15, y: 15, seq: 3, pos: 10 },
  ]) {
    const oldButton = item(view.target, 'font')
    flushSync(() => {
      view.props.menu = menu
    })
    await settle()
    expect(item(view.target, 'font')).not.toBe(oldButton)
    flushSync(() => oldButton.click())
    expect(view.props.onFontDialog).not.toHaveBeenCalled()
  }
  click(view.target, 'font')
  expect(view.props.onFontDialog).toHaveBeenCalledOnce()
})

it.each(['outside', 'ribbon', 'blur', 'escape', 'dispose'] as const)(
  'Svelte context menu closes once and releases editor and window listeners: %s',
  async (reason) => {
    const editor = makeEditor()
    const off = vi.spyOn(editor, 'off')
    const view = render(editor)
    await settle()
    const old = item(view.target, 'font')
    const outside = document.body.appendChild(document.createElement('button'))
    if (reason === 'outside') {
      outside.focus()
      flushSync(() => outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    }
    // the ribbon prevents the pointerdown, so no mousedown follows
    if (reason === 'ribbon')
      flushSync(() => outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
    if (reason === 'blur') flushSync(() => window.dispatchEvent(new Event('blur')))
    if (reason === 'escape') key(document.activeElement!, 'Escape')
    await view.dispose()
    flushSync(() => old.click())
    key(document.body, 'Escape')
    flushSync(() => window.dispatchEvent(new Event('blur')))
    expect(view.close).toHaveBeenCalledTimes(reason === 'dispose' ? 0 : 1)
    expect(view.props.onFontDialog).not.toHaveBeenCalled()
    expect(off).toHaveBeenCalledWith('transaction', expect.any(Function))
    if (reason === 'outside') expect(document.activeElement).toBe(outside)
  },
)

it('Svelte context menu mirrors submenu keyboard arrows in RTL and closes one level at a time', async () => {
  const editor = makeEditor([table()])
  editor.commands.setTextSelection(4)
  const view = render(editor)
  flushSync(() => {
    view.props.lang = 'ar'
  })
  item(view.target, 'tableInsert').focus()
  key(document.activeElement!, 'ArrowLeft')
  await settle()
  expect(document.activeElement).toBe(item(view.target, 'insertAbove'))
  key(document.activeElement!, 'ArrowDown')
  expect(document.activeElement).toBe(item(view.target, 'insertBelow'))
  key(document.activeElement!, 'ArrowRight')
  expect(document.activeElement).toBe(item(view.target, 'tableInsert'))
  key(document.activeElement!, 'Enter')
  await settle()
  key(document.activeElement!, 'Escape')
  expect(view.close).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(item(view.target, 'tableInsert'))
  key(document.activeElement!, 'Escape')
  expect(view.close).toHaveBeenCalledOnce()
})
const para = (text: string): JSONContent => ({
  type: 'docParagraph',
  content: text ? [{ type: 'text', text }] : [],
})
const cell = (text: string): JSONContent => ({
  type: 'docTableCell',
  attrs: { colwidth: [100] },
  content: [para(text)],
})
const table = (): JSONContent => ({
  type: 'docTable',
  content: [
    { type: 'docTableRow', content: [cell('A1'), cell('B1')] },
    { type: 'docTableRow', content: [cell('A2'), cell('B2')] },
  ],
})
function rowTexts(editor: Editor) {
  const rows: string[][] = []
  editor.state.doc.firstChild!.forEach((row) => {
    const cells: string[] = []
    row.forEach((cell) => cells.push(cell.textContent))
    rows.push(cells)
  })
  return rows
}
function columnWidths(editor: Editor) {
  const widths: unknown[] = []
  editor.state.doc.firstChild!.descendants((node) => {
    if (node.type.name === 'docTableCell') widths.push(node.attrs.colwidth)
  })
  return widths
}
/** the first table of the editor saved the way the app saves it */
async function savedTableXml(editor: Editor) {
  const [table] = (await saveEditorDocx(editor)).tables
  if (!table) throw new Error('No saved table')
  return table
}
function makeEditor(content: JSONContent[] = [para('EVs market research')]) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: { type: 'doc', content },
  })
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
function render(editor: Editor, extra: Partial<EditorContextMenuProps> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const close = vi.fn()
  const ai = vi.fn()
  const props = createComponentProps({
    editor,
    menu: { x: 20, y: 20 },
    lang: 'en',
    onClose: close,
    onFontDialog: vi.fn(),
    onParagraphDialog: vi.fn(),
    onLink: vi.fn(),
    onNewComment: vi.fn(),
    onViewImage: vi.fn(),
    onSaveImageAs: vi.fn(),
    onRemoveBackground: vi.fn(),
    onEditPicture: vi.fn(),
    onAiPreset: ai,
    ...extra,
  } as EditorContextMenuProps & { lang: Lang })
  const instance = flushSync(() => mount(ContextMenu, { target, props }))
  let mounted = true
  const dispose = async () => {
    if (!mounted) return
    mounted = false
    await unmount(instance)
    target.remove()
  }
  cleanups.push(dispose)
  return { target, props, close, ai, dispose }
}
function item(target: HTMLElement, id: string) {
  const result = target.querySelector<HTMLButtonElement>(`[data-menu-id="${id}"]`)
  if (!result) throw new Error(`Missing context-menu item ${id}`)
  return result
}
function click(target: HTMLElement, id: string) {
  flushSync(() => item(target, id).click())
}
function key(target: Element, key: string, extra: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra })
  flushSync(() => target.dispatchEvent(event))
  return event
}
async function settle() {
  await Promise.resolve()
  await Promise.resolve()
  flushSync()
}

it('Svelte context menu retains the complete text and AI command catalogue', async () => {
  const editor = makeEditor()
  editor.commands.setTextSelection({ from: 1, to: 4 })
  const view = render(editor)
  expect(
    [...view.target.querySelectorAll('[data-menu-id]')].map((node) =>
      node.getAttribute('data-menu-id'),
    ),
  ).toEqual([
    'cut',
    'copy',
    'paste',
    'pasteText',
    'font',
    'paragraph',
    'synonyms',
    'translate',
    'link',
    'comment',
  ])
  await vi.dynamicImportSettled()
  await vi.waitFor(() =>
    expect(view.target.querySelectorAll('.gladoffice-ai-mark')).toHaveLength(2),
  )
  click(view.target, 'translate')
  await settle()
  expect(view.target.querySelectorAll('.ctx-submenu [data-menu-id]')).toHaveLength(21)
  click(view.target, 'translate-fr')
  expect(view.ai).toHaveBeenCalledExactlyOnceWith('docs.translate-replace:fr')
  expect(await presetPrompt(view.ai.mock.calls[0][0], 'EVs')).toBe(
    translate('en', 'appTranslateSelectionPrompt', {
      lang: translate('en', 'appLangFrench'),
      text: 'EVs',
    }),
  )
  expect(view.close).toHaveBeenCalledOnce()
})

it('Svelte context menu hides unavailable AI commands and their separator', async () => {
  const editor = makeEditor()
  editor.commands.setTextSelection({ from: 1, to: 4 })
  const selection = editor.state.selection
  const view = render(editor, { aiAvailable: false })
  const ids = () =>
    [...view.target.querySelectorAll('[data-menu-id]')].map((node) =>
      node.getAttribute('data-menu-id'),
    )
  const withoutAi = ['cut', 'copy', 'paste', 'pasteText', 'font', 'paragraph', 'link', 'comment']
  expect(ids()).toEqual(withoutAi)
  expect(view.target.querySelector('.gladoffice-ai')).toBeNull()
  const separators = view.target.querySelectorAll('[role="separator"]').length
  flushSync(() => {
    view.props.aiAvailable = true
  })
  expect(ids()).toEqual([...withoutAi.slice(0, 6), 'synonyms', 'translate', 'link', 'comment'])
  expect(view.target.querySelectorAll('[role="separator"]')).toHaveLength(separators + 1)
  expect(editor.state.selection.eq(selection)).toBe(true)
  click(view.target, 'synonyms')
  expect(view.ai).toHaveBeenCalledExactlyOnceWith('docs.synonyms')
  expect(await presetPrompt(view.ai.mock.calls[0][0], 'EVs')).toBe(
    translate('en', 'appSynonymsPrompt', { text: 'EVs' }),
  )
  await settle()
})

it.each([
  ['synonyms', 'before-render'],
  ['translate-fr', 'before-render'],
  ['synonyms', 'retained-node'],
  ['translate-fr', 'retained-node'],
] as const)(
  'Svelte context menu rejects retained AI actions after capability revocation: %s %s',
  async (id, timing) => {
    const editor = makeEditor()
    editor.commands.setTextSelection({ from: 1, to: 4 })
    const before = editor.state
    const view = render(editor, { aiAvailable: true })
    if (id.startsWith('translate-')) {
      click(view.target, 'translate')
      await settle()
    }
    const action = item(view.target, id)
    expect(action.disabled).toBe(false)
    view.props.aiAvailable = false
    if (timing === 'retained-node') {
      flushSync()
      expect(action.isConnected).toBe(false)
      // A retained delegated event must still be guarded if its old node is reused.
      view.target.querySelector('[role="menu"]')!.appendChild(action)
    }
    action.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
    expect(view.ai).not.toHaveBeenCalled()
    expect(view.close).not.toHaveBeenCalled()
    expect(editor.state.doc).toBe(before.doc)
    expect(editor.state.selection.eq(before.selection)).toBe(true)
  },
)

it.each(['synonyms', 'translate-fr'])(
  'Svelte context menu rechecks AI capability after the host closes it: %s',
  async (id) => {
    const editor = makeEditor()
    editor.commands.setTextSelection({ from: 1, to: 4 })
    const onClose = vi.fn(() => {
      view.props.aiAvailable = false
    })
    const view = render(editor, { aiAvailable: true, onClose })
    if (id.startsWith('translate-')) {
      click(view.target, 'translate')
      await settle()
    }
    click(view.target, id)
    expect(onClose).toHaveBeenCalledOnce()
    expect(view.ai).not.toHaveBeenCalled()
    expect(editor.state.doc.textContent).toBe('EVs market research')
  },
)

it('Svelte context menu preserves keyboard focus when AI capability is revoked', async () => {
  const editor = makeEditor()
  editor.commands.setTextSelection({ from: 1, to: 4 })
  const view = render(editor, { aiAvailable: true })
  await settle()
  item(view.target, 'translate').focus()
  key(document.activeElement!, 'ArrowRight')
  await settle()
  expect(document.activeElement?.getAttribute('data-menu-id')).toMatch(/^translate-/)
  flushSync(() => {
    view.props.aiAvailable = false
  })
  await settle()
  expect(view.target.querySelector('.ctx-submenu')).toBeNull()
  expect(document.activeElement).toBe(item(view.target, 'cut'))
  key(document.activeElement!, 'Escape')
  expect(view.close).toHaveBeenCalledOnce()
  expect(editor.state.doc.textContent).toBe('EVs market research')
})

it.each(['readOnly', 'permission'] as const)(
  'Svelte context menu retains safe actions in read-only documents: %s',
  (reason) => {
    const editor = makeEditor()
    editor.commands.setTextSelection({ from: 1, to: 4 })
    const view = render(editor)
    flushSync(() => {
      if (reason === 'readOnly') editor.setEditable(false)
      else view.props.canEdit = false
    })
    for (const id of ['cut', 'paste', 'pasteText', 'font', 'paragraph', 'link', 'comment'])
      expect(item(view.target, id).disabled).toBe(true)
    expect(item(view.target, 'copy').disabled).toBe(false)
  },
)

it.each(['selection', 'document', 'editor', 'documentKey', 'subeditor', 'destroyed'] as const)(
  'Svelte context menu rejects stale targets and late permission changes: %s',
  (reason) => {
    const editor = makeEditor()
    editor.commands.setTextSelection({ from: 1, to: 4 })
    const comment = vi.fn()
    const view = render(editor, { documentKey: 'first', onNewComment: comment })
    flushSync(() => {
      if (reason === 'selection') editor.commands.setTextSelection(10)
      if (reason === 'document') editor.commands.insertContentAt(1, 'Changed ')
      if (reason === 'editor') view.props.editor = makeEditor()
      if (reason === 'documentKey') view.props.documentKey = 'second'
      if (reason === 'subeditor') setActiveSubEditor(makeEditor())
      if (reason === 'destroyed') editor.destroy()
    })
    click(view.target, 'comment')
    expect(comment).not.toHaveBeenCalled()
  },
)

it('Svelte context menu supports keyboard, touch and viewport placement', async () => {
  const editor = makeEditor()
  const view = render(editor, { menu: { x: 20, y: 20, keyboard: true } })
  await settle()
  expect(document.activeElement).toBe(item(view.target, 'paste'))
  key(document.activeElement!, 'End')
  expect(document.activeElement).toBe(item(view.target, 'comment'))
  key(document.activeElement!, 'Home')
  expect(document.activeElement).toBe(item(view.target, 'paste'))
  key(document.activeElement!, 'f')
  expect(document.activeElement).toBe(item(view.target, 'font'))
  key(document.activeElement!, 'Escape', { isComposing: true })
  expect(view.close).not.toHaveBeenCalled()
  key(document.activeElement!, 'Escape')
  expect(view.close).toHaveBeenCalledOnce()
  expect(document.activeElement).toBe(editor.view.dom)
})

it('Svelte context menu opened with the mouse focuses no entry until an arrow key', async () => {
  const editor = makeEditor()
  const view = render(editor, { menu: { x: 20, y: 20 } })
  await settle()
  const menu = view.target.querySelector('.ctx-menu')
  expect(document.activeElement).toBe(menu)
  key(menu!, 'ArrowDown')
  expect(document.activeElement).toBe(item(view.target, 'paste'))
  ;(menu as HTMLElement).focus()
  key(menu!, 'ArrowUp')
  expect(document.activeElement).toBe(item(view.target, 'comment'))
  key(document.activeElement!, 'Escape')
  expect(view.close).toHaveBeenCalledOnce()
})

it('Svelte context menu reclamps measured growth and submenus and releases observers', async () => {
  const observers: { callback: () => void; targets: Set<Element>; disconnected: boolean }[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      entry: (typeof observers)[number]
      constructor(callback: () => void) {
        this.entry = { callback, targets: new Set(), disconnected: false }
        observers.push(this.entry)
      }
      observe(element: Element) {
        this.entry.targets.add(element)
      }
      disconnect() {
        this.entry.disconnected = true
      }
    },
  )
  vi.stubGlobal('innerWidth', 320)
  vi.stubGlobal('innerHeight', 568)
  const editor = makeEditor([table()])
  editor.commands.setTextSelection(4)
  const before = editor.state.doc
  const view = render(editor, { menu: { x: 1000, y: 400 } })
  const root = view.target.querySelector<HTMLElement>('.ctx-menu')!
  let rootWidth = 240
  const rootRect = () =>
    new DOMRect(
      parseFloat(root.style.left),
      parseFloat(root.style.top),
      Math.min(rootWidth, window.innerWidth - 16),
      200,
    )
  // the shared placement (packages/ui/src/menu-position.ts) reads offset sizes
  const sized = (element: HTMLElement, box: () => DOMRect) => {
    Object.defineProperty(element, 'offsetWidth', { get: () => box().width })
    Object.defineProperty(element, 'offsetHeight', { get: () => box().height })
  }
  sized(root, rootRect)
  flushSync(() => window.dispatchEvent(new Event('resize')))
  await settle()
  expect(parseFloat(root.style.left)).toBe(72)
  const focused = document.activeElement
  const resize = (element: Element) =>
    flushSync(() => {
      for (const observer of observers)
        if (!observer.disconnected && observer.targets.has(element)) observer.callback()
    })
  rootWidth = 252.28
  resize(root)
  expect(parseFloat(root.style.left)).toBeCloseTo(59.72)
  expect(document.activeElement).toBe(focused)
  rootWidth = 240
  resize(root)
  expect(parseFloat(root.style.left)).toBe(72)
  vi.stubGlobal('innerWidth', 200)
  vi.stubGlobal('innerHeight', 260)
  window.dispatchEvent(new Event('resize'))
  await settle()
  expect(parseFloat(root.style.left)).toBe(8)
  expect(parseFloat(root.style.top)).toBe(52)
  vi.stubGlobal('innerWidth', 320)
  vi.stubGlobal('innerHeight', 568)
  window.dispatchEvent(new Event('resize'))
  await settle()
  const trigger = item(view.target, 'tableInsert')
  vi.spyOn(trigger, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(rootRect().right - 20, 160, 20, 28),
  )
  click(view.target, 'tableInsert')
  const child = view.target.querySelector<HTMLElement>('.ctx-submenu')!
  let childWidth = 150
  sized(child, () => new DOMRect(0, 0, childWidth, 120))
  resize(child)
  await settle()
  const childLeft = parseFloat(child.style.left)
  expect(childLeft + childWidth).toBeLessThanOrEqual(312)
  childWidth = 290
  resize(child)
  expect(parseFloat(child.style.left) + childWidth).toBeLessThanOrEqual(312)
  expect(parseFloat(child.style.left)).not.toBe(childLeft)
  childWidth = 120
  resize(child)
  expect(parseFloat(child.style.left) + childWidth).toBeLessThanOrEqual(312)
  await view.dispose()
  const menuObservers = observers.filter(
    (observer) => observer.targets.has(root) || observer.targets.has(child),
  )
  expect(menuObservers.length).toBeGreaterThan(0)
  expect(menuObservers.every((observer) => observer.disconnected)).toBe(true)
  const disposedLeft = root.style.left
  rootWidth = 280
  flushSync(() => menuObservers.forEach((observer) => observer.callback()))
  expect(root.style.left).toBe(disposedLeft)
  expect(editor.state.doc).toBe(before)
})

it('Svelte context menu preserves focused entries in all 21 languages', async () => {
  const editor = makeEditor([table()])
  editor.commands.setTextSelection(4)
  const view = render(editor)
  click(view.target, 'tableAlign')
  await settle()
  const focused = item(view.target, 'align-center-right')
  focused.focus()
  const selection = editor.state.selection
  for (const lang of LANGS) {
    flushSync(() => {
      view.props.lang = lang
    })
    expect(item(view.target, 'align-center-right')).toBe(focused)
    expect(document.activeElement).toBe(focused)
    expect(focused.querySelector('.ctx-label')?.textContent).toBe(
      translate(lang, 'ribbonAlignMiddleRight'),
    )
    expect(editor.state.selection.eq(selection)).toBe(true)
  }
})

it('Svelte context menu preserves list callbacks and all nine levels', async () => {
  const editor = makeEditor([
    {
      type: 'docListItem',
      attrs: { kind: 'ordered', numId: '1', ilvl: 2 },
      content: [{ type: 'text', text: 'List item' }],
    },
  ])
  const callbacks = {
    onRestartNumbering: vi.fn(),
    onContinueNumbering: vi.fn(),
    onSetNumberingValue: vi.fn(),
    onAdjustListIndents: vi.fn(),
    onChangeListLevel: vi.fn(),
  }
  for (const [id, callback] of [
    ['restartNumbering', callbacks.onRestartNumbering],
    ['continueNumbering', callbacks.onContinueNumbering],
    ['numberingValue', callbacks.onSetNumberingValue],
    ['listIndents', callbacks.onAdjustListIndents],
  ] as const) {
    const view = render(editor, callbacks)
    click(view.target, id)
    expect(callback).toHaveBeenCalledOnce()
    await view.dispose()
  }
  for (let level = 0; level < 9; level++) {
    const view = render(editor, callbacks)
    click(view.target, 'listLevel')
    await settle()
    expect(item(view.target, 'listLevel-2').getAttribute('aria-current')).toBe('true')
    click(view.target, `listLevel-${level}`)
    expect(callbacks.onChangeListLevel).toHaveBeenLastCalledWith(level)
    await view.dispose()
  }
  const blocked = render(editor, { ...callbacks, canEdit: false })
  for (const id of [
    'restartNumbering',
    'continueNumbering',
    'numberingValue',
    'listIndents',
    'listLevel',
  ])
    expect(item(blocked.target, id).disabled).toBe(true)
})

it.each([null, 'square-left', 'square-right', 'topBottom', 'behind', 'front'])(
  'Svelte context menu preserves wrapping and undo: %s',
  async (wrap) => {
    const editor = makeEditor([
      {
        type: 'docProtected',
        attrs: {
          blockType: 'image',
          imageDataUrl: 'data:image/png;base64,AAAA',
          imageWrap: wrap === null ? 'front' : null,
        },
      },
      para('After'),
    ])
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
    const before = editor.state.doc.toJSON()
    const view = render(editor)
    click(view.target, 'wrap')
    await settle()
    const index = [null, 'square-left', 'square-right', 'topBottom', 'behind', 'front'].indexOf(
      wrap,
    )
    click(view.target, `wrap-${index}`)
    expect(editor.state.doc.firstChild!.attrs.imageWrap).toBe(wrap)
    editor.commands.undo()
    expect(editor.state.doc.toJSON()).toEqual(before)
  },
)

it.each(['bringToFront', 'bringForward', 'sendBackward', 'sendToBack'])(
  'Svelte context menu preserves stacking actions: %s',
  async (action) => {
    const editor = makeEditor([
      {
        type: 'docProtected',
        attrs: { blockType: 'image', imageDataUrl: 'data:image/png;base64,AAAA' },
      },
      para('After'),
    ])
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
    const view = render(editor)
    click(view.target, 'arrange')
    await settle()
    click(view.target, action)
    expect(editor.state.doc.firstChild!.attrs.imageWrap).toBe('front')
    expect(editor.state.doc.firstChild!.attrs.imageZOrder).not.toBeNull()
  },
)

it('Svelte context menu preserves safe link access while blocking edits and unsafe protocols', async () => {
  const editor = makeEditor([
    {
      type: 'docParagraph',
      content: [
        {
          type: 'text',
          text: 'Link',
          marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
        },
      ],
    },
  ])
  const callback = vi.fn()
  const unsafe = render(editor, { menu: { x: 0, y: 0, pos: 2 }, onOpenLink: callback })
  expect(item(unsafe.target, 'openLink').disabled).toBe(true)
  await unsafe.dispose()
  const toc = render(editor, {
    canEdit: false,
    menu: { x: 0, y: 0, link: { href: '#_Toc1', toc: true } },
    onOpenLink: callback,
  })
  expect(item(toc.target, 'editLink').disabled).toBe(true)
  expect(item(toc.target, 'removeLink').disabled).toBe(true)
  click(toc.target, 'openLink')
  expect(callback).toHaveBeenCalledExactlyOnceWith('#_Toc1')
})

it('Svelte context menu preserves read-only field-code display while guarding update and edit', () => {
  const editor = makeEditor([
    {
      type: 'docParagraph',
      content: [
        { type: 'text', text: '1', marks: [{ type: 'instrField', attrs: { instr: 'PAGE' } }] },
      ],
    },
  ])
  const view = render(editor, {
    canEdit: false,
    menu: { x: 0, y: 0, pos: 1 },
    onUpdateFields: vi.fn(),
    onEditField: vi.fn(),
  })
  expect(item(view.target, 'editField').disabled).toBe(true)
  expect(item(view.target, 'updateField').disabled).toBe(true)
  click(view.target, 'toggleField')
  expect(editor.view.dom.querySelector('.doc-field-code')?.textContent).toBe('{ PAGE }')
})

it.each(['copy', 'cut'] as const)(
  'Svelte context menu preserves image clipboard bytes and metadata before cut: %s',
  async (action) => {
    const image = {
      type: 'docProtected',
      attrs: {
        blockType: 'image',
        imageDataUrl: 'data:image/png;base64,AAAA',
        imageWidthPx: 200,
        imageHeightPx: 100,
        imageWrap: 'square-left',
      },
    }
    const editor = makeEditor([image, para('After')])
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
    let finish!: (ok: boolean) => void
    const write = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve
        }),
    )
    cleanups.push(bindDocsHost(editor, { copyImageToClipboard: write }))
    const exec = vi.fn((kind: string) => {
      editor.view.dom.dispatchEvent(new Event(kind, { bubbles: true, cancelable: true }))
      return true
    })
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true })
    const view = render(editor, { menu: { x: 5, y: 5, imageSrc: image.attrs.imageDataUrl } })
    click(view.target, action)
    expect(exec).toHaveBeenCalledWith(action)
    expect(write).toHaveBeenCalledWith(
      image.attrs.imageDataUrl,
      expect.stringContaining('&quot;imageWidthPx&quot;:200,&quot;imageHeightPx&quot;:100'),
    )
    expect(editor.state.doc.firstChild!.type.name).toBe('docProtected')
    finish(true)
    await settle()
    expect(editor.state.doc.firstChild!.type.name).toBe(
      action === 'cut' ? 'docParagraph' : 'docProtected',
    )
  },
)
