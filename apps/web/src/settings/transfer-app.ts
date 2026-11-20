// SPDX-License-Identifier: Apache-2.0
/**
 * Export and Import settings in the app (docs/spec/shell.md, Settings › Back up): the
 * browser's and the platform's stores behind `TransferHost`, and what an import changes at
 * once on the screen. Loaded with the Settings dialog only.
 */
import { platform, type OfficeFile } from '@gladoffice/platform'
import { isLang } from '@gladoffice/i18n'
import { setUpdateMode, updateInfo, type UpdateMode } from '../lib/desktop-updates'
import { theme, toggleTheme } from '../lib/theme.svelte'
import { changeLanguage } from '../lib/language-switch'
import { currentLang } from '../i18n/runtime.svelte'
import { ui } from '../lib/ui.svelte'
import { recent, refreshRecent } from '../lib/workspace.svelte'
import { chooseOfflineMode } from '../lib/offline-mode.svelte'
import type { Category } from './transfer-keys'
import type { TransferHost } from './transfer'

/** this browser (or the desktop app) as the export reads it and the import writes it */
export const appHost = (): TransferHost => ({
  local: localStorage,
  settings: platform.settings,
  updates:
    platform.app === 'desktop'
      ? {
          get: async () => (await updateInfo()).mode,
          set: (mode) => setUpdateMode(mode as UpdateMode),
        }
      : undefined,
  recentFiles: () => platform.files.recent(),
  recovery: () => platform.autosave.list(),
  // the platform gives an added file an id of its own
  addFile: (file: OfficeFile) =>
    platform.files.fromFile(
      new File([file.bytes as Uint8Array<ArrayBuffer>], file.name, {
        type: file.mimeType,
        lastModified: file.lastModified,
      }),
    ),
  putRecovery: (file) => platform.autosave.put(file),
  hasDocument: async (id) =>
    !!(await platform.files.get(id).catch(() => undefined)) ||
    !!(await platform.autosave.get(id).catch(() => undefined)),
  newId: () => crypto.randomUUID(),
})

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** What an import shows at once: theme, language, Home, the recent files' sort, offline use. */
export async function applyOnScreen(categories: readonly Category[]): Promise<void> {
  if (categories.includes('settings')) {
    ui.homeHeading = read('gladoffice-home-heading') !== 'hidden'
    ui.homeDescriptions = read('gladoffice-home-descriptions') !== 'hidden'
  }
  if (categories.includes('home')) {
    ui.homeLayout++
    const sort = await platform.settings.get<string | null>('shell.recentSort', null)
    recent.sort = sort === 'name' ? 'name' : 'date'
  }
  if (categories.includes('appearance')) {
    const stored = read('gladoffice-theme')
    if ((stored === 'dark' || stored === 'light') && stored !== theme.effective) toggleTheme()
    const lang = read('gladoffice-lang')
    if (lang && isLang(lang) && lang !== currentLang()) await changeLanguage(lang)
  }
  if (categories.includes('offline'))
    chooseOfflineMode(read('gladoffice-offline-mode') === 'full' ? 'full' : 'light', {
      start: false,
    })
}

/** the recent files after documents were restored */
export const showRestored = (): Promise<void> => refreshRecent()
