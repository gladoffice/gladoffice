// SPDX-License-Identifier: Apache-2.0
// The Install dialog's test helpers (docs/spec/shell.md, Install): a small offline plan, its
// files served by the page's routes, Chromium's install prompt, and the dialog opened from the Download button.
import { expect, type Page, type Route } from '@playwright/test'

export const MB = 1024 * 1024
/** the build's plan, made small: three heavy files of 20, 10 and 10 MB over a 50 MB light install */
export const plan = {
  light: 50 * MB,
  files: [
    { path: 'convert/writer.test/wasm.0.aaaa.gz', bytes: 20 * MB },
    { path: 'pdf/tessdata/test/eng.traineddata.gz', bytes: 10 * MB },
    { path: 'cutout/test/u2netp_fp16.onnx', bytes: 10 * MB },
  ],
}

/** Serve the plan and its files; the converter's piece waits until `release` is called. */
export async function mockPlan(page: Page, { failOnce }: { failOnce?: string } = {}) {
  const requested: string[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/offline-plan.json', (route) => route.fulfill({ json: plan }))
  for (const { path, bytes } of plan.files)
    await page.route(`**/${path}`, async (route: Route) => {
      requested.push(path)
      if (path === failOnce && requested.filter((one) => one === path).length === 1)
        return route.abort('connectionreset')
      if (path.startsWith('convert/')) await held
      await route.fulfill({ body: Buffer.alloc(bytes), contentType: 'application/octet-stream' })
    })
  // The specs block the service worker so the routes see every request, yet the full
  // download is done only once the caches hold the plan (offline-mode.svelte.ts): the page
  // stores each plan file it fetched, as the worker would.
  await page.evaluate(
    (paths) => {
      const own = window.fetch.bind(window)
      const planned = (url: string) => paths.some((path) => url.endsWith(`/${path}`))
      window.fetch = async (input, init) => {
        const response = await own(input, init)
        const url = input instanceof Request ? input.url : String(input)
        if (response.ok && planned(url))
          await (await caches.open('e2e-worker')).put(url, response.clone())
        return response
      }
    },
    plan.files.map((file) => file.path),
  )
  return { requested, release }
}

/** Chromium's install prompt, as the browser would fire it */
export async function offerPrompt(page: Page) {
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => {
        ;(window as unknown as { prompted: number }).prompted =
          ((window as unknown as { prompted?: number }).prompted ?? 0) + 1
        return Promise.resolve()
      },
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    })
    window.dispatchEvent(event)
  })
}

/** The top bar's Download & storage button: the Install dialog, open */
export async function openFromDownload(page: Page) {
  const button = page.locator('#download-button')
  // a link to the dialog's address (docs/spec/shell.md, Install › Address)
  await expect(button).toHaveAttribute('href', '#/install')
  await button.click()
  const dialog = page.getByRole('dialog', { name: 'Download & storage' })
  await expect(dialog).toBeVisible()
  return dialog
}
