// SPDX-License-Identifier: Apache-2.0
// What the version history on this device keeps of a save (docs/spec/version-history.md).
import { type OfficeFile, PlatformError, platform } from '@gladoffice/platform'
import type { Tab } from './state.svelte'
import { messageForError } from '../error-message'
import { notify } from '../notices.svelte'
import { t } from '../../i18n/runtime.svelte'

/**
 * The stored copy a tab's save replaces, read before the save writes it: a file's first
 * version keeps it, so the document as opened can come back (docs/spec/version-history.md).
 */
export function replacedCopy(tab: Tab): Promise<OfficeFile | undefined> | undefined {
  const id = tab.file?.id
  if (!id) return undefined
  // after a first record that failed, still its copy: the file now holds the failed save's bytes
  if (tab.firstVersion?.fileId === id) return tab.firstVersion.replaced
  const replaced = Promise.resolve()
    .then(() => platform.files.get(id))
    .catch(() => undefined)
  tab.firstVersion = { fileId: id, replaced }
  return replaced
}

/**
 * Keep the saved file as a version, after the save: it never waits for this. A browser with
 * no local storage at all is told so by recovery already, so only another failure is shown.
 */
export function keepVersion(
  tab: Tab,
  saved: OfficeFile,
  replaced?: Promise<OfficeFile | undefined>,
  from?: string,
) {
  const write = import('../../versions/store')
    .then(({ versionStore }) => versionStore().record(saved, replaced, from))
    .then(() => {
      if (tab.file?.id === saved.id) tab.firstVersion = { fileId: saved.id }
    })
    .catch((error: unknown) => {
      if (error instanceof PlatformError && error.code === 'storage-unavailable') return
      notify(
        () => t('versionKeepFailed', { name: saved.name, error: messageForError(error) }),
        true,
      )
    })
  versionWrites.add(write)
  void write.then(() => versionWrites.delete(write))
}

/** versions a save is still keeping: a save is done (and its tab clean) before them */
const versionWrites = new Set<Promise<void>>()

/** A save under way, from its write until its version is queued (or none is kept). */
export function holdLocalVersions(): () => void {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  versionWrites.add(held)
  return () => {
    versionWrites.delete(held)
    release()
  }
}

/** The versions saves are still keeping, kept: what closing the desktop window waits for. */
export async function localVersionsSettled(): Promise<void> {
  while (versionWrites.size) await Promise.all([...versionWrites])
}
