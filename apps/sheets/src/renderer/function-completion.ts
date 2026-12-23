// SPDX-License-Identifier: Apache-2.0
// Tab completes a function name before Univer's list shows, 300 ms after the last key
// (docs/spec/editors/spreadsheet.md, Function suggestions). It takes the list's own first row;
// the list, once shown, has the key first.
import {
  CommandType,
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  ICommandService,
  toDisposable,
  type IDisposable,
} from '@univerjs/core'
import { IEditorService, InsertCommand, type IInsertCommandParams } from '@univerjs/docs-ui'
import { FunctionType, LexerTreeBuilder, sequenceNodeType } from '@univerjs/engine-formula'
import { IDescriptionService } from '@univerjs/sheets-formula'
import { IShortcutService, KeyCode } from '@univerjs/ui'
import type { UniverRuntime } from './univer-state'

const COMPLETE_FUNCTION_ID = 'gladoffice.command.complete-function'

/** The formula's text without the document's closing line break. */
const textOf = (stream: string | undefined) => (stream ?? '').replace(/\r\n$/, '')

export function installFunctionCompletion(runtime: UniverRuntime): IDisposable {
  const injector = runtime.univer.__getInjector()
  const commandService = injector.get(ICommandService)
  const editors = injector.get(IEditorService)
  // what the last typed key left: a caret put there, or a list closed with Escape, asks for nothing
  let typed: { unitId: string; text: string; caret: number } | undefined

  const completion = () => {
    const editor = editors.getFocusEditor()
    if (!editor || !typed || editor.getEditorId() !== typed.unitId) return undefined
    const text = textOf(editor.getDocumentData().body?.dataStream)
    const caret = editor.getCursorPosition()
    if (text !== typed.text || caret !== typed.caret || !text.startsWith('=')) return undefined
    // node offsets do not count the equals sign
    const node = injector
      .get(LexerTreeBuilder)
      .sequenceNodesBuilder(text.slice(1))
      ?.find((part) => typeof part !== 'string' && part.endIndex === caret - 2)
    if (!node || typeof node === 'string' || node.nodeType !== sequenceNodeType.FUNCTION)
      return undefined
    const rows = injector.get(IDescriptionService).getSearchListByNameFirstLetter(node.token)
    const named = (type: FunctionType | undefined) =>
      type === FunctionType.DefinedName || type === FunctionType.Table
    const word = node.token.toUpperCase()
    // whole as it stands: a constant, or a name the workbook defines
    if (/^(?:TRUE|FALSE)$/.test(word)) return undefined
    if (rows.some((row) => named(row.functionType) && row.name.toUpperCase() === word))
      return undefined
    const [first] = rows
    if (!first) return undefined
    const after = text.slice(caret)
    const bracket = named(first.functionType) || after.startsWith('(') ? '' : '('
    const before = `${text.slice(0, node.startIndex + 1)}${first.name}${bracket}`
    return { editor, text: before + after, caret: before.length }
  }

  const disposables = [
    commandService.onCommandExecuted(({ id, params }) => {
      if (id === InsertCommand.id) {
        const { unitId, body, range } = params as IInsertCommandParams
        if (
          unitId !== DOCS_NORMAL_EDITOR_UNIT_ID_KEY &&
          unitId !== DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY
        )
          return
        const text = textOf(editors.getEditor(unitId)?.getDocumentData().body?.dataStream)
        typed = { unitId, text, caret: range.startOffset + body.dataStream.length }
      } else if (id.startsWith('sheet.formula-embedding-editor.search_function.')) {
        if ((params as { keyCode?: KeyCode }).keyCode === KeyCode.ESC) typed = undefined
      }
    }),
    commandService.registerCommand({
      id: COMPLETE_FUNCTION_ID,
      type: CommandType.COMMAND,
      handler: () => {
        const found = completion()
        if (!found) return false
        const { editor, text, caret } = found
        editor.replaceText(text, [{ startOffset: caret, endOffset: caret, collapsed: true }])
        return true
      },
    }),
    injector.get(IShortcutService).registerShortcut({
      id: COMPLETE_FUNCTION_ID,
      binding: KeyCode.TAB,
      // under the list's own keys (1,000), over the formula editor's (901), whose Tab ends the edit
      priority: 950,
      preconditions: () => completion() !== undefined,
    }),
  ]
  return toDisposable(() => disposables.forEach((disposable) => disposable.dispose()))
}
