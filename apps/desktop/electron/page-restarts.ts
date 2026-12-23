// SPDX-License-Identifier: Apache-2.0
// How often a page whose process died opens again by itself (desktop-electron.md, A page whose
// process died): a document that kills the page each time must not keep it opening for ever.

const WINDOW_MS = 10 * 60 * 1000
const LIMIT = 2

export class PageRestarts {
  private times: number[] = []

  /** Whether the page opens again unasked; false: the user is asked, and counting starts anew. */
  unasked(now: number): boolean {
    this.times = this.times.filter((time) => now - time < WINDOW_MS)
    if (this.times.length >= LIMIT) {
      this.times = []
      return false
    }
    this.times.push(now)
    return true
  }
}
