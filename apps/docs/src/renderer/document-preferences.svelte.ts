// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.

/** The UI and page themes, from the shell's `data-theme`/`data-doc-theme` and the system. */
export function createDocumentTheme() {
  function uiDark() {
    const value = document.documentElement.dataset.theme
    return (
      value === 'dark' ||
      (value !== 'light' && (window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false))
    )
  }
  function documentDark() {
    const value = document.documentElement.dataset.docTheme
    return value === 'dark' || (value !== 'light' && uiDark())
  }
  let ui = $state(uiDark())
  let page = $state(documentDark())
  $effect(() => {
    const update = () => {
      ui = uiDark()
      page = documentDark()
    }
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    media?.addEventListener('change', update)
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-doc-theme'],
    })
    return () => {
      observer.disconnect()
      media?.removeEventListener('change', update)
    }
  })
  return {
    get uiDark() {
      return ui
    },
    get documentDark() {
      return page
    },
  }
}
