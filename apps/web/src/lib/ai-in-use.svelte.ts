// SPDX-License-Identifier: Apache-2.0
// One AI at a time (docs/spec/ai.md, One AI at a time): this app's AI, an outside AI over the
// live connection, or none. One value, kept in localStorage.
import { platform } from '@gladoffice/platform'
import { extensionSaidReady } from '../page-bridge-listener'
import { ai } from './workspace/state.svelte'

export type AiInUse = 'app' | 'outside' | 'none'

const KEY = 'gladoffice.ai.inUse'

function saved(): AiInUse | undefined {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'app' || value === 'outside' ? value : undefined
  } catch {
    return 'none' // site data blocked: no AI, and the app still opens
  }
}

const state = $state<{ chosen: AiInUse | undefined; usable: boolean }>({
  chosen: saved(),
  usable: false,
})

/** Nothing chosen yet: this app's AI once its configuration is usable. */
export const aiInUse = (): AiInUse =>
  state.chosen === 'outside' || state.chosen === 'none'
    ? state.chosen
    : state.usable
      ? 'app'
      : 'none'

/**
 * Both AIs are set up, so the key tab offers the choice: a usable configuration other than
 * Copy prompt, and the outside AI chosen or the GladOffice connector on this page.
 */
export const bothSetUp = (): boolean =>
  state.usable &&
  !ai.prompt &&
  (state.chosen === 'outside' || platform.app === 'desktop' || extensionSaidReady())

let endOutside = () => {}
/** The bridge's way to end its outside sessions when this app's AI is chosen. */
export function onAppChosen(end: () => void): void {
  endOutside = end
}

const settle = () => (ai.available = state.usable && aiInUse() === 'app')

/** Whether the AI settings hold a usable configuration (main.ts, on every settings change). */
export function setUsable(usable: boolean): void {
  state.usable = usable
  settle()
}

export function chooseAi(which: 'app' | 'outside'): void {
  state.chosen = which
  try {
    localStorage.setItem(KEY, which)
  } catch {
    // not kept: the choice lasts this page load
  }
  settle()
  if (which === 'app') endOutside()
}
