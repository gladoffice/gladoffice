// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { format } from '@gladoffice/i18n'
import { PlatformError, SavePersistenceError, type PlatformErrorCode } from '@gladoffice/platform'
import { en, type ShellKey } from '../src/i18n/en'

// the real English strings; the rune module itself needs the Svelte compiler
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: ShellKey, params?: Record<string, string>) => format(en[key as keyof typeof en], params),
}))
const { messageForError, messageForSaveError } = await import('../src/lib/error-message')

const failure = (code: PlatformErrorCode, params?: Record<string, string>) =>
  new PlatformError('An English platform message', code, 'Save file', { params })

describe('platform errors are shown in the shell language', () => {
  it.each([
    ['permission-denied', 'errorPermissionDenied'],
    ['read-denied', 'errorReadDenied'],
    ['quota-exceeded', 'errorStorageFull'],
    ['storage-unavailable', 'errorStorageUnavailable'],
    ['storage-blocked', 'errorStorageBlocked'],
    ['unsupported', 'errorUnsupported'],
    ['permissions-not-kept', 'errorPermissionsNotKept'],
    ['file-in-use', 'errorFileInUse'],
    ['folder-missing', 'errorFolderMissing'],
    ['disk-full', 'errorDiskFull'],
  ] as const)('%s', (code, key) => {
    expect(messageForError(failure(code))).toBe(en[key])
  })

  it('names the extension to use', () => {
    expect(en.errorWrongExtension).toContain('{extension}')
    expect(messageForError(failure('wrong-extension', { extension: 'docx' }))).toBe(
      format(en.errorWrongExtension, { extension: 'docx' }),
    )
  })

  it.each([
    'Failed to fetch dynamically imported module: https://gladoffice.com/assets/save-a.js',
    'error loading dynamically imported module: https://gladoffice.com/assets/save-a.js',
    'Importing a module script failed.',
    'Failed to fetch',
    'NetworkError when attempting to fetch resource.',
    'Load failed',
  ])('a save that lost the connection asks to check it, never: %s', (message) => {
    expect(messageForSaveError(new TypeError(message))).toBe(en.installDownloadFailed)
  })

  it('a save refused for another reason keeps its own words', () => {
    expect(messageForSaveError(new Error('Undo the change and save again.'))).toBe(
      'Undo the change and save again.',
    )
    expect(messageForSaveError(failure('disk-full'))).toBe(en.errorDiskFull)
  })

  it("shows a failed read or write by the browser's own detail", () => {
    expect(messageForError(failure('io-error', { detail: 'Disk unplugged' }))).toBe(
      'Disk unplugged',
    )
  })

  it('gives a save whose browser copy failed its reason in the shell language', () => {
    const error = new SavePersistenceError(
      {
        file: { id: 'a', name: 'a.docx', bytes: new Uint8Array(), mimeType: '', lastModified: 1 },
        method: 'download',
        persistedLocally: false,
      },
      new DOMException('Full', 'QuotaExceededError'),
    )
    expect(messageForError(error)).toBe(en.errorStorageFull)
  })

  it('leaves any other error its own message', () => {
    expect(messageForError(new Error('Engine failed'))).toBe('Engine failed')
    expect(messageForError('Plain text')).toBe('Plain text')
  })
})
