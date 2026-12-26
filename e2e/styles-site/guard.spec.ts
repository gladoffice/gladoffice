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
    // no page of the site: a --local-assets build's own policy stops pictures of other origins
    await p.goto('about:blank')
    // the live site would answer 404
    const ours = 'https://img0.gladoffice.com/no-such-picture.webp'
    const answered = p.waitForResponse(ours)
    await p.evaluate((src) => {
      new Image().src = src
    }, ours)
    expect((await answered).status()).toBe(204)
    const other = 'https://example.com/'
    await expect(p.goto(other)).rejects.toThrow()
    expect(foreign).toEqual([other])
    expect(all).toEqual(expect.arrayContaining([ours, other]))
  }
  await context.close()
})
