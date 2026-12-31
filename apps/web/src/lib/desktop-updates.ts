// SPDX-License-Identifier: Apache-2.0
// The desktop app's updates as the page sees them (docs/spec/desktop.md, Updates): the
// app checks, downloads and installs; the page shows what it found and passes on the
// user's choices.
import { appCommand, onUpdateStatus } from '@gladoffice/platform'
import type { ShellKey } from '../i18n/en'
import '../i18n/en-late'

export type UpdateMode = 'auto' | 'notify' | 'off'
/** `store`: the Microsoft Store's MSIX, which the Store updates */
export type UpdatePackage =
  'appimage' | 'nsis' | 'deb' | 'rpm' | 'flatpak' | 'store' | 'dmg' | 'other'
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
  /** the first-run question was answered (docs/spec/desktop-electron.md, First run) */
  answered: boolean
  status: UpdateStatus
}

export const UPDATE_MODES: readonly UpdateMode[] = ['auto', 'notify', 'off']

/** The status line, and the button that goes with it, for a status. */
interface UpdateLine {
  key: ShellKey
  version?: string
  button?: { key: ShellKey; command: 'updates_install' | 'updates_open_download' }
}

export function updateLine(status: UpdateStatus, pkg?: UpdatePackage): UpdateLine | undefined {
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
          // an AppImage updates itself unless its folder or disk refuses the new file
          key: pkg === 'appimage' ? 'appUpdatesCannotReplace' : 'appUpdatesAvailable',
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
 * ready to install. Nothing for a check that found nothing or failed.
 */
export function updateNotice(status: UpdateStatus, pkg?: UpdatePackage): UpdateLine | undefined {
  return status.state === 'available' || status.state === 'ready'
    ? updateLine(status, pkg)
    : undefined
}

export const updateInfo = () => appCommand<UpdateInfo>('updates_get')
export const checkForUpdates = () => appCommand<UpdateStatus>('updates_check')
/** also answers the first-run question, wherever the mode is chosen */
export const setUpdateMode = (mode: UpdateMode) => appCommand('updates_set_mode', { mode })
export const runUpdateCommand = (command: 'updates_install' | 'updates_open_download') =>
  appCommand<UpdateStatus | undefined>(command)
export const skipUpdate = (version: string) => appCommand('updates_skip', { version })

/** the system updates it: the app never checks for a version itself (updates.rs, system_managed) */
export const systemManaged = (info: Pick<UpdateInfo, 'package' | 'aptSource'>) =>
  info.package === 'store' ||
  info.package === 'flatpak' ||
  (info.package === 'deb' && info.aptSource)

export const asksFirstRun = (info: Pick<UpdateInfo, 'answered' | 'package' | 'aptSource'>) =>
  !info.answered && !systemManaged(info)

/** The status the app reports, for the dialog while it is open. */
let watcher: ((status: UpdateStatus) => void) | undefined
export const watchUpdates = (listener: typeof watcher) => (watcher = listener)

/**
 * Listen for the app's own checks: a version this package installs goes to `ask` (Ask me,
 * docs/spec/desktop-electron.md); anything else worth telling, `show` puts up as a notice.
 */
function listenForUpdates(
  show: (line: UpdateLine) => void,
  ask: (version: string) => void,
): Promise<void> {
  return onUpdateStatus(async (payload) => {
    const status = payload as UpdateStatus
    watcher?.(status)
    if (status.state === 'available' && status.action === 'offer') {
      ask(status.version)
      return
    }
    const download = status.state === 'available' && status.action === 'download'
    const line = updateNotice(status, download ? (await updateInfo()).package : undefined)
    if (line) show(line)
  })
}

/** the page's update prompts (update-prompts.svelte.ts), passed in so this stays off the page */
interface Prompts {
  firstRun: boolean
  ready: string | undefined
}

export async function askFirstRunIfUnanswered(prompts: Prompts): Promise<void> {
  if (asksFirstRun(await updateInfo())) prompts.firstRun = true
}

export const followUpdates = (prompts: Prompts, show: (line: UpdateLine) => void) =>
  listenForUpdates(show, (version) => (prompts.ready = version))
