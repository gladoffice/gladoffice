// SPDX-License-Identifier: Apache-2.0
// A module of its own, apart from page-editors.ts: the hidden editor frames (hidden-editor.ts)
// need the page, not the page editors' loaders, and importing those from there cut page-editors
// out of the shell's entry into a chunk of its own (1.7 KB more initial JavaScript, 2026-12-16).

/**
 * The editor frame's page. Under a service worker it names this shell's entry script, so a
 * window still on the previous release after another window took an update gets that
 * release's editor, not one that speaks to a newer shell (architecture.md, Service worker).
 */
export function editorPageUrl(): string {
  const url = new URL('editor.html', document.baseURI)
  const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src
  const worker = navigator.serviceWorker?.controller
  // the mobile app's worker (sw.js?sites) leaves its own pages to the app
  if (entry && worker && !new URL(worker.scriptURL).searchParams.has('sites'))
    url.searchParams.set('shell', new URL(entry).pathname)
  return url.href
}
