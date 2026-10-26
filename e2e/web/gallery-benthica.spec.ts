// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Template } from '../../packages/artboard/src/types'

declare global {
  interface Window {
    __exportHtml: (
      template: Template,
      options?: { responsive?: boolean },
    ) => Promise<{ kind: string; pages: string[] }>
  }
}

test.beforeEach(async ({ page }, info) => {
  const { inlineAssetsForRender } = await import(
    pathToFileURL(join(process.cwd(), 'packages/templates/tools/lib/browser.mjs')).href
  )
  const t = inlineAssetsForRender(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'packages/templates/templates/website-benthica-tg06.json'),
        'utf8',
      ),
    ),
  )
  t.kind = 'site'
  await page.goto(
    new URL('render.html', process.env.GLADOFFICE_RENDER_URL ?? 'http://127.0.0.1:4262/').href,
  )
  await page.waitForFunction(() => typeof window.__exportHtml === 'function')
  const { pages } = await page.evaluate(
    async (t) => window.__exportHtml(t, { responsive: true }),
    t,
  )
  for (const [i, html] of pages.entries())
    writeFileSync(info.outputPath(i === 0 ? 'index.html' : `${t.pages[i].id}.html`), html)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(pathToFileURL(info.outputPath('index.html')).href)
})

test('Benthica readers can begin the descent and continue through all four chapters', async ({
  page,
}) => {
  await page.getByText('BEGIN DESCENT', { exact: false }).click()
  await expect(page.locator('[data-el-id="epipelagic-title"]')).toBeInViewport()
  for (const [label, title] of [
    ['TWILIGHT', 'MESOPELAGIC'],
    ['MIDNIGHT', 'BATHYPELAGIC'],
    ['HADAL', 'HADAL'],
  ]) {
    await page.locator('[data-el-id="chapter-nav"]').getByText(label, { exact: true }).click()
    await expect(
      page.locator('[data-el-id$="-title"]').filter({ hasText: title }).first(),
    ).toBeVisible()
  }
  await page.locator('[data-el-id="entry-17-body"]').scrollIntoViewIfNeeded()
  await expect(page.locator('[data-el-id="entry-17-body"]')).toContainText(
    'The log ends where the light begins.',
  )
})

test('scrolling Benthica changes the archived depth reading', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  const depth = page.locator('[data-el-id="hud-depth"]')
  await expect(depth).toHaveText('0.0')
  await page.locator('[data-el-id="entry-3-card"]').scrollIntoViewIfNeeded()
  await expect
    .poll(async () => Number((await depth.innerText()).replaceAll(',', '')))
    .toBeGreaterThan(0)
  await page.locator('[data-el-id="credits-note"]').scrollIntoViewIfNeeded()
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await expect(depth).toHaveText('200.0')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(depth).toHaveText('200.0')
})

test('Benthica remains readable at every export width with reduced motion', async ({
  page,
}, info) => {
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const file of ['index', 'twilight', 'midnight', 'hadal']) {
      await page.goto(pathToFileURL(info.outputPath(`${file}.html`)).href)
      await page.evaluate(() => document.fonts.ready)
      expect(await page.locator('.al-pin').count()).toBe(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      )
      const body = page.locator('[data-el-id^="entry-"][data-el-id$="-body"]').last()
      await body.scrollIntoViewIfNeeded()
      await expect(body).toBeInViewport()
    }
  }
})
