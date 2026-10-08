// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
/**
 * App-wide overlays: toasts (optionally with an action such as "Undo"),
 * promise-based confirm/choice dialogs and the right-click context menu.
 *
 * State lives here so any code — store actions, keyboard shortcuts, the web
 * app's pages — can open them; `OverlayHost` (mounted once by the app) draws them.
 */

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface DialogChoice<T extends string = string> {
  id: T
  label: string
  /** the highlighted default action */
  primary?: boolean
  danger?: boolean
  hint?: string
}

export type MenuItem =
  | {
      label: string
      shortcut?: string
      onClick: () => void
      disabled?: boolean
      danger?: boolean
    }
  | 'divider'

export const overlays = $state({
  toast: null as { id: number; message: string; action?: ToastAction } | null,
  dialog: null as {
    title: string
    message?: string
    choices: DialogChoice[]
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

/** Ask the user to pick one of several actions. Resolves null on dismiss. */
export function choiceDialog<T extends string>(opts: {
  title: string
  message?: string
  choices: DialogChoice<T>[]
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

/** Yes/no confirmation. Resolves true only when confirmed. */
export async function confirmDialog(opts: {
  title: string
  message?: string
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
}): Promise<boolean> {
  const id = await choiceDialog({
    title: opts.title,
    message: opts.message,
    choices: [
      { id: 'cancel', label: opts.cancelLabel },
      { id: 'ok', label: opts.confirmLabel, primary: true, danger: opts.danger },
    ],
  })
  return id === 'ok'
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
