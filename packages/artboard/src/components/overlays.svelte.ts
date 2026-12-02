// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.
/**
 * App-wide overlays: toasts (optionally with an action such as "Undo", shown by the
 * editors' shared toast, docs/spec/shell.md, One editor toast), promise-based
 * confirm/choice dialogs and the right-click context menu.
 *
 * State lives here so any code — store actions, keyboard shortcuts, the web
 * app's pages — can open them; `OverlayHost` (mounted once by the app) draws them.
 */
import { showToast, type ToastData } from '@gladoffice/ui/toast-bus'
import { t } from '../i18n'
import { retryDocumentFonts } from '../fonts/loader'
import { codecHelpAction, mediaRefusal } from '../media/codec-help'
import type { editor } from '../store/editorStore.svelte'
import type { Page } from '../types'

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
  dialog: null as {
    title: string
    message?: string
    choices: DialogChoice[]
    picker?: DialogPicker
    stacked?: boolean
    resolve: (id: string | null) => void
  } | null,
  menu: null as { x: number; y: number; items: MenuItem[] } | null,
})

let refusedEdit = false

/** Show a short message; pass an action for things like "Undo". */
export function toast(message: string, opts: Pick<ToastData, 'action' | 'duration'> = {}) {
  if (!refusedEdit) showToast(message, 'info', undefined, opts)
}

/** Offer conversion once while the notice is showing, even during a drag. */
export function bindGeneratedEditToast(store: Pick<typeof editor, 'doc' | 'standard'>) {
  const duration = 5000
  let shownUntil = 0
  store.standard.onGeneratedEdit = (index) => {
    if (refusedEdit) return
    const now = performance.now()
    if (now >= shownUntil) {
      const id = store.doc.pages[index]!.id
      shownUntil = now + duration
      toast(t('Auto-generated page'), {
        duration,
        action: {
          label: t('Convert to ordinary page'),
          onClick: () => {
            shownUntil = 0
            const at = store.doc.pages.findIndex((page) => page.id === id)
            if (at >= 0) store.standard.convert(at)
          },
        },
      })
    }
    // Commands like Delete normally announce Undo after the store call.
    refusedEdit = true
    queueMicrotask(() => (refusedEdit = false))
  }
  return () => (store.standard.onGeneratedEdit = null)
}

/**
 * A template opened or applied without some of its pictures, which did not download:
 * they are empty frames now (docs/spec/quality.md, Bad networks).
 */
export function missingPictures(urls: string[]): void {
  toast(
    t(
      'Images that could not be downloaded: {count}. Check your connection and open the template again.',
      { count: urls.length },
    ),
    { duration: 8000 },
  )
}

/**
 * A media file that could not be added (media/codec-help.ts `mediaRefusal`): a video that
 * cannot be played says so, in the Linux desktop app with the install advice and Copy
 * command (docs/spec/desktop.md, Linux media). A refusal, not an error: a plain toast.
 */
export async function refuseMedia(file: Pick<File, 'name'>, video: boolean): Promise<void> {
  const { text, help } = await mediaRefusal(file, video)
  const action = codecHelpAction(help)
  toast(text, { ...(help ? { duration: 15000 } : {}), ...(action ? { action } : {}) })
}

/**
 * A failed action's toast: with Report on GitHub while a host takes the report
 * (docs/spec/quality.md, Bug reports), and shown long enough to reach it.
 */
export function errorToast(message: string, error?: unknown) {
  showToast(message, 'error', error)
}

/** Ask the user to pick one of several actions. Resolves null on dismiss. */
export function choiceDialog<T extends string>(opts: {
  title: string
  message?: string
  choices: DialogChoice<T>[]
  picker?: DialogPicker
  /** one choice per line, in the given order (more than two choices or a hint do it too) */
  stacked?: boolean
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

/** Drop every dialog and menu (the editor is closing; its toast host goes with it). Open
 * dialogs resolve null. */
export function closeOverlays() {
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
