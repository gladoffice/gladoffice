// SPDX-License-Identifier: Apache-2.0
// Background entry: Chrome's service worker, Firefox's background script.
import { createBackground } from './background'
import { AGENT_SETTINGS_KEY } from './options-model'

createBackground({
  connectNative: (name) => chrome.runtime.connectNative(name),
  onConnect: (listener) => chrome.runtime.onConnect.addListener(listener),
  lastError: () => chrome.runtime.lastError?.message,
  // the options page's settings: only this extension reads its storage
  agentSettings: () =>
    chrome.storage.local.get(AGENT_SETTINGS_KEY).then((stored) => stored[AGENT_SETTINGS_KEY]),
  onAgentSettingsChange: (listener) =>
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && AGENT_SETTINGS_KEY in changes) listener()
    }),
  openOptions: () => void chrome.runtime.openOptionsPage(),
  pageOrigins: ALLOWED_PAGE_ORIGINS,
  ...(DEV ? { log: (...args: unknown[]) => console.debug('[gladoffice bridge]', ...args) } : {}),
})
