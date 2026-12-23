// SPDX-License-Identifier: Apache-2.0
import { type Locator, type Page } from '@playwright/test'

/**
 * Presses Cancel in the page the moment the image editor's notice shows a percentage, and keeps
 * what happened in order: the text, then 'cancel'. The work runs in a worker, which the slowed
 * page does not slow: it can end before a press from the test arrives.
 */
export async function cancelAtPercentage(page: Page, root: Locator) {
  await root.locator('.pe-notice').evaluate((notice) => {
    const events: string[] = ((window as { longEvents?: string[] }).longEvents = [])
    new MutationObserver(() => {
      const text = notice.textContent ?? ''
      if (events.length || !/^Filling… \d+\s?%$/.test(text)) return
      events.push(text)
      const cancel = notice.parentElement!.querySelector<HTMLButtonElement>('[data-pe-long-cancel]')
      events.push(cancel ? 'cancel' : 'no cancel')
      cancel?.click()
    }).observe(notice, { childList: true, characterData: true, subtree: true })
  })
  return () => page.evaluate(() => (window as { longEvents?: string[] }).longEvents)
}
