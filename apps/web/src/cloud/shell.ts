// SPDX-License-Identifier: Apache-2.0
// Open from and Save to Google Drive, and the question before a changed file is replaced
// (docs/spec/cloud-storage.md, 2 and 4).
import {
  type BrowserFileHandle,
  type OfficeFile,
  PlatformCancelledError,
  cloudHandle,
  isPlatformCancellation,
} from '@gladoffice/platform'
import { t } from '../i18n/runtime.svelte'
import { askConfirm } from '../lib/dialogs.svelte'
import { messageForError } from '../lib/error-message'
import { notify } from '../lib/notices.svelte'
import { openFromSystem } from '../lib/workspace/open'
import { refreshRecent } from '../lib/workspace/recent'
import { saveTab } from '../lib/workspace/save'
import type { Tab } from '../lib/workspace/state.svelte'
import { driveError } from './host'
import { DRIVE, accessToken, pickFiles, pickFolder } from './session'
import { cloudText } from './strings.svelte'

const provider = 'google-drive'

export async function openFromCloud(): Promise<void> {
  try {
    const ids = await pickFiles()
    await openFromSystem(ids.map((id) => cloudHandle({ provider, id, name: '', mimeType: '' })))
    await refreshRecent()
  } catch (thrown) {
    const error = driveError(thrown)
    if (!isPlatformCancellation(error))
      notify(() => t('openFailed', { error: messageForError(error) }), error)
  }
}

export type CloudPlace = (file: OfficeFile) => BrowserFileHandle

/** Where in Drive a new file goes: asked, and signed in, before the document is captured. */
export async function askPlace(): Promise<CloudPlace> {
  let inFolder = false
  const top = await askConfirm({
    title: DRIVE,
    message: cloudText('cloudSaveWhere'),
    confirm: cloudText('cloudMyDrive'),
    other: { label: cloudText('cloudChooseFolder'), pick: () => (inFolder = true) },
  })
  if (!top && !inFolder) throw new PlatformCancelledError(DRIVE)
  const folder = inFolder ? await pickFolder() : undefined
  if (!inFolder) await accessToken()
  return ({ name, mimeType }) =>
    cloudHandle({ provider, name, mimeType, ...(folder ? { folder } : {}) })
}

export async function saveToCloud(tab: Tab): Promise<void> {
  try {
    await saveTab(tab, true, { place: await askPlace() })
  } catch (thrown) {
    const error = driveError(thrown)
    if (!isPlatformCancellation(error))
      notify(() => t('saveFailed', { name: tab.title, error: messageForError(error) }), error)
  }
}

/** Another person or program changed the file in Drive: a copy is the primary button. */
export async function askChangedInCloud(name: string): Promise<'replace' | 'save-as' | undefined> {
  let replace = false
  const copy = await askConfirm({
    title: DRIVE,
    message: cloudText('cloudChanged', { name }),
    confirm: cloudText('cloudSaveCopy'),
    other: { label: t('changedOnDiskReplace'), pick: () => (replace = true) },
  })
  return replace ? 'replace' : copy ? 'save-as' : undefined
}
