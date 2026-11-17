// SPDX-License-Identifier: Apache-2.0
// Escape in the show's full screen (docs/spec/editors/presentation.md, Interactive slides ›
// Escape in full screen). Where the browser has the Keyboard Lock API (Chromium, Edge) the
// show locks Escape while it is full screen, so a short press reaches the page and holding
// it leaves full screen; elsewhere the browser keeps Escape and the page only sees full
// screen end.

interface KeyboardLockApi {
  lock(keys?: string[]): Promise<void>
  unlock(): void
}

/**
 * The browser's Keyboard Lock, when it has one. Only a top-level page may lock keys, and the
 * slides editor runs in a same-origin frame of the shell: it asks through the top window's
 * navigator (its own where the top is another origin, which the browser then refuses).
 */
const keyboard = (): KeyboardLockApi | undefined => {
  let nav: Navigator | undefined
  try {
    nav = globalThis.top?.navigator
  } catch {
    // a top window of another origin
  }
  const kb = (nav ?? globalThis.navigator) as { keyboard?: Partial<KeyboardLockApi> } | undefined
  const api = kb?.keyboard
  return typeof api?.lock === 'function' && typeof api.unlock === 'function'
    ? (api as KeyboardLockApi)
    : undefined
}

/** the show's Escape lock: asked for in full screen, released when full screen or the show ends */
export class EscapeLock {
  /** the browser granted the lock: the page sees Escape in full screen */
  held = false
  #wanted = false
  #kb: KeyboardLockApi | undefined

  lock(): void {
    const kb = keyboard()
    if (!kb || this.#wanted) return
    this.#wanted = true
    this.#kb = kb
    try {
      kb.lock(['Escape']).then(
        () => {
          if (this.#wanted) this.held = true
          // released before the browser answered
          else this.#release(kb)
        },
        () => undefined,
      )
    } catch {
      this.#wanted = false
    }
  }

  unlock(): void {
    const kb = this.#kb
    this.#kb = undefined
    this.#wanted = false
    this.held = false
    if (kb) this.#release(kb)
  }

  #release(kb: KeyboardLockApi): void {
    try {
      kb.unlock()
    } catch {
      // nothing to release
    }
  }
}

/**
 * Escape pressed in the show with no input focused (an input's own Escape only leaves it):
 * without the lock it ends the show at once; with the lock the show waits for the key's
 * release, so that holding it (the browser leaves full screen) never ends the show.
 */
export const showEscapeDown = (locked: boolean, repeat: boolean): 'end' | 'wait' | 'none' =>
  !locked ? 'end' : repeat ? 'none' : 'wait'

/** Escape released: a short press (full screen still on) ends the show */
export const showEscapeUp = (waiting: boolean, fullScreen: boolean): boolean =>
  waiting && fullScreen

/**
 * Full screen ended. With the lock that was a held Escape: the show goes on in the window.
 * Without it the browser took Escape: with an input focused that press leaves the input and
 * the show goes on; otherwise it ends the show.
 */
export const fullScreenLeft = (
  locked: boolean,
  inInput: boolean,
): 'keep' | 'leave-input' | 'end' => (locked ? 'keep' : inInput ? 'leave-input' : 'end')
