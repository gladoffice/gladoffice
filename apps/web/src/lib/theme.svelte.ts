// SPDX-License-Identifier: Apache-2.0
import { tick } from 'svelte'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { THEME_KEY } from '../settings/stored-keys'
import { setTheme } from '../protocol'

type ThemeChoice = 'light' | 'dark' | 'system'
// The reader's explicit choice lives in localStorage so it applies before the
// first paint. Until they choose, GladOffice follows the system setting.

function storedTheme(): ThemeChoice {
  const value = readLocalPref(THEME_KEY)
  return value === 'light' || value === 'dark' ? value : 'system'
}

const darkScheme = window.matchMedia('(prefers-color-scheme: dark)')
const initialChoice = storedTheme()
let choice = $state(initialChoice)
let systemDark = $state(darkScheme.matches)
darkScheme.addEventListener('change', () => (systemDark = darkScheme.matches))
setTheme(initialChoice)

export const theme = {
  /** 'system' until the reader picks one (editors receive `effective`). */
  get choice(): ThemeChoice {
    return choice
  },
  get effective(): 'light' | 'dark' {
    return choice === 'dark' || (choice !== 'light' && systemDark) ? 'dark' : 'light'
  },
}

let reveal: typeof import('./theme-reveal').revealTheme | undefined
/** Fetches the switch's growing circle, after the first paint (main.ts). */
export const loadThemeReveal = () =>
  import('./theme-reveal').then(({ revealTheme }) => (reveal = revealTheme))

/**
 * The two-state toggle: remember the opposite of what is showing now. The new theme
 * spreads from `origin` (the toggle), or from the window's centre; before the circle's code
 * is in, it switches at once.
 */
export function toggleTheme(origin?: Element | null): void {
  chooseTheme(theme.effective === 'dark' ? 'light' : 'dark', origin)
}

export function chooseTheme(next: 'light' | 'dark', origin?: Element | null): void {
  const apply = async () => {
    choice = next
    setTheme(choice)
    // private modes may refuse storage; the choice still applies to this visit
    writeLocalPref(THEME_KEY, choice)
    // the shell's effects send the theme to the editors
    await tick()
  }
  if (reveal) reveal(next, apply, origin)
  else void apply()
}
