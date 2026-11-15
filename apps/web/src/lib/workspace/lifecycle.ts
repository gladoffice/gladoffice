// SPDX-License-Identifier: Apache-2.0
// Reloads, the window's listeners, and restoring the session at startup.
import { type EditorKind, type OfficeFile, platform } from '@gladoffice/platform'
import type { EditorToShell } from '../../protocol'
import {
  type SavedSession,
  activate,
  activeTab,
  findTab,
  hasUnsavedWork,
  finishRestore,
  navigationVersion,
  restoreFinished,
  saveSession,
  scheduleSession,
  workspace,
} from './state.svelte'
import { autosave, restoredFrom } from './save'
import { beginRename, createTab, fileMenuNew, openWith } from './tabs'
import { connect } from './editor'
import { currentKind } from '../../renamed-kinds'
import { editorKinds, kindForFile } from '../../file-kind'
import { hasRecoveryChanges } from '../../recovery'
import { install } from '../install.svelte'
import { messageForError } from '../error-message'
import { notify } from '../notices.svelte'
import { refreshRecent } from './recent'
import { t } from '../../i18n/runtime.svelte'

// Set once the reader has confirmed a reload, so the browser does not ask again.
let reloading = false

/** Capture unsaved work before a reload the reader has confirmed. */
export async function prepareReload(): Promise<void> {
  await Promise.allSettled(workspace.tabs.filter((tab) => tab.dirty).map(autosave))
  // A new document joins the session only once its first recovery copy exists.
  if (restoreFinished) await saveSession()
  reloading = true
}

export function confirmReload(): boolean {
  return !hasUnsavedWork() || window.confirm(t('reloadConfirm'))
}

/** Window-level listeners: editor handshakes, autosave cadence and leave-page protection. */
export function startWorkspace(): void {
  window.addEventListener('message', (event: MessageEvent<EditorToShell>) => {
    if (event.origin !== location.origin || event.data?.type !== 'ready') return
    const tab = workspace.tabs.find((candidate) => candidate.frame?.contentWindow === event.source)
    if (!tab || tab.channel || tab.closed) return
    connect(tab)
  })
  window.addEventListener('beforeunload', (event) => {
    if (!reloading && hasUnsavedWork()) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
  // Editors report each edit, so a tab with none since its last copy is not serialized
  // again (docs/spec/quality.md, Data safety); a hidden page still captures every one.
  window.setInterval(() => {
    for (const tab of workspace.tabs)
      if (tab.dirty && tab.generation !== tab.copiedGeneration) void autosave(tab)
  }, 15_000)
  // File › Rename… in an editor in this page (an editor in a frame sends the command)
  window.addEventListener('gladoffice-rename-request', () => {
    const tab = activeTab()
    if (tab) beginRename(tab)
  })
  // File › New, New from template… and Open with in an editor in this page, likewise
  window.addEventListener('gladoffice-new-request', (event) => {
    if (!(event as CustomEvent<{ kind?: string } | null>).detail?.kind)
      void fileMenuNew(activeTab(), false)
  })
  window.addEventListener('gladoffice-new-template-request', () => {
    void fileMenuNew(activeTab(), true)
  })
  window.addEventListener('gladoffice-open-with-request', (event) => {
    const tab = activeTab()
    const kind = (event as CustomEvent<{ kind?: EditorKind } | null>).detail?.kind
    if (tab && kind) void openWith(tab, kind)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) for (const tab of workspace.tabs) if (tab.dirty) void autosave(tab)
  })
}

/** Safari outside the installed app drops the copies after 7 days (docs/spec/quality.md). */
const withCopiesLimit = (text: string): string =>
  install.copiesExpire ? `${text} ${t('safariKeepsCopies')}` : text

/**
 * Recovery copies no restored tab claims, offered once in one notice (docs/spec/shell.md,
 * Recovery): Restore opens them all, Discard removes each one no window rewrote since.
 */
function offerRecovery(unclaimed: { recovery: OfficeFile; kind: EditorKind }[]): void {
  const [first] = unclaimed
  notify(
    () =>
      withCopiesLimit(
        unclaimed.length === 1
          ? t('recoveryAvailable', { name: first!.recovery.name })
          : t('recoveryAvailableMany', { n: unclaimed.length }),
      ),
    false,
    [
      {
        label: () => t('restore'),
        run: () => {
          for (const { recovery, kind } of unclaimed)
            restoredFrom(
              createTab(kind, recovery, {
                id: crypto.randomUUID(),
                kind,
                fileId: recovery.id,
                title: recovery.name,
                dirty: true,
              }),
              recovery,
            )
        },
      },
      {
        label: () => t('discardRecovery'),
        run: () => {
          for (const { recovery } of unclaimed)
            void platform.autosave.remove(recovery.id, recovery).catch(() => {})
        },
      },
    ],
  )
}

/** Restore the previous session after the home page has painted. */
export async function restoreSession(startupRoute: string): Promise<void> {
  const navigationAtStart = navigationVersion
  await refreshRecent()
  try {
    const session = await platform.settings.get<SavedSession>('shell.session', {
      tabs: [],
      active: 'home',
    })
    // Even a warm cached document must not start an editor or WASM request
    // before the home page has painted.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
    let recovered = 0
    for (const stored of session.tabs) {
      // a tab an older version saved under a renamed kind id (shell.md, Stored data)
      const saved = { ...stored, kind: currentKind(stored.kind) }
      if (!editorKinds.includes(saved.kind)) continue
      const original = await platform.files.get(saved.fileId)
      const recovery = await platform.autosave.get(saved.fileId)
      const file = recovery ?? original
      if (!file) continue
      // a document that was never saved is unsaved work only if the session says so
      const dirty = saved.dirty || (!!original && hasRecoveryChanges(original, recovery))
      const tab = createTab(saved.kind, file, { ...saved, dirty }, false)
      if (recovery) restoredFrom(tab, recovery)
      if (dirty) recovered += 1
    }
    const unclaimed: { recovery: OfficeFile; kind: EditorKind }[] = []
    for (const recovery of await platform.autosave.list()) {
      if (workspace.tabs.some((tab) => tab.file?.id === recovery.id)) continue
      const original = await platform.files.get(recovery.id)
      const kind = kindForFile(recovery)
      if (!kind || !hasRecoveryChanges(original, recovery)) continue
      unclaimed.push({ recovery, kind })
    }
    if (unclaimed.length) offerRecovery(unclaimed)
    if (navigationVersion === navigationAtStart)
      activate(
        findTab(startupRoute) || startupRoute === 'home' ? startupRoute : session.active,
        false,
      )
    if (recovered) notify(() => withCopiesLimit(t('restored', { n: recovered })))
  } catch (error) {
    notify(() => t('restoreTabsFailed', { error: messageForError(error) }), true)
  } finally {
    finishRestore()
    scheduleSession()
  }
}
