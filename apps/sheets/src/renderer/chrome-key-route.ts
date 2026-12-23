// SPDX-License-Identifier: Apache-2.0
/**
 * Univer's own shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+B …) fire only while the grid has focus.
 * After a press on the editor's chrome (a ribbon button or tab, the Quick Access Toolbar,
 * the status bar) focus stays on that control, or in Safari nothing has focus, so a chord
 * pressed there is handed to the grid: it acts on the sheet, as in Excel (docs/spec/editors.md,
 * Sheets chrome). Text fields (the font size box, the name box, the formula bar), menus and
 * dialogs keep their keys.
 */
import { ICommandService } from '@univerjs/core'
import { ILayoutService, IShortcutService } from '@univerjs/ui'
import type { UniverRuntime } from './univer-state'
import { isComposing } from '@gladoffice/ui/composing'

export const CHROME = '.excel-header, .status-bar'
/** controls that own their keys, and everything Univer draws itself */
const KEEPS_KEYS = [
  'input',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="dialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[aria-modal="true"]',
  '#univer-container',
].join(', ')

interface ChromeKeyEvent {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly defaultPrevented: boolean
  readonly isComposing: boolean
  readonly target: EventTarget | null
}

/** a Ctrl/⌘ chord pressed on a chrome control that does not use it */
export function isChromeShortcut(event: ChromeKeyEvent): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented || isComposing(event))
    return false
  // a modifier on its own is no chord yet
  if (['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) return false
  const target = event.target
  if (!target || typeof (target as Element).closest !== 'function') return false
  const element = target as Element
  // Safari focuses no button on a click: after a press on the chrome nothing has focus
  if (element === element.ownerDocument.body) return true
  return element.closest(CHROME) !== null && element.closest(KEEPS_KEYS) === null
}

/**
 * Hands the chord to the grid: true when one of Univer's shortcuts ran. Otherwise focus
 * goes back where it was and the key goes on to the app's own shortcuts.
 */
export function routeChromeShortcut(runtime: UniverRuntime | null, event: KeyboardEvent): boolean {
  if (!runtime) return false
  const injector = runtime.univer.__getInjector()
  const previous = document.activeElement
  injector.get(ILayoutService).focus()
  const grid = document.activeElement
  // Univer's dispatcher reads the key, its modifiers and where it was aimed
  const candidate =
    grid && grid !== previous
      ? injector.get(IShortcutService).dispatch({
          target: grid,
          keyCode: event.keyCode,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
        } as unknown as KeyboardEvent)
      : undefined
  if (!candidate) {
    if (previous instanceof HTMLElement && document.activeElement !== previous) {
      // the body takes no focus: blurring the grid gives it back
      if (previous === document.body) (document.activeElement as HTMLElement | null)?.blur()
      else previous.focus()
    }
    return false
  }
  void injector.get(ICommandService).executeCommand(candidate.id, candidate.staticParameters)
  return true
}
