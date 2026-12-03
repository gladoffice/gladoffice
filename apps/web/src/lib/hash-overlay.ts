// SPDX-License-Identifier: Apache-2.0
/**
 * A view or dialog with its own address over the shell: the music library
 * (docs/spec/music-library.md, Shell), the Install dialog (docs/spec/shell.md, Install ›
 * Address) and the Settings dialog (shell.md, Settings › Address). Opened from a control it adds a history entry, so Back closes it; closed, it
 * returns to the address it was opened over; opened by its address (a link, a reload, an
 * edited address) it has no entry of its own and closing it replaces the address with the one
 * it shows over.
 */
/**
 * Go `steps` entries back and resolve once the browser has landed there (its popstate),
 * however long the traversal takes: nothing that follows may act on the entry left.
 */
export function back(steps = 1): Promise<void> {
  if (steps < 1) return Promise.resolve()
  return new Promise((done) => {
    addEventListener('popstate', () => done(), { once: true })
    if (steps === 1) history.back()
    else history.go(-steps)
  })
}

export function hashOverlay(isOwn: (hash: string) => boolean) {
  /** the address it was opened over, and whether opening it added a history entry */
  let returnTo = '#/home'
  let ownEntry = false
  return {
    /** A control opened it: `address` becomes the address, in a history entry of its own. */
    pushed(address: string): void {
      if (isOwn(location.hash)) return
      returnTo = location.hash || '#/home'
      history.pushState(null, '', address)
      ownEntry = true
    },
    /** Its address opened it, over the view whose address is `under`. */
    followed(under: string): void {
      returnTo = under
      ownEntry = false
    },
    /**
     * It closed: Back to the address it was opened over, or that address in its place. The
     * promise resolves once Back has landed (or at once).
     */
    closed(): Promise<void> {
      const goBack = isOwn(location.hash) && ownEntry
      if (isOwn(location.hash) && !ownEntry) history.replaceState(null, '', returnTo)
      ownEntry = false
      return goBack ? back() : Promise.resolve()
    },
    /** It gave way without a history step: its entry becomes the address it was opened over. */
    replaced(): void {
      if (isOwn(location.hash)) history.replaceState(null, '', returnTo)
      ownEntry = false
    },
    /**
     * It closed on `address`: Back when that is the address it was opened over, else its
     * entry becomes `address` (a library item inserted into another tab than its opener's).
     */
    closedOn(address: string): Promise<void> {
      if (isOwn(location.hash) && address !== returnTo) {
        history.replaceState(null, '', address)
        ownEntry = false
        return Promise.resolve()
      }
      return this.closed()
    },
    /** Another address took its place (Back, Forward): nothing to restore. */
    left(): void {
      ownEntry = false
    },
  }
}
