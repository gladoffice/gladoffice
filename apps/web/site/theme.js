// SPDX-License-Identifier: Apache-2.0
/* global document, window, revealTheme */
;(() => {
  const root = document.documentElement
  const scheme = window.matchMedia('(prefers-color-scheme: dark)')
  let choice
  try {
    choice = window.localStorage.getItem('gladoffice-theme')
  } catch {
    // Local files and private modes may refuse storage.
  }
  function apply() {
    const dark = choice === 'dark' || (choice !== 'light' && scheme.matches)
    root.dataset.theme = dark ? 'dark' : 'light'
    const button = document.getElementById('theme-button')
    if (button) {
      button.hidden = false
      button.setAttribute('aria-label', button.dataset[dark ? 'darkLabel' : 'lightLabel'])
      button.title = button.dataset[dark ? 'darkTitle' : 'lightTitle']
    }
  }
  apply()
  scheme.addEventListener('change', apply)
  document.addEventListener('DOMContentLoaded', () => {
    apply()
    document.getElementById('theme-button').addEventListener('click', (event) => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark'
      revealTheme(
        next,
        async () => {
          choice = next
          try {
            window.localStorage.setItem('gladoffice-theme', choice)
          } catch {
            // The toggle still works for this visit.
          }
          apply()
        },
        event.currentTarget,
      )
    })
  })
})()
