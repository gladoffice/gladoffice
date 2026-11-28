// SPDX-License-Identifier: Apache-2.0
/* global document, window, revealTheme */
export function installSiteTheme(themeKey, readThemeChoice) {
  const root = document.documentElement
  const scheme = window.matchMedia('(prefers-color-scheme: dark)')
  let choice = readThemeChoice()
  function apply() {
    const dark = choice === 'dark' || (choice !== 'light' && scheme.matches)
    root.dataset.theme = dark ? 'dark' : 'light'
    const button = document.getElementById('theme-button')
    if (button) {
      button.hidden = false
      button.setAttribute('aria-label', button.dataset[dark ? 'darkLabel' : 'lightLabel'])
      button.title = button.dataset[dark ? 'darkTitle' : 'lightTitle']
    }
    // its twin in the site links' menu on a phone, labelled by CSS
    for (const item of document.querySelectorAll('[data-theme-item]')) item.hidden = false
  }
  apply()
  scheme.addEventListener('change', apply)
  document.addEventListener('DOMContentLoaded', () => {
    apply()
    const toggle = (event) => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark'
      revealTheme(
        next,
        async () => {
          choice = next
          try {
            window.localStorage.setItem(themeKey, choice)
          } catch {
            // The toggle still works for this visit.
          }
          apply()
        },
        event.currentTarget,
      )
    }
    for (const control of [
      document.getElementById('theme-button'),
      ...document.querySelectorAll('[data-theme-item]'),
    ])
      control.addEventListener('click', toggle)
  })
}
