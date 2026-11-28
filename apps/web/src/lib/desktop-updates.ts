// SPDX-License-Identifier: Apache-2.0
// The desktop app's updates as the page sees them (docs/spec/desktop.md, Updates): the
// app checks, downloads and installs; the page shows what it found and passes on the
// user's choices.
import { appCommand, onUpdateStatus } from '@gladoffice/platform'
import type { ShellKey } from '../i18n/en'

export type UpdateMode = 'auto' | 'notify' | 'off'
/** `store`: the Microsoft Store's MSIX, which the Store updates */
export type UpdatePackage = 'appimage' | 'nsis' | 'deb' | 'store' | 'other'
type UpdateAction = 'install' | 'offer' | 'system-updater' | 'download'
export type UpdateStatus =
  | { state: 'idle' | 'checking' | 'current' | 'failed' }
  | { state: 'available'; version: string; action: UpdateAction }
  | { state: 'downloading' | 'ready'; version: string }

export interface UpdateInfo {
  version: string
  mode: UpdateMode
  package: UpdatePackage
  aptSource: boolean
  status: UpdateStatus
}

export const UPDATE_MODES: readonly UpdateMode[] = ['auto', 'notify', 'off']

/** The status line, and the button that goes with it, for a status. */
interface UpdateLine {
  key: ShellKey
  version?: string
  button?: { key: ShellKey; command: 'updates_install' | 'updates_open_download' }
}

export function updateLine(status: UpdateStatus): UpdateLine | undefined {
  switch (status.state) {
    case 'idle':
      return undefined
    case 'checking':
      return { key: 'appUpdatesChecking' }
    case 'current':
      return { key: 'appUpdatesCurrent' }
    case 'failed':
      return { key: 'appUpdatesFailed' }
    case 'downloading':
      return { key: 'appUpdatesDownloading', version: status.version }
    case 'ready':
      return { key: 'appUpdatesReady', version: status.version }
    case 'available': {
      const { version, action } = status
      if (action === 'system-updater') return { key: 'appUpdatesSystemUpdater', version }
      if (action === 'download')
        return {
          key: 'appUpdatesAvailable',
          version,
          button: { key: 'appUpdatesDownload', command: 'updates_open_download' },
        }
      return {
        key: 'appUpdatesAvailable',
        version,
        button: { key: 'appUpdatesInstall', command: 'updates_install' },
      }
    }
  }
}

/**
 * A check or download the app ran by itself is shown as a notice: an update found, or one
 * ready for the next start. Nothing for a check that found nothing or failed.
 */
export function updateNotice(status: UpdateStatus): UpdateLine | undefined {
  return status.state === 'available' || status.state === 'ready' ? updateLine(status) : undefined
}

export const updateInfo = () => appCommand<UpdateInfo>('updates_get')
export const checkForUpdates = () => appCommand<UpdateStatus>('updates_check')
export const setUpdateMode = (mode: UpdateMode) => appCommand('updates_set_mode', { mode })
export const runUpdateCommand = (command: 'updates_install' | 'updates_open_download') =>
  appCommand<UpdateStatus | undefined>(command)

/** The status the app reports, for the dialog while it is open. */
let watcher: ((status: UpdateStatus) => void) | undefined
export const watchUpdates = (listener: typeof watcher) => (watcher = listener)

/** Listen for the app's own checks; `show` puts up the notice. */
export function listenForUpdates(show: (line: UpdateLine) => void): Promise<void> {
  return onUpdateStatus((payload) => {
    const status = payload as UpdateStatus
    watcher?.(status)
    const line = updateNotice(status)
    if (line) show(line)
  })
}
