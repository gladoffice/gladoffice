// SPDX-License-Identifier: Apache-2.0
// Content script entry, on GladOffice's own origin only (the manifest's matches).
import { createContentScript, type ContentApi } from './content'

createContentScript({
  // the window itself: readPageEvent compares event.source with it
  window: window as unknown as ContentApi['window'],
  connect: (name) => chrome.runtime.connect({ name }),
  alive: () => {
    try {
      return !!chrome.runtime?.id
    } catch {
      return false
    }
  },
  state: () => ({ title: document.title, focused: document.hasFocus() }),
  onStateChange: (listener) => {
    window.addEventListener('focus', listener)
    window.addEventListener('blur', listener)
    document.addEventListener('visibilitychange', listener)
    // the shell retitles the tab as documents open and close
    new MutationObserver(listener).observe(document.head ?? document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
    })
  },
  visible: () => document.visibilityState === 'visible',
})
