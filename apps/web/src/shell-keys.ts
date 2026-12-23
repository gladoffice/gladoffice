// SPDX-License-Identifier: Apache-2.0
// The shell's own keys (docs/spec/shell.md, Keyboard shortcuts): Open, Save, Save As,
// Print, the command palette and, in the app only, File › New. An editor frame forwards
// the same keys from inside it (editor-runtime.ts).
import { platform } from '@gladoffice/platform'
import { activeTab, fileMenuNew, openFiles, saveTab } from './lib/workspace.svelte'
import { ui } from './lib/ui.svelte'

export function shellKeydown(event: KeyboardEvent): void {
  // an editor that handled the key itself (Code's own Ctrl+P) wins
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return
  const key = event.key.toLowerCase()
  const tab = activeTab()
  if (key === 'o') {
    event.preventDefault()
    void openFiles()
  } else if (key === 's' && tab) {
    event.preventDefault()
    if (tab.mounted) void saveTab(tab, event.shiftKey)
    else if (!tab.failure) tab.saveOnMount = event.shiftKey
  } else if (key === 'p' && !event.shiftKey && tab) {
    // the active editor prints, not the shell
    event.preventDefault()
    tab.send({ type: 'print' })
  } else if (key === 'k') {
    event.preventDefault()
    ui.paletteOpen = true
  } else if (key === 'n' && !event.shiftKey && platform.app && tab) {
    // File › New's key, which only the app receives (docs/spec/shell.md, Keys a browser keeps)
    event.preventDefault()
    void fileMenuNew(tab, false)
  }
}
