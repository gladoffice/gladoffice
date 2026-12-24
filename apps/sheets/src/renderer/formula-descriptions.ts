// SPDX-License-Identifier: Apache-2.0
import {
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  ICommandService,
  LocaleService,
  LocaleType,
} from '@univerjs/core'
import { RichTextEditingMutation } from '@univerjs/docs'
import { IEditorService } from '@univerjs/docs-ui'
import type { UniverRuntime } from './univer-state'

const loading = new WeakMap<UniverRuntime, Promise<void>>()

export function ensureFormulaDescriptions(runtime: UniverRuntime): Promise<void> {
  let pending = loading.get(runtime)
  if (!pending) {
    pending = import('@univerjs/sheets-formula/locale/en-US')
      .then(({ default: pack }) => {
        const locale = runtime.univer.__getInjector().get(LocaleService)
        locale.load({ [LocaleType.EN_US]: pack })
        // DescriptionService caches translated strings. Re-register them in the
        // current language, which may have changed while the English pack loaded.
        locale.setLocale(locale.getCurrentLocale())
      })
      .catch((error: unknown) => {
        loading.delete(runtime)
        throw error
      })
    loading.set(runtime, pending)
  }
  return pending
}

/** Formula input in any editor also refreshes any popup opened during loading. */
export function installFormulaDescriptions(
  runtime: UniverRuntime,
  onError: (message: string) => void,
) {
  const injector = runtime.univer.__getInjector()
  const editors = injector.get(IEditorService)
  const locale = injector.get(LocaleService)
  let disposed = false
  let ready = false
  let pending = false
  const refresh = () => {
    const editor = editors.getFocusEditor()
    if (!editor?.isFocus() || !editor.getDocumentData().body?.dataStream.startsWith('=')) return
    // Univer 0.25's formula popups only reread descriptions on editor input
    // and cursor notifications. Notify their view subscriptions without changing
    // document text, history, selection or focus.
    const input = editor as unknown as { _input$: { next(event: unknown): void } }
    input._input$.next({
      target: editor,
      content: '',
      data: editor.getDocumentData(),
      isComposing: false,
    })
    editor.setSelectionRanges(editor.getSelectionRanges(), false)
  }
  const load = () => {
    if (ready || pending) return
    pending = true
    void ensureFormulaDescriptions(runtime)
      .then(() => {
        if (disposed) return
        ready = true
        refresh()
      })
      .catch((error: unknown) => {
        if (!disposed) onError(error instanceof Error ? error.message : String(error))
      })
      .finally(() => {
        pending = false
      })
  }
  const language = locale.localeChanged$.subscribe(() => {
    if (ready) refresh()
  })
  const changing = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.SheetEditChanging,
    ({ value }) => {
      if (value.toPlainText().startsWith('=')) load()
    },
  )
  const starting = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.SheetEditStarted,
    ({ worksheet, row, column }) => {
      if (worksheet.getRange(row, column).getFormula()) load()
    },
  )
  // the formula fields of Univer's panels (data validation, conditional formatting) are editors
  // of their own; the cell's two also change when a cell is only selected, so they stay out
  const field = injector.get(ICommandService).onCommandExecuted(({ id, params }) => {
    if (id !== RichTextEditingMutation.id) return
    const { unitId } = params as { unitId: string }
    if (
      unitId !== DOCS_NORMAL_EDITOR_UNIT_ID_KEY &&
      unitId !== DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY &&
      editors.getEditor(unitId)?.getDocumentData().body?.dataStream.startsWith('=')
    )
      load()
  })
  return {
    dispose() {
      disposed = true
      field.dispose()
      language.unsubscribe()
      changing.dispose()
      starting.dispose()
    },
  }
}
