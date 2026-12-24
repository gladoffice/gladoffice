// SPDX-License-Identifier: Apache-2.0
// The window's close, however it is asked for (the shell's Close button, Alt+F4, the macOS
// window button, the taskbar, quitting): while the page has armed the guard, every request is
// held and the page is told once, so unsaved changes are asked about and a git version a
// save is still making is made first (desktop-electron.md, Unsaved changes on close;
// git-folder.md, Saving). The page then closes the window itself.

/** Longer than the page's own wait (10 s), so the page decides when it can. */
export const FALLBACK_MS = 12_000

export class CloseGuard {
  private armed = false
  private closing = false

  arm(): void {
    this.armed = true
  }

  /**
   * 'pass' closes now; 'first' is held, tells the page and starts the fallback; 'held' is
   * a later request (Alt+F4 twice), held too: the page's own close destroys the window,
   * which asks nothing. 'ask', for an installer, tells the page and starts no fallback: a page
   * behind the print dialog is only busy, and the installer waits or gives up.
   */
  request(forInstaller = false): 'pass' | 'first' | 'held' | 'ask' {
    if (!this.armed) return 'pass'
    if (this.closing) return 'held'
    if (forInstaller) return 'ask'
    this.closing = true
    return 'first'
  }

  /**
   * The page heard the request and asks the user about unsaved changes: a later request
   * (after Cancel) is sent to the page again.
   */
  answered(): void {
    this.closing = false
  }

  /** A reloaded page arms the guard again if it still needs it. */
  pageLoading(): void {
    this.armed = false
    this.closing = false
  }
}
