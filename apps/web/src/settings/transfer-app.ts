// SPDX-License-Identifier: Apache-2.0
/**
 * Export and Import settings in the app (docs/spec/shell.md, Settings › Back up): the
 * browser's and the platform's stores behind `TransferHost`, and what an import changes at
 * once on the screen. Loaded with the Settings dialog only.
 */
import { platform, type OfficeFile } from '@gladoffice/platform'
import { readLocalPref } from '@gladoffice/platform/local-pref'
import { markMotionLevel } from '@gladoffice/platform/motion-level'
import { setRegionMark } from '@gladoffice/platform/region'
import { isLang } from '@gladoffice/i18n'
import { setUpdateMode, updateInfo, type UpdateMode } from '../lib/desktop-updates'
import { chooseTheme, theme } from '../lib/theme.svelte'
import { changeLanguage } from '../lib/language-switch'
import { LANGUAGE_KEY } from '../language'
import { OFFLINE_MODE_KEY } from '../install-offer'
import { currentLang } from '../i18n/runtime.svelte'
import { hiddenHome, ui } from '../lib/ui.svelte'
import { recent, refreshRecent } from '../lib/workspace.svelte'
import { chooseOfflineMode } from '../lib/offline-mode.svelte'
import type { Category } from './transfer-keys'
import type { TransferHost } from './transfer'
import { THEME_KEY } from './stored-keys'

/** this browser (or the desktop app) as the export reads it and the import writes it */
export const appHost = (): TransferHost => ({
  // read on use: where the browser refuses storage itself, Settings still opens
  get local() {
    return localStorage
  },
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
  readFile: (id) => platform.files.get(id),
  // the platform gives an added file an id of its own
  async addFile(file: OfficeFile) {
    const { id } = await platform.files.fromFile(
      new File([file.bytes as Uint8Array<ArrayBuffer>], file.name, {
        type: file.mimeType,
        lastModified: file.lastModified,
      }),
    )
    // an opened file may do without its copy; a restored document is that copy
    const reason = platform.files.notKept?.(id)
    if (reason) throw reason
    return id
  },
  putRecovery: (file) => platform.autosave.put(file),
  hasDocument: async (id) =>
    !!(await platform.files.get(id).catch(() => undefined)) ||
    !!(await platform.autosave.get(id).catch(() => undefined)),
  newId: () => crypto.randomUUID(),
})

/** What an import shows at once: theme, language, Home, the recent files' sort, offline use. */
export async function applyOnScreen(categories: readonly Category[]): Promise<void> {
  if (categories.includes('settings')) {
    ui.homeHeading = !hiddenHome('heading')
    ui.homeDescriptions = !hiddenHome('descriptions')
    // a Region choice storage refused earlier in the visit gives way to the imported one,
    // Region default included (shell.md, Settings › Region)
    setRegionMark('region', undefined)
    // the icons' hover motion follows an imported Motion choice (shell.md, Icon hover motion)
    markMotionLevel(null)
  }
  if (categories.includes('home')) {
    ui.homeLayout++
    const sort = await platform.settings.get<string | null>('shell.recentSort', null)
    recent.sort = sort === 'name' ? 'name' : 'date'
  }
  if (categories.includes('appearance')) {
    const stored = readLocalPref(THEME_KEY)
    if ((stored === 'dark' || stored === 'light') && stored !== theme.choice) chooseTheme(stored)
    const lang = readLocalPref(LANGUAGE_KEY)
    if (lang && isLang(lang) && lang !== currentLang()) await changeLanguage(lang)
  }
  if (categories.includes('offline'))
    chooseOfflineMode(readLocalPref(OFFLINE_MODE_KEY) === 'full' ? 'full' : 'light', {
      start: false,
    })
}

/** the recent files after documents were restored */
export const showRestored = (): Promise<void> => refreshRecent()
