// SPDX-License-Identifier: Apache-2.0
// Connections narrowed at startup (docs/spec/architecture.md): the shell's meta policy
// refuses a host that is on no list, and a provider's API host is still reached.
import { expect, test } from '@playwright/test'

// the routes below answer the page's own fetches: a service worker's fetch (after the
// reload it controls the page) passes Playwright's WebKit routing by and reaches the network
test.use({ serviceWorkers: 'block' })

test('the page refuses an unlisted host and still reaches the provider', async ({ page }) => {
  let provider = 0
  let unlisted = 0
  await page.route('https://api.anthropic.com/**', (route) => {
    provider++
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: '{"ok":true}',
    })
  })
  await page.route('https://unlisted.example/**', (route) => {
    unlisted++
    return route.fulfill({ status: 200, body: 'x' })
  })
  await page.goto('/')
  const content = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content')
  expect(content).toMatch(/^connect-src 'self' blob: /)
  expect(content).toContain('https://api.anthropic.com')

  const results = await page.evaluate(async () => {
    const attempt = (url: string) =>
      fetch(url, { method: 'POST', body: '{}' }).then(
        (r) => `ok ${r.status}`,
        () => 'refused',
      )
    return {
      provider: await attempt('https://api.anthropic.com/v1/messages'),
      unlisted: await attempt('https://unlisted.example/beacon'),
    }
  })
  expect(results).toEqual({ provider: 'ok 200', unlisted: 'refused' })
  expect(provider).toBe(1)
  expect(unlisted).toBe(0)

  // a host the user added works after a reload
  await page.evaluate(() =>
    localStorage.setItem(
      'gladoffice.ai.connectHosts',
      JSON.stringify(['https://unlisted.example']),
    ),
  )
  await page.reload()
  const after = await page.evaluate(() =>
    fetch('https://unlisted.example/beacon').then(
      (r) => `ok ${r.status}`,
      () => 'refused',
    ),
  )
  expect(after).toBe('ok 200')
})
