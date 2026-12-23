// SPDX-License-Identifier: Apache-2.0
// `test` for every spec of the style and Help sites: no page waits for a live site
// (docs/testing/e2e.md, Site modes).
import { test as base, type Browser, type Page } from '@playwright/test'

const OUTSIDE = /^https?:\/\/(?!127\.0\.0\.1[:/])/
const OURS = /^https:\/\/(?:[a-z0-9-]+\.)?gladoffice\.com\//

/**
 * In every context, those a test opens with `browser.newContext()` included, our picture, font
 * and thumbnail sites are answered empty and any other site is refused. A test's own
 * `page.route` comes first.
 */
export const test = base.extend<object, { browser: Browser }>({
  browser: [
    async ({ browser }, use) => {
      const open = browser.newContext.bind(browser)
      browser.newContext = async (options) => {
        const context = await open(options)
        await context.route(OUTSIDE, (route) =>
          OURS.test(route.request().url())
            ? route.fulfill({ status: 204, body: '' })
            : route.abort(),
        )
        return context
      }
      await use(browser)
    },
    { scope: 'worker' },
  ],
})

/** the URLs the page asks of other origins from now on; `ours` counts our own sites too */
export function outsideRequests(page: Page, { ours = false } = {}): string[] {
  const urls: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (OUTSIDE.test(url) && (ours || !OURS.test(url))) urls.push(url)
  })
  return urls
}
