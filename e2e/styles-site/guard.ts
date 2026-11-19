// SPDX-License-Identifier: Apache-2.0
// The style site's request guard for its browser tests (docs/spec/styles-site.md, Acceptance):
// our picture, font and thumbnail sites are other origins, so their requests are answered
// empty, and a request to an origin that is not ours is aborted and reported.
import type { Page } from '@playwright/test'

const OURS = /^https:\/\/(?:[a-z0-9-]+\.)?gladoffice\.com\//

/** routes the page's requests; returns the foreign URLs it was refused */
export async function guard(page: Page): Promise<string[]> {
  const foreign: string[] = []
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('data:')) return route.continue()
    if (OURS.test(url)) return route.fulfill({ status: 204, body: '' })
    foreign.push(url)
    return route.abort()
  })
  return foreign
}
