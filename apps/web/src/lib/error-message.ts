// SPDX-License-Identifier: Apache-2.0
import { PlatformError, type PlatformErrorCode } from '@gladoffice/platform'
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk'
import { messageForError as ownMessage } from '../file-kind'
import type { ShellKey } from '../i18n/en'
import { t } from '../i18n/runtime.svelte'

const keys: Partial<Record<PlatformErrorCode, ShellKey>> = {
  'permission-denied': 'errorPermissionDenied',
  'read-denied': 'errorReadDenied',
  'quota-exceeded': 'errorStorageFull',
  'storage-unavailable': 'errorStorageUnavailable',
  'storage-blocked': 'errorStorageBlocked',
  unsupported: 'errorUnsupported',
  'wrong-extension': 'errorWrongExtension',
  'not-a-package': 'errorNotAPackage',
  'newer-package': 'errorNewerPackage',
  'newer-file': 'errorNewerFile',
  'unchecked-target': 'errorUncheckedTarget',
  'changed-on-disk': 'errorChangedOnDisk',
  'other-kind': 'errorOtherKind',
  'permissions-not-kept': 'errorPermissionsNotKept',
  'file-in-use': 'errorFileInUse',
  'folder-missing': 'errorFolderMissing',
  'disk-full': 'errorDiskFull',
}

/**
 * An error for a shell notice: a platform error by its code in the UI language (a failed
 * read or write by the browser's own detail), any other error by its own message.
 */
export function messageForError(error: unknown): string {
  if (error instanceof PlatformError) {
    const key = keys[error.code]
    if (key) return t(key, error.params)
    if (error.params.detail) return error.params.detail
  }
  return ownMessage(error)
}

/** Chromium's, Firefox's and Safari's words for a request that found no connection */
const NO_CONNECTION = /^(?:Failed to fetch|NetworkError when attempting|Load failed)/

/**
 * Why a save or a recovery copy failed. A save asks the network only for the app's own files,
 * so a lost connection is said in the UI language, not in the browser's words.
 */
export const messageForSaveError = (error: unknown): string =>
  isStaleChunkError(error) || NO_CONNECTION.test(ownMessage(error))
    ? t('installDownloadFailed')
    : messageForError(error)
