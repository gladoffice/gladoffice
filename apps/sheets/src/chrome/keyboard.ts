// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. The editor's keyboard shortcuts (from ExcelShell.tsx), routed through
// the chrome's dispatcher.
import {
  isFormulaBarKeyTarget,
  isGridKeyTarget,
  shouldInterceptClearSelection,
} from '../renderer/clear-selection-keyboard'
import { isModalOpen, resolveGlobalShortcut } from '../renderer/global-shortcuts'
import { isChromeShortcut } from '../renderer/chrome-key-route'
import type { SheetsChrome } from './store.svelte'
import { IS_MAC } from '@gladoffice/i18n'
import { isComposing } from '@gladoffice/ui/composing'

const isAutoSumKey = (event: KeyboardEvent): boolean =>
  event.code === 'Equal' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey

/**
 * Installs the Excel shortcuts (global-shortcuts.ts decides which key does what
 * and when). Call before Univer starts: Univer's dispatcher binds Backspace to
 * "delete and start editing" in the capture phase, and this listener must come
 * first to clear the whole selection instead. `inApp`: the page runs in a GladOffice
 * app, which receives the keys a browser keeps. Returns the teardown.
 */
export function installKeyboard(chrome: SheetsChrome, inApp = false): () => void {
  /** runs the app's shortcut for this key; false when it has none here */
  const runShortcut = (event: KeyboardEvent): boolean => {
    if (isComposing(event)) return false
    const action = resolveGlobalShortcut(event, {
      isMac: IS_MAC,
      modalOpen: isModalOpen(),
      cellEditing: chrome.actions.isCellEditing(),
      gridTarget: isGridKeyTarget(event.target),
      formulaBarTarget: isFormulaBarKeyTarget(event.target),
      inApp,
    })
    if (!action) return false
    event.preventDefault()
    if (action.kind === 'dialog')
      chrome.run(action.dialog === 'formatCells' ? 'format-cells' : 'goto-open')
    else chrome.run(action.command)
    return true
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    if (chrome.snapshot.openingWorkbook) return
    runShortcut(event)
  }
  const onKeyDownCapture = (event: KeyboardEvent): void => {
    if (chrome.snapshot.openingWorkbook) return
    // a chord on a ribbon button or tab acts on the sheet (chrome-key-route.ts)
    if (!isModalOpen() && isChromeShortcut(event) && chrome.actions.routeShortcut(event)) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    // Alt+= is Excel's AutoSum: before Univer's QuickSum, which takes the key and writes
    // nothing on a single cell
    if (isAutoSumKey(event)) {
      if (runShortcut(event)) event.stopImmediatePropagation()
      return
    }
    if (!shouldInterceptClearSelection(event, chrome.actions.isCellEditing())) return
    event.preventDefault()
    event.stopImmediatePropagation()
    chrome.run('clear-contents')
  }
  // Ctrl/⌘+P pressed in the shell: the workbook's own print
  const onPrintRequest = (event: Event): void => {
    event.preventDefault()
    chrome.run('print')
  }
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keydown', onKeyDownCapture, true)
  window.addEventListener('gladoffice-print-request', onPrintRequest)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keydown', onKeyDownCapture, true)
    window.removeEventListener('gladoffice-print-request', onPrintRequest)
  }
}
