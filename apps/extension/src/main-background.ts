// SPDX-License-Identifier: Apache-2.0
// Background entry: Chrome's service worker, Firefox's background script.
import { createBackground } from './background'

createBackground({
  connectNative: (name) => chrome.runtime.connectNative(name),
  onConnect: (listener) => chrome.runtime.onConnect.addListener(listener),
  lastError: () => chrome.runtime.lastError?.message,
  ...(DEV ? { log: (...args: unknown[]) => console.debug('[gladoffice bridge]', ...args) } : {}),
})
