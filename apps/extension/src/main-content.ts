// SPDX-License-Identifier: Apache-2.0
// Content script entry, on GladOffice's own origin only (the manifest's matches).
import type { WindowMessageEvent } from '@gladoffice/bridge-protocol'
import { createContentScript } from './content'

createContentScript({
  window: {
    location: window.location,
    postMessage: (message, targetOrigin) => window.postMessage(message, targetOrigin),
    addEventListener: (type, listener) =>
      window.addEventListener(type, (event) => listener(event as WindowMessageEvent)),
  },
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
