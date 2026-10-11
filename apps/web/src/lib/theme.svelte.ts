// SPDX-License-Identifier: Apache-2.0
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

/** The two-state toggle: remember the opposite of what is showing now. */
export function toggleTheme(): void {
  choice = theme.effective === 'dark' ? 'light' : 'dark'
  setTheme(choice)
  try {
    localStorage.setItem(themeKey, choice)
  } catch {
    /* Private modes may refuse storage; the choice still applies to this visit. */
  }
}
