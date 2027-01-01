// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection, type Command } from '@tiptap/pm/state'
import { deleteColumn, deleteTable } from '@tiptap/pm/tables'
import type { Lang, Params } from '@gladoffice/i18n'
import type { TextboxDisplay } from '@gladoffice/docx-engine'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { wordRangeAtCaret } from '@gladoffice/docs-core/editor/comments'
import {
  bringForward,
  bringToFront,
  sendBackward,
  sendToBack,
  setFloatingWrap,
  shapeWrapOf,
} from '@gladoffice/docs-core/editor/floating-z-order'
import { mergeCells } from '@gladoffice/docs-core/editor/merged-cells'
import { selectedPicture } from '@gladoffice/docs-core/editor/run-picture'
import { setTableAutoFit } from '@gladoffice/docs-core/editor/table-properties'
import { distributeSelectedColumns } from '@gladoffice/docs-core/editor/table-sizing'
import {
  deleteRow,
  distributeRowsEvenly,
  inTableOrSelected,
  insertRowsOrColumns,
  selectTablePart,
  setCellAlignment,
  setCellTextDirection,
  splitTableAtSelection,
  type CellHAlign,
  type CellVAlign,
  type CellTextDirection,
  type TableSelectKind,
} from '@gladoffice/docs-core/editor/table-ops'
import { linkRangeAt, linkTarget, removeLink } from '@gladoffice/docs-core/editor/link-actions'
import { isBoxInText, isEditableRunPicture } from '@gladoffice/docs-core/editor/run-picture'
import { fieldRangeAt, toggleFieldCodes } from '@gladoffice/docs-core/editor/field-codes'
import { TRANSLATE_LANGS, appLangKey } from '@gladoffice/docs-core/ai/translate-langs'
import { WRAP_OPTIONS } from './wrap-options'
import {
  addToDictionary,
  replaceSpelling,
  spellLanguages,
  systemChecksSpelling,
  toggleSpellLanguage,
  type SpellTarget,
} from './desktop-spelling'
import type { ContextMenuState, EditorContextMenuProps } from './context-menu-props'

export interface ContextMenuItem {
  id: string
  label: string
  shortcut?: string
  disabled?: boolean
  separator?: boolean
  strong?: boolean
  ai?: boolean
  requiresAi?: boolean
  checked?: boolean
  current?: boolean
  indent?: number
  children?: ContextMenuItem[]
  edit?: boolean
  run?: () => void | Promise<unknown>
  paste?: 'default' | 'text'
  /** acts on the editor that holds the clicked word and checks it itself (desktop spelling) */
  spelling?: boolean
}
const CELL_ALIGN: Array<[CellVAlign, CellHAlign, StringKey]> = [
  ['top', 'left', 'ribbonAlignTopLeft'],
  ['top', 'center', 'ribbonAlignTopCenter'],
  ['top', 'right', 'ribbonAlignTopRight'],
  ['center', 'left', 'ribbonAlignMiddleLeft'],
  ['center', 'center', 'ribbonAlignMiddleCenter'],
  ['center', 'right', 'ribbonAlignMiddleRight'],
  ['bottom', 'left', 'ribbonAlignBottomLeft'],
  ['bottom', 'center', 'ribbonAlignBottomCenter'],
  ['bottom', 'right', 'ribbonAlignBottomRight'],
]
const TEXT_DIRECTIONS: Array<[CellTextDirection, StringKey]> = [
  ['lrTb', 'ribbonTextDirectionHorizontal'],
  ['tbRl', 'ribbonTextDirectionRotate90'],
  ['btLr', 'ribbonTextDirectionRotate270'],
]
export function contextMenuClaim(menu: ContextMenuState): string {
  return menu.seq !== undefined
    ? `open:${menu.seq}`
    : JSON.stringify([menu.x, menu.y, menu.pos, menu.imageSrc, menu.link])
}
function enterFirstTableCell(editor: Editor) {
  const selection = editor.state.selection
  if (selection instanceof NodeSelection && selection.node.type.name === 'docTable') {
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.near(editor.state.doc.resolve(selection.from + 1)),
      ),
    )
  }
}
/** Spelling Language, when the checker has any to offer. */
function spellLanguageItem(lang: Lang): ContextMenuItem[] {
  const languages = spellLanguages()
  if (!languages?.available.length) return []
  const names = new Intl.DisplayNames([lang], { type: 'language', fallback: 'code' })
  return [
    {
      id: 'spellLanguage',
      label: translate(lang, 'appSpellLanguage'),
      spelling: true,
      children: languages.available.map((code) => ({
        id: `spellLanguage-${code}`,
        label: `${languages.active.includes(code) ? '✓ ' : ''}${names.of(code) ?? code}`,
        checked: languages.active.includes(code),
        spelling: true,
        run: () => toggleSpellLanguage(code),
      })),
    },
  ]
}
/** desktop-electron.md, Spelling in the documents editor */
function spellingItems(target: SpellTarget, lang: Lang): ContextMenuItem[] {
  const suggestions = target.suggestions.map((to, at) => ({
    id: `spellSuggestion${at}`,
    label: to,
    strong: true,
    spelling: true,
    run: () => replaceSpelling(target, to),
  }))
  return [
    ...(suggestions.length
      ? suggestions
      : [{ id: 'spellNone', label: translate(lang, 'appSpellNoSuggestions'), disabled: true }]),
    {
      id: 'spellAdd',
      label: translate(lang, 'appSpellAddToDictionary'),
      spelling: true,
      run: () => addToDictionary(target.word),
    },
    ...spellLanguageItem(lang),
    { id: 'separator-spelling', label: '', separator: true },
  ]
}
/** the selected picture is an SVG picture (docs-insert-ui.md, SVG pictures) */
function selectedSvgPicture(editor: Editor): boolean {
  const { selection } = editor.state
  return (
    selection instanceof NodeSelection &&
    selection.node.type.name === 'docProtected' &&
    !!selection.node.attrs.imageSvg
  )
}
// a VML picture in a line of text keeps its drawing as read, so the picture editors cannot
// change it (docs-picture-tab-ui.md)
function selectedReadOnlyRunPicture(editor: Editor): boolean {
  const { selection } = editor.state
  return (
    selection instanceof NodeSelection &&
    selection.node.type.name === 'docInlineImage' &&
    !isBoxInText(selection.node) &&
    !isEditableRunPicture(selection.node)
  )
}
export function contextMenuItems(
  props: EditorContextMenuProps,
  lang: Lang,
  writable: boolean,
): ContextMenuItem[] {
  const { editor, menu } = props
  if (editor.isDestroyed) return []
  const t = (key: StringKey, params?: Params) => translate(lang, key, params)
  const item = (
    id: string,
    key: StringKey,
    extra: Partial<ContextMenuItem> = {},
  ): ContextMenuItem => ({ id, label: t(key), ...extra })
  const edit = (id: string, key: StringKey, extra: Partial<ContextMenuItem> = {}) =>
    item(id, key, { ...extra, edit: true, disabled: !writable || !!extra.disabled })
  const separator = (id: string): ContextMenuItem => ({
    id: `separator-${id}`,
    label: '',
    separator: true,
  })
  const runTable = (command: Command) => {
    editor.view.focus()
    enterFirstTableCell(editor)
    command(editor.state, editor.view.dispatch)
  }
  const items: ContextMenuItem[] = menu.spell ? spellingItems(menu.spell, lang) : []
  if (menu.imageSrc)
    items.push(
      item('viewImage', 'appViewImage', { run: () => props.onViewImage(menu.imageSrc!) }),
      item('saveImage', 'appSaveImageAs', { run: () => props.onSaveImageAs(menu.imageSrc!) }),
      ...(selectedReadOnlyRunPicture(editor)
        ? []
        : [
            edit('removeBackground', 'ribbonRemoveBg', { run: props.onRemoveBackground }),
            edit('editPicture', 'ribbonEditPicture', { run: props.onEditPicture }),
            ...(props.onEditPictureInTab
              ? [
                  edit('editPictureInTab', 'ribbonEditPictureInTab', {
                    run: props.onEditPictureInTab,
                  }),
                ]
              : []),
            ...(props.onEditSvgInTab && selectedSvgPicture(editor)
              ? [edit('editSvgInTab', 'ribbonEditInSvgVector', { run: props.onEditSvgInTab })]
              : []),
          ]),
      separator('image'),
    )
  const { from, to } = editor.state.selection
  const hasSelection = from !== to
  const clipboard = (action: 'cut' | 'copy') => {
    editor.view.focus()
    editor.view.dom.ownerDocument.execCommand(action)
  }
  items.push(
    edit('cut', 'appCut', { shortcut: '⌘X', disabled: !hasSelection, run: () => clipboard('cut') }),
    item('copy', 'appCopy', {
      shortcut: '⌘C',
      disabled: !hasSelection,
      run: () => clipboard('copy'),
    }),
    edit('paste', 'appPaste', { shortcut: '⌘V', paste: 'default' }),
    edit('pasteText', 'appPastePlain', { paste: 'text' }),
    separator('clipboard'),
    edit('font', 'appFontMenu', { shortcut: '⌘D', run: props.onFontDialog }),
    edit('paragraph', 'appParagraphMenu', { shortcut: '⌥⌘M', run: props.onParagraphDialog }),
  )
  if (inTableOrSelected(editor.state)) {
    // the commands know the outer table alone, which is not the one under the pointer
    const disabled = menu.nestedTable !== undefined
    const tableAction = (id: string, key: StringKey, command: Command) =>
      edit(id, key, { disabled, run: () => runTable(command) })
    const add = (where: 'above' | 'below' | 'left' | 'right') =>
      insertRowsOrColumns(1, where, props.sectionContentWidthPx ?? 624)
    const insert: ContextMenuItem[] = [
      tableAction('insertAbove', 'ribbonInsertAbove', add('above')),
      tableAction('insertBelow', 'ribbonInsertBelow', add('below')),
      tableAction('insertLeft', 'ribbonInsertLeft', add('left')),
      tableAction('insertRight', 'ribbonInsertRight', add('right')),
    ]
    const deletion: ContextMenuItem[] = [
      tableAction('deleteRow', 'ribbonDeleteRow', deleteRow),
      tableAction('deleteColumn', 'ribbonDeleteColumn', deleteColumn),
      menu.nestedTable === undefined
        ? edit('deleteTable', 'ribbonDeleteTable', { run: () => runTable(deleteTable) })
        : edit('deleteTable', 'ribbonDeleteTable', {
            disabled: menu.nestedTable < 0,
            run: () => {
              const at = menu.nestedTable!
              editor.view.dispatch(editor.state.tr.delete(at, at + 1))
            },
          }),
    ]
    if (props.onTableDialog) {
      insert.push(
        edit('insertCells', 'ribbonInsertCells', {
          disabled,
          run: () => props.onTableDialog?.('insertCells'),
        }),
      )
      deletion.push(
        edit('deleteCells', 'ribbonDeleteCells', {
          disabled,
          run: () => props.onTableDialog?.('deleteCells'),
        }),
      )
    }
    items.push(
      separator('table'),
      edit('tableInsert', 'ribbonInsert', { children: insert }),
      edit('tableDelete', 'ribbonTableDeleteMenu', { children: deletion }),
      item('tableSelect', 'ribbonSelect', {
        children: (
          [
            ['row', 'ribbonSelectRow'],
            ['column', 'ribbonSelectColumn'],
            ['table', 'ribbonSelectTable'],
            ['cell', 'ribbonSelectCell'],
          ] as Array<[TableSelectKind, StringKey]>
        ).map(([kind, key]) =>
          item(`select-${kind}`, key, { run: () => runTable(selectTablePart(kind)) }),
        ),
      }),
      edit('mergeCells', 'ribbonMergeCells', {
        disabled: disabled || !mergeCells(editor.state),
        run: () => runTable(mergeCells),
      }),
      edit('splitCells', 'ribbonSplitCellsDialog', {
        disabled,
        run: () => {
          enterFirstTableCell(editor)
          props.onTableDialog?.('splitCells')
        },
      }),
      edit('splitTable', 'ribbonSplitTable', {
        disabled: disabled || !splitTableAtSelection()(editor.state),
        run: () => runTable(splitTableAtSelection()),
      }),
      edit('tableDistribute', 'ribbonDistribute', {
        children: [
          edit('distributeRows', 'ribbonDistributeRows', {
            disabled,
            run: () => {
              enterFirstTableCell(editor)
              distributeRowsEvenly(editor.view)
            },
          }),
          tableAction(
            'distributeColumns',
            'ribbonDistributeColumns',
            distributeSelectedColumns(props.sectionContentWidthPx ?? 624),
          ),
        ],
      }),
      edit('tableAlign', 'ribbonCellAlignment', {
        children: CELL_ALIGN.map(([v, h, key]) =>
          tableAction(
            `align-${v}-${h}`,
            key,
            setCellAlignment(v, h, editor.storage.listNumbering?.styles),
          ),
        ),
      }),
      edit('tableTextDir', 'ribbonTextDirection', {
        children: TEXT_DIRECTIONS.map(([dir, key]) =>
          tableAction(`direction-${dir}`, key, setCellTextDirection(dir)),
        ),
      }),
      edit('tableAutoFit', 'ribbonAutoFit', {
        children: (
          [
            ['contents', 'ribbonAutoFitContents'],
            ['window', 'ribbonAutoFitWindow'],
            ['fixed', 'ribbonFixedColumnWidth'],
          ] as const
        ).map(([mode, key]) =>
          tableAction(
            `autofit-${mode}`,
            key,
            setTableAutoFit(mode, props.sectionContentWidthPx ?? 624),
          ),
        ),
      }),
    )
    if (props.onTableDialog)
      items.push(
        edit('tableProperties', 'ribbonTableProperties', {
          disabled,
          run: () => {
            enterFirstTableCell(editor)
            props.onTableDialog?.('properties')
          },
        }),
      )
  }
  const clickPos = menu.pos ?? from
  const field = fieldRangeAt(editor.state, clickPos)
  if ((field || editor.isActive('instrField')) && props.onUpdateFields) {
    items.push(
      separator('field'),
      edit('updateField', 'appUpdateField', { shortcut: 'F9', run: props.onUpdateFields }),
    )
    if (field)
      items.push(
        item('toggleField', 'appToggleFieldCodes', {
          run: () => toggleFieldCodes(editor.view, field),
        }),
        edit('editField', 'appEditField', {
          disabled: !props.onEditField,
          run: () => props.onEditField?.(field),
        }),
      )
  }
  const list = editor.getAttributes('docListItem')
  if (editor.isActive('docListItem') && list.numId)
    items.push(
      separator('list'),
      edit('restartNumbering', 'appRestartNumbering', {
        disabled: !props.onRestartNumbering,
        run: props.onRestartNumbering,
      }),
      edit('continueNumbering', 'appContinueNumbering', {
        disabled: !props.onContinueNumbering,
        run: props.onContinueNumbering,
      }),
      edit('numberingValue', 'appSetNumberingValue', {
        disabled: !props.onSetNumberingValue,
        run: props.onSetNumberingValue,
      }),
      edit('listIndents', 'appAdjustListIndents', {
        disabled: !props.onAdjustListIndents,
        run: props.onAdjustListIndents,
      }),
      edit('listLevel', 'appChangeListLevel', {
        disabled: !props.onChangeListLevel,
        children: Array.from({ length: 9 }, (_, i) => ({
          id: `listLevel-${i}`,
          label: t('appParaOutlineLevelN', { n: String(i + 1) }),
          current: (Number(list.ilvl) || 0) === i,
          indent: i * 8,
          edit: true,
          run: () => props.onChangeListLevel?.(i),
        })),
      }),
    )
  const selected = hasSelection ? editor.state.doc.textBetween(from, to, ' ').trim() : ''
  if (props.aiAvailable !== false)
    items.push(
      separator('ai'),
      item('synonyms', 'appSynonyms', {
        ai: true,
        requiresAi: true,
        disabled: !selected || selected.length > 20,
        run: () => props.onAiPreset('docs.synonyms'),
      }),
      item('translate', 'appTranslate', {
        ai: true,
        requiresAi: true,
        disabled: !hasSelection,
        children: TRANSLATE_LANGS.map(({ code }) => ({
          id: `translate-${code}`,
          label: t('appTranslateTo', { lang: t(appLangKey(code)) }),
          requiresAi: true,
          run: () => props.onAiPreset(`docs.translate-replace:${code}`),
        })),
      }),
    )
  const attrs = selectedPicture(editor.state)?.attrs ?? editor.getAttributes('docProtected')
  const boxes = attrs.textboxes as TextboxDisplay[] | undefined
  if (attrs.blockType === 'image' || boxes?.length) {
    const wrap = boxes?.length ? shapeWrapOf(boxes[0]) : (attrs.imageWrap ?? null)
    items.push(
      separator('floating'),
      edit('wrap', 'appWrapTextMenu', {
        children: WRAP_OPTIONS.map((option, i) =>
          edit(`wrap-${i}`, option.labelKey, {
            label: `${wrap === option.value ? '✓ ' : ''}${t(option.labelKey)}`,
            checked: wrap === option.value,
            run: () => {
              setFloatingWrap(editor, option.value)
            },
          }),
        ),
      }),
      edit('arrange', 'appArrangeMenu', {
        children: [
          edit('bringToFront', 'appBringToFront', {
            run: () => {
              bringToFront(editor)
            },
          }),
          edit('bringForward', 'appBringForward', {
            run: () => {
              bringForward(editor)
            },
          }),
          edit('sendBackward', 'appSendBackward', {
            run: () => {
              sendBackward(editor)
            },
          }),
          edit('sendToBack', 'appSendToBack', {
            run: () => {
              sendToBack(editor)
            },
          }),
        ],
      }),
    )
  }
  items.push(separator('link'))
  const linkRange = linkRangeAt(editor.state, clickPos)
  const href = menu.link?.href ?? linkRange?.href ?? null
  if (href !== null) {
    const editable = !!linkRange && !menu.link?.toc
    items.push(
      edit('editLink', 'appEditHyperlink', {
        disabled: !editable,
        run: () => {
          if (linkRange)
            editor.commands.setTextSelection({ from: linkRange.from, to: linkRange.to })
          props.onLink()
        },
      }),
      item('openLink', 'appOpenHyperlink', {
        disabled: !props.onOpenLink || !(linkTarget(href) || menu.link?.toc),
        run: () => props.onOpenLink?.(href),
      }),
      item('copyLink', 'appCopyHyperlink', { run: () => navigator.clipboard.writeText(href) }),
      edit('removeLink', 'appRemoveHyperlink', {
        disabled: !editable,
        run: () => {
          if (linkRange) removeLink(editor, linkRange)
        },
      }),
    )
  } else items.push(edit('link', 'appHyperlinkMenu', { shortcut: '⌘K', run: props.onLink }))
  items.push(
    edit('comment', 'appNewComment', {
      disabled: !hasSelection && wordRangeAtCaret(editor) === null,
      run: props.onNewComment,
    }),
  )
  // no word is found misspelled there with languages Windows checks itself, so the menu's
  // spelling entries never come: the languages could not be changed
  if (!menu.spell && systemChecksSpelling()) {
    const language = spellLanguageItem(lang)
    if (language.length) items.push(separator('spelling'), ...language)
  }
  return items
}
