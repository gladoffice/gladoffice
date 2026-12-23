// SPDX-License-Identifier: Apache-2.0
// One AI at a time (docs/spec/ai.md, One AI at a time): this app's AI, an outside AI over the
// live connection, or none. One value, kept in localStorage.
import { platform } from '@gladoffice/platform'
import { untrack } from 'svelte'
import { extensionSaidReady } from '../page-bridge-listener'
import { agentSettingsRead } from './agent-dock.svelte'
import { pageBridge } from './page-bridge.svelte'
import { ai } from './workspace/state.svelte'

type AiInUse = 'app' | 'outside' | 'none'

const KEY = 'gladoffice.ai.inUse'

/** `unreadable`: at startup none (site data blocked: no AI, and the app still opens). */
function saved(unreadable: AiInUse | undefined = 'none'): AiInUse | undefined {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'app' || value === 'outside' ? value : undefined
  } catch {
    return unreadable
  }
}
/** A choice made in this page that the storage could not keep: coming back keeps it. */
let unsaved = false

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
/** The bridge's way to end its outside sessions when this app's AI is in use. */
export function onAppChosen(end: () => void): void {
  endOutside = end
}

/** The gate of the panel's Send: this app's AI in use, and no outside call still finishing. */
const appAiOpen = (): boolean => ai.available && !pageBridge.finishing

/** Hands `appAiOpen` to the settings' gate and tells it each change (main.ts). */
export function gateAppAi(gate: (open: () => boolean) => () => void): void {
  const changed = gate(appAiOpen)
  $effect.root(() => {
    $effect(() => {
      appAiOpen()
      // the listeners it reaches read and write state of their own
      untrack(changed)
    })
  })
}

/** Copy prompt hands its work to an outside AI; any other app AI ends the outside sessions. */
const settle = () => {
  ai.available = state.usable && aiInUse() === 'app'
  if (ai.available && !ai.prompt) endOutside()
}

let returning = 0
/**
 * Another window's save, Forget or choice takes effect when this one comes back (docs/spec/ai.md,
 * Other windows). `read` takes the remembered settings and answers whether they are usable; the
 * choice is read after them, and only then both apply, as a save and a switch here would.
 */
export function applyStoredOnReturn(read: () => Promise<boolean>): void {
  const applyStored = async () => {
    returning += 1
    const usable = await read().catch(() => state.usable)
    returning -= 1
    if (!unsaved) state.chosen = saved(state.chosen)
    setUsable(usable)
  }
  addEventListener('focus', () => void applyStored())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void applyStored()
  })
}

/** Whether the AI settings hold a usable configuration (main.ts, on every settings change). */
export function setUsable(usable: boolean): void {
  state.usable = usable
  // a change heard while returning applies with the choice read after it
  if (returning) return
  settle()
  agentSettingsRead(ai.available)
}

let refreshed: Promise<unknown> = Promise.resolve()
/** main.ts: the settings refresh running now, which a choice after a save waits for. */
export function settingsRefresh(running: Promise<unknown>): void {
  refreshed = running
}
/** "Use these settings" passed: this app's AI, once the saved settings apply (Copy prompt too). */
export const chooseAppWhenApplied = (): void => void refreshed.then(() => chooseAi('app'))

export function chooseAi(which: 'app' | 'outside'): void {
  state.chosen = which
  try {
    localStorage.setItem(KEY, which)
    unsaved = false
  } catch {
    unsaved = true // the choice lasts this page load
  }
  settle()
}
