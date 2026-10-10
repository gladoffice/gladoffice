// SPDX-License-Identifier: Apache-2.0
import { platform } from '@gladoffice/platform'
import { setTheme } from '../protocol'

export type ThemeChoice = 'light' | 'dark' | 'system'
// The reader's explicit choice lives in localStorage so it applies before the
// first paint. Until they choose, GladOffice follows the system setting.
const themeKey = 'gladoffice-theme'

function storedTheme(): ThemeChoice {
  try {
    const value = localStorage.getItem(themeKey)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

const darkScheme = window.matchMedia('(prefers-color-scheme: dark)')
let choice = $state<ThemeChoice>(storedTheme())
let systemDark = $state(darkScheme.matches)
darkScheme.addEventListener('change', () => (systemDark = darkScheme.matches))
setTheme(choice)

export const theme = {
  /** 'system' until the reader picks one (editors receive `effective`). */
  get choice(): ThemeChoice {
    return choice
  },
  get effective(): 'light' | 'dark' {
    return choice === 'dark' || (choice !== 'light' && systemDark) ? 'dark' : 'light'
  },
}

/** Apply a theme without remembering it (startup migration, tests). */
export function applyTheme(next: ThemeChoice): void {
  choice = next
  setTheme(next)
}

/** The two-state toggle: remember the opposite of what is showing now. */
export async function toggleTheme(): Promise<void> {
  applyTheme(theme.effective === 'dark' ? 'light' : 'dark')
  try {
    localStorage.setItem(themeKey, choice)
  } catch {
    /* Private modes may refuse storage; the choice still applies to this visit. */
  }
  // Editor frames read the setting when they start.
  await platform.settings.set('theme', choice)
}

/** Earlier releases kept the choice only in browser settings storage. */
export async function migrateStoredTheme(): Promise<void> {
  if (choice !== 'system') return
  const saved = await platform.settings.get('theme', 'system')
  if (saved !== 'light' && saved !== 'dark') return
  applyTheme(saved)
  try {
    localStorage.setItem(themeKey, saved)
  } catch {
    /* Storage refused: keep the theme for this visit only. */
  }
}
