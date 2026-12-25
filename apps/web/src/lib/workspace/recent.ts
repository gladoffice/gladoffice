// SPDX-License-Identifier: Apache-2.0
// Home's Recent files: the list, stars and order.
import { PlatformError, type RecentFile, platform } from '@gladoffice/platform'
import { type RecentSort, keptStars } from '../../recent-order'
import { askConfirm } from '../dialogs.svelte'
import { messageForError } from '../error-message'
import { notify } from '../notices.svelte'
import { recent, workspace } from './state.svelte'
import { scheduleIdle } from '../../idle'
import { t } from '../../i18n/runtime.svelte'

/** what the copies kept for Recent files take in all (docs/spec/shell.md, Recent files) */
const COPY_LIMIT = 1024 ** 3
/** what they took at the last listing: only a new copy sets the limit to work */
let keptBytes: number | undefined
let saidMissing = false
let recentPrefs: Promise<void> | undefined
async function loadRecentPrefs(): Promise<void> {
  const [starred, sort] = await Promise.all([
    platform.settings.get<string[]>('shell.starred', []),
    platform.settings.get<RecentSort>('shell.recentSort', 'date'),
  ])
  recent.starred = starred
  recent.sort = sort === 'name' ? 'name' : 'date'
}

/**
 * Read the list again. Settles once a list shows: after an update the files stored by an older
 * app join it one by one in the background (docs/spec/shell.md, Recent files), from `ready` on.
 */
export function refreshRecent(ready?: Promise<void>): Promise<void> {
  return new Promise((settled) => {
    let shown = false
    const show = (files: RecentFile[]) => {
      shown = files.length > 0
      recent.files = files
      recent.unavailable = false
    }
    const read = async () => {
      await (recentPrefs ??= loadRecentPrefs())
      const files = await platform.files.recent((soFar) => {
        show(soFar)
        settled()
        return ready
      })
      show(files)
      // only the whole list tells which stars have lost their file
      const kept = keptStars(recent.starred, files)
      if (kept.length !== recent.starred.length) await saveStars(kept)
      const total = files.reduce((sum, file) => sum + (file.away ? 0 : file.size), 0)
      const grew = keptBytes !== undefined && total > keptBytes
      if (keptBytes === undefined)
        scheduleIdle(() => void platform.files.sweep?.().catch(() => {}), 10_000)
      keptBytes = total
      if (grew && total > COPY_LIMIT)
        void import('./copy-limit')
          .then(({ limitCopies }) => limitCopies(COPY_LIMIT))
          // the next new copy tries again
          .catch(() => {})
    }
    void read()
      .catch((error: unknown) => {
        recentPrefs = undefined
        recent.unavailable = !shown
        // one unreadable file fails every listing: said once, while the others show
        if (shown && saidMissing) return
        saidMissing = shown
        notify(() => t('storageUnavailable', { error: messageForError(error) }), true)
      })
      .finally(() => {
        recent.loaded = true
        settled()
      })
  })
}

/** Say that an opened file's copy is not kept: browser storage is full. */
export function notifyNotKept(id: string): void {
  const reason = platform.files.notKept?.(id)
  if (reason) notify(() => messageForError(reason), true)
}

/**
 * Clear history (docs/spec/shell.md, Recent files): after the reader confirms, forget
 * every recent file except those an open tab shows, which reopen from them.
 */
export async function clearRecent(): Promise<void> {
  const keep = new Set([
    ...workspace.tabs.flatMap((tab) => [tab.file?.id, tab.seed?.id]),
    ...recent.starred,
  ])
  const ids = recent.files.map((file) => file.id).filter((id) => !keep.has(id))
  if (!ids.length) return
  const confirmed = await askConfirm({
    title: t('clearHistoryTitle'),
    message: t('clearHistoryText'),
    confirm: t('clearHistory'),
  })
  if (!confirmed) return
  try {
    // the versions first: a failure leaves the recent files, so Clear history can be retried
    await forgetVersions(ids)
    await platform.files.forget(ids)
  } catch (error) {
    notify(() => t('storageUnavailable', { error: messageForError(error) }), true)
  }
  await refreshRecent()
}

/** A forgotten file's versions go with the copy kept of it (docs/spec/version-history.md). */
async function forgetVersions(ids: string[]): Promise<void> {
  const { versionStore } = await import('../../versions/store')
  await versionStore()
    .forget(ids)
    .catch((error: unknown) => {
      // a browser with no local storage at all kept no versions
      if (!(error instanceof PlatformError && error.code === 'storage-unavailable')) throw error
    })
}

function saveStars(starred: string[]): Promise<void> {
  recent.starred = starred
  return platform.settings
    .set('shell.starred', starred)
    .catch((error) =>
      notify(() => t('storageUnavailable', { error: messageForError(error) }), true),
    )
}

/** Star a recent file, or take its star away (docs/spec/shell.md, Recent files). */
export function toggleStar(file: Pick<RecentFile, 'id'>): Promise<void> {
  return saveStars(
    recent.starred.includes(file.id)
      ? recent.starred.filter((id) => id !== file.id)
      : [...recent.starred, file.id],
  )
}

/** Remove one file from Recent files, with the copy kept of it; the file itself stays. */
export async function forgetRecent(file: Pick<RecentFile, 'id'>): Promise<void> {
  if (workspace.tabs.some((tab) => tab.file?.id === file.id)) return
  try {
    await forgetVersions([file.id])
    await platform.files.forget([file.id])
  } catch (error) {
    notify(() => t('storageUnavailable', { error: messageForError(error) }), true)
  }
  await refreshRecent()
}

export function setRecentSort(sort: RecentSort): void {
  recent.sort = sort
  void platform.settings.set('shell.recentSort', sort).catch(() => {
    /* The order is a convenience; it is not worth a notice. */
  })
}
