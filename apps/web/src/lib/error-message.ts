// SPDX-License-Identifier: Apache-2.0
import { PlatformError, type PlatformErrorCode } from '@gladoffice/platform'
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
