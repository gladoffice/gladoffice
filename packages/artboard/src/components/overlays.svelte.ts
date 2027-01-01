// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
/**
 * App-wide overlays: toasts (optionally with an action such as "Undo", shown by the
 * editors' shared toast, docs/spec/shell.md, One editor toast), promise-based
 * confirm/choice dialogs and the right-click context menu.
 *
 * State lives here so any code — store actions, keyboard shortcuts, the web
 * app's pages — can open them; `OverlayHost` (mounted once by the app) draws them, a question with
 * `dialogs/ChoiceDialog.svelte`, which loads with the first one.
 */
import type { Platform } from '@gladoffice/platform'
import { showToast, type ToastData } from '@gladoffice/ui/toast-bus'
import { t } from '../i18n'
import { retryDocumentFonts } from '../fonts/loader'
import type { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, Page } from '../types'

interface DialogChoice<T extends string = string> {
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
      /** its `data-command` */
      command?: string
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
    stacked?: boolean
    unasked?: string
    resolve: (id: string | null) => void
  } | null,
  menu: null as { x: number; y: number; items: MenuItem[] } | null,
})

let refusedEdit = false

/** Show a short message; pass an action for things like "Undo". */
export function toast(message: string, opts: Omit<ToastData, 'text' | 'kind' | 'error'> = {}) {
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
  /** one choice per line, in the given order (more than two choices or a hint do it too) */
  stacked?: boolean
  /** the answer when the dialog's code cannot load (null without it): what loses no work */
  unasked?: T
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

/**
 * Name the fonts drawn here in another face before an export writes anything, and let the
 * user go on or stop (docs/spec/font-embedding.md, 10).
 */
export async function confirmReplacedFonts(
  doc: ArtboardDocument,
  format: string,
  confirm: Platform['dialogs']['confirm'],
): Promise<boolean> {
  let fonts: string
  let families: string[]
  try {
    const [{ fontEmbedState }, { drawsText, replacedFonts, replacedFontsList }] = await Promise.all(
      [import('../fonts/embedding'), import('@gladoffice/fonts/substitution')],
    )
    if (!drawsText(format)) return true
    const replaced = replacedFonts((await fontEmbedState({ documentNow: doc })).rows)
    fonts = replacedFontsList(replaced, t('a similar font'))
    families = replaced.map((font) => font.family)
  } catch {
    // a failing check never stops the export it only warns about
    return true
  }
  if (!fonts) return true
  return confirm(t('These fonts aren’t available here and will be replaced: {fonts}', { fonts }), {
    title: t('Export'),
    confirm: t('Export'),
    fonts: families,
  })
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
