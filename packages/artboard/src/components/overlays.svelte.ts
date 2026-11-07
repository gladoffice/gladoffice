// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
/**
 * App-wide overlays: toasts (optionally with an action such as "Undo"),
 * promise-based confirm/choice dialogs and the right-click context menu.
 *
 * State lives here so any code — store actions, keyboard shortcuts, the web
 * app's pages — can open them; `OverlayHost` (mounted once by the app) draws them.
 */
import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'
import { t } from '../i18n'
import { retryDocumentFonts } from '../fonts/loader'
import type { Page } from '../types'

interface ToastAction {
  label: string
  onClick: () => void
}

interface DialogChoice<T extends string = string> {
  id: T
  label: string
  /** the highlighted default action */
  primary?: boolean
  danger?: boolean
  hint?: string
}

/**
 * A list that goes with some of a dialog's choices: drawn right above the first of them
 * (`before`), under a divider when other choices come first. With one option it is
 * plain text.
 */
interface DialogPicker {
  label: string
  options: { value: string; label: string }[]
  value: string
  /** the id of the first choice it goes with */
  before: string
  onChange: (value: string) => void
}

export type MenuItem =
  | {
      label: string
      shortcut?: string
      onClick: () => void
      disabled?: boolean
      danger?: boolean
      /** why it is disabled, or what it does: a second, quieter line (and its tooltip) */
      hint?: string
    }
  /** what the menu is for (a group's kind): a label, not a command */
  | { heading: string }
  | 'divider'

export const overlays = $state({
  toast: null as { id: number; message: string; action?: ToastAction } | null,
  dialog: null as {
    title: string
    message?: string
    choices: DialogChoice[]
    picker?: DialogPicker
    resolve: (id: string | null) => void
  } | null,
  menu: null as { x: number; y: number; items: MenuItem[] } | null,
})

let toastSeq = 0
let toastTimer: ReturnType<typeof setTimeout> | undefined

/** Show a short message; pass an action for things like "Undo". */
export function toast(message: string, opts: { action?: ToastAction; duration?: number } = {}) {
  const id = ++toastSeq
  overlays.toast = { id, message, action: opts.action }
  clearTimeout(toastTimer)
  toastTimer = setTimeout(
    () => {
      if (overlays.toast?.id === id) overlays.toast = null
    },
    opts.duration ?? (opts.action ? 5000 : 2400),
  )
}

/**
 * A template opened or applied without some of its pictures, which did not download:
 * they are empty frames now (docs/spec/quality.md, Bad networks).
 */
export function missingPictures(urls: string[]): void {
  toast(
    t(
      'Pictures that could not be downloaded: {count}. Check your connection and open the template again.',
      { count: urls.length },
    ),
    { duration: 8000 },
  )
}

/**
 * A failed action's toast: with Copy error details while a host takes the report
 * (docs/spec/quality.md, Bug reports), and shown long enough to reach it.
 */
export function errorToast(message: string, error?: unknown) {
  if (!canCopyEditorError()) return toast(message)
  toast(message, {
    action: { label: t('Copy error details'), onClick: () => copyEditorError(error ?? message) },
    duration: 8000,
  })
}

/** Ask the user to pick one of several actions. Resolves null on dismiss. */
export function choiceDialog<T extends string>(opts: {
  title: string
  message?: string
  choices: DialogChoice<T>[]
  picker?: DialogPicker
}): Promise<T | null> {
  return new Promise((resolve) => {
    // a still-open dialog is dismissed by the new one
    overlays.dialog?.resolve(null)
    overlays.dialog = { ...opts, resolve: (id) => resolve(id as T | null) }
  })
}

/** Close the dialog with the user's pick (null = dismissed). */
export function finishDialog(id: string | null) {
  const d = overlays.dialog
  overlays.dialog = null
  d?.resolve(id)
}

/** Choose a value in the open dialog's list. */
export function pickInDialog(value: string) {
  const picker = overlays.dialog?.picker
  if (!picker || !picker.options.some((o) => o.value === value)) return
  picker.value = value
  picker.onChange(value)
}

export function showContextMenu(x: number, y: number, items: MenuItem[]) {
  // drop leading/trailing/double dividers produced by conditional items
  const clean: MenuItem[] = []
  for (const item of items) {
    if (item === 'divider' && (!clean.length || clean[clean.length - 1] === 'divider')) continue
    clean.push(item)
  }
  while (clean[clean.length - 1] === 'divider') clean.pop()
  if (clean.length) overlays.menu = { x, y, items: clean }
}

export function closeContextMenu() {
  overlays.menu = null
}

/** Drop every toast, dialog and menu (the editor is closing). Open dialogs resolve null. */
export function closeOverlays() {
  clearTimeout(toastTimer)
  overlays.toast = null
  finishDialog(null)
  overlays.menu = null
}

/** Retry failed document fonts, then let the user choose whether to use fallbacks. */
export async function confirmExportFonts(doc: { pages: Page[] }): Promise<boolean> {
  const failed = await retryDocumentFonts(doc)
  if (!failed.length) return true
  return (
    (await choiceDialog({
      title: t('Export'),
      message: t(
        'Some fonts could not be downloaded: {fonts}. Check your connection and try again, or export with fallback fonts.',
        { fonts: failed.join(', ') },
      ),
      choices: [
        { id: 'cancel', label: t('Cancel'), primary: true },
        { id: 'export', label: t('Export') },
      ],
    })) === 'export'
  )
}
