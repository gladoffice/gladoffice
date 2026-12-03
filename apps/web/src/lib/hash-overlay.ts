// SPDX-License-Identifier: Apache-2.0
/**
 * A view or dialog with its own address over the shell: the music library
 * (docs/spec/music-library.md, Shell), the Install dialog (docs/spec/shell.md, Install ›
 * Address), the Settings dialog (shell.md, Settings › Address) and the picture, SVG asset
 * and sound libraries. Opened from a control it adds a history entry, so Back closes it;
 * closed, it returns to the address it was opened over; opened by its address (a link, a
 * reload, an edited address) it has no entry of its own and closing it replaces the address
 * with the one it shows over. Every history step goes through the shell's queue
 * (history-queue.ts), so none acts on an entry a Back is still leaving.
 */
import { historyBack, historyStep } from './history-queue'

export function hashOverlay(isOwn: (hash: string) => boolean) {
  /** the address it was opened over, and whether opening it added a history entry */
  let returnTo = '#/home'
  let ownEntry = false
  /** Back to the address it was opened over, or that address in its place (in a queue step) */
  const leave = (): Promise<void> => {
    let landed = Promise.resolve()
    if (isOwn(location.hash)) {
      if (ownEntry) landed = historyBack()
      else history.replaceState(null, '', returnTo)
    }
    ownEntry = false
    return landed
  }
  return {
    /** A control opened it: `address` becomes the address, in a history entry of its own. */
    pushed(address: string): void {
      void historyStep(() => {
        if (isOwn(location.hash)) return
        returnTo = location.hash || '#/home'
        history.pushState(null, '', address)
        ownEntry = true
      })
    },
    /** Its address opened it, over the view whose address is `under`. */
    followed(under: string): void {
      returnTo = under
      ownEntry = false
    },
    /** It closed: resolves once its Back has landed (or at once). */
    closed(): Promise<void> {
      let landed = Promise.resolve()
      return historyStep(() => (landed = leave())).then(() => landed)
    },
    /** It gave way without a history step: its entry becomes the address it was opened over. */
    replaced(): void {
      void historyStep(() => {
        if (isOwn(location.hash)) history.replaceState(null, '', returnTo)
        ownEntry = false
      })
    },
    /**
     * It closed on `address`: Back when that is the address it was opened over, else its
     * entry becomes `address` (a library item inserted into another tab than its opener's).
     */
    closedOn(address: string): Promise<void> {
      let landed = Promise.resolve()
      return historyStep(() => {
        if (isOwn(location.hash) && address !== returnTo) {
          history.replaceState(null, '', address)
          ownEntry = false
        } else landed = leave()
      }).then(() => landed)
    },
    /** Another address took its place (Back, Forward): nothing to restore. */
    left(): void {
      ownEntry = false
    },
  }
}
