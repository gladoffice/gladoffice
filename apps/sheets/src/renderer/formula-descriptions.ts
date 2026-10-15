// SPDX-License-Identifier: Apache-2.0
import { LocaleService, LocaleType } from '@univerjs/core'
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

/** Formula input in either editor also refreshes any popup opened during loading. */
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
  return {
    dispose() {
      disposed = true
      language.unsubscribe()
      changing.dispose()
      starting.dispose()
    },
  }
}
