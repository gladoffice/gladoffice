// SPDX-License-Identifier: Apache-2.0
// The rule of guard.ts itself (docs/testing/e2e.md, Site modes).
import { expect } from '@playwright/test'
import { outsideRequests, test } from './guard'

test('no page reaches a live site, in the test’s own context or in one it opens', async ({
  page,
  browser,
}) => {
  const context = await browser.newContext()
  for (const p of [page, await context.newPage()]) {
    const foreign = outsideRequests(p)
    const all = outsideRequests(p, { ours: true })
    await p.goto('/styles/calendar')
    // the live site would answer 404
    const ours = 'https://img0.gladoffice.com/no-such-picture.webp'
    const answered = p.waitForResponse(ours)
    await p.evaluate((src) => {
      new Image().src = src
    }, ours)
    expect((await answered).status()).toBe(204)
    // opened, not drawn: the page's own policy would stop the picture before guard.ts does
    const other = 'https://example.com/'
    await expect(p.goto(other)).rejects.toThrow()
    expect(foreign).toEqual([other])
    expect(all).toEqual(expect.arrayContaining([ours, other]))
  }
  await context.close()
})
