// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.

/** The UI theme (the shell's `data-theme` and the system) and the page theme (`data-doc-theme`). */
export function createDocumentTheme() {
  function uiDark() {
    const value = document.documentElement.dataset.theme
    return (
      value === 'dark' ||
      (value !== 'light' && (window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false))
    )
  }
  // The page stays white like Word's in both UI themes (docs/spec/shell.md, UI
  // consistency): only an explicit dark document theme, or View › Dark Mode, darkens it.
  function documentDark() {
    return document.documentElement.dataset.docTheme === 'dark'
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
