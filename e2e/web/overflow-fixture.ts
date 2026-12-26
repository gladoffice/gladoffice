// SPDX-License-Identifier: Apache-2.0
// The page of an overflow walk (docs/testing/overflow.md): the dev server's app with the text
// variants in place of two languages, at a desktop's or a phone's width.
import { resolve } from 'node:path'
import { test as base, type Browser, type Page } from '@playwright/test'
import { fallbackFileApis } from './helpers'
import { prepare, root, serveVariants, type Prepared } from './overflow-variants'
import type { Part } from './overflow-walk'

export const out = resolve(process.env.GLADOFFICE_OVERFLOW_OUT ?? resolve(root, '../tmp/overflow'))
/** the most time for one editor at one width; 0 shows each only as it opens */
export const minutes = Number(process.env.GLADOFFICE_OVERFLOW_MINUTES ?? 13)
export const widths = [1280, 390]
const only = process.env.GLADOFFICE_OVERFLOW_KINDS?.split(',').filter(Boolean) ?? []
/** whether this run is to walk the editor or page */
export const wanted = ({ id }: { id: string }) => !only.length || only.includes(id)
/**
 * Whether this shard (`2/5`) runs the next test of a file: every fifth one, as Playwright's own
 * shards are neighbours, and one would get all the large editors.
 */
export function dealt(): () => boolean {
  const [shard = 1, of = 1] = (process.env.GLADOFFICE_OVERFLOW_SHARD || '1/1')
    .split('/')
    .map(Number)
  let n = 0
  return () => n++ % of === shard - 1
}

export const test = base.extend<object, { prepared: Prepared }>({
  prepared: [
    async ({ browser }, use) => use(await prepare(browser, resolve(out, 'cache'))),
    { scope: 'worker', timeout: 5 * 60_000 },
  ],
})

export async function openPage(browser: Browser, prepared: Prepared, width: number): Promise<Page> {
  test.setTimeout((minutes + 10) * 60_000)
  const phone = width === 390
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    viewport: { width, height: phone ? 844 : 800 },
    isMobile: phone,
    hasTouch: phone,
    acceptDownloads: false,
    // a service worker would answer for the dictionaries past the test's route
    serviceWorkers: 'block',
  })
  await serveVariants(context, prepared)
  const page = await context.newPage()
  page.on('popup', (popup) => void popup.close().catch(() => undefined))
  // an edited document asks before it is left
  page.on('dialog', (dialog) => {
    const answer = dialog.type() === 'beforeunload' ? dialog.accept() : dialog.dismiss()
    void answer.catch(() => undefined)
  })
  page.on('filechooser', () => undefined)
  page.setDefaultTimeout(20_000)
  // the dev server compiles a page the first time it is asked for
  page.setDefaultNavigationTimeout(120_000)
  await fallbackFileApis(page)
  return page
}

/** leaves the app and forgets its stored tabs and files, which a new visit would open again */
export async function leave(page: Page): Promise<void> {
  const origin = new URL(page.url()).origin
  await page.goto('about:blank')
  if (origin === 'null') return
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' })
  await cdp.detach()
}

export function say(part: Part): void {
  console.log(
    `${part.editor} at ${part.width}: ${part.surfaces.length} surfaces, ${part.missed.length} not ` +
      `reached, ${part.finds.length} finds, ${Math.round(part.ms / 1000)} s; through a switch ` +
      `${part.switches.kept} stayed open, ${part.switches.closed.length} closed`,
  )
}
