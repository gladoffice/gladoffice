// SPDX-License-Identifier: Apache-2.0
// One AI at a time (docs/spec/ai.md, One AI at a time): this app's AI, an outside AI over the
// live connection, or none. One value, kept in localStorage.
import { platform } from '@gladoffice/platform'
import { untrack } from 'svelte'
import { extensionSaidReady } from '../page-bridge-listener'
import { pageBridge } from './page-bridge.svelte'
import { ai } from './workspace/state.svelte'

type AiInUse = 'app' | 'outside' | 'none'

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
/** The bridge's way to end its outside sessions when this app's AI is in use. */
export function onAppChosen(end: () => void): void {
  endOutside = end
}

/** The provider gate: this app's AI in use, and no outside call still finishing. */
export const appAiOpen = (): boolean => ai.available && !pageBridge.finishing

/** Calls `changed` whenever `appAiOpen` may have changed. */
export function watchAppAi(changed: () => void): void {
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
    const usable = await read().catch(() => false)
    returning -= 1
    state.chosen = saved()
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
  if (!returning) settle()
}

export function chooseAi(which: 'app' | 'outside'): void {
  state.chosen = which
  try {
    localStorage.setItem(KEY, which)
  } catch {
    // not kept: the choice lasts this page load
  }
  settle()
}
