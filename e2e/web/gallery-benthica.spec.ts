// SPDX-License-Identifier: Apache-2.0
import { expect, test, type TestInfo } from '@playwright/test'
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

// An optional static preview serves the exact exports over HTTP for focused reviews.
const previewDir = process.env.GLADOFFICE_BENTHICA_PREVIEW_DIR
const exportUrl = (info: TestInfo, file: string) =>
  previewDir
    ? new URL(file, process.env.GLADOFFICE_TEST_URL).href
    : pathToFileURL(info.outputPath(file)).href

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
  for (const [i, html] of pages.entries()) {
    const file = i === 0 ? 'index.html' : `${t.pages[i].id}.html`
    writeFileSync(info.outputPath(file), html)
    if (previewDir) writeFileSync(join(previewDir, file), html)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(exportUrl(info, 'index.html'))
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
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await expect(depth).toHaveText('200.0')
  await page.evaluate(() => scrollTo(0, 0))
  await expect(depth).toHaveText('0.0')
})

test('Benthica remains readable at every export width with reduced motion', async ({
  page,
}, info) => {
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const file of ['index', 'twilight', 'midnight', 'hadal']) {
      await page.goto(exportUrl(info, `${file}.html`))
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

test('Benthica shows the depth tape and sonar captions while reading a chapter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  const track = page.locator('[data-el-id="tape-track"]')
  const depth = page.locator('[data-el-id="hud-depth"]')
  await expect(depth).toHaveText('0.0')
  await expect(page.locator('[data-el-id="hud-instruments"]')).toBeInViewport()
  await expect(page.locator('[data-el-id="surface-eyebrow"]')).toContainText('ARCHIVE COPY 47-B')
  await expect(page.locator('[data-el-id="surface-fix"]')).toContainText('HATCH SEALED 06:12')
  const start = (await track.boundingBox())!.y
  const index = await page.locator('[data-el-id="tape-index"]').boundingBox()
  expect(index!.y + index!.height / 2).toBeCloseTo(450, 0)
  await page.getByText('BEGIN DESCENT', { exact: false }).click()
  await page.locator('[data-el-id="entry-2-card"]').scrollIntoViewIfNeeded()
  await expect
    .poll(async () => Number((await depth.innerText()).replaceAll(',', '')))
    .toBeGreaterThan(0)
  await expect.poll(async () => (await track.boundingBox())!.y).not.toBe(start)
  const reading = Number((await depth.innerText()).replaceAll(',', ''))
  const tick = Math.round(reading / 100) * 100
  const label = await page.locator(`[data-el-id="tape-label-${tick}"]`).boundingBox()
  expect(Math.abs(label!.y + label!.height / 2 - (450 + (tick - reading) * 1.15))).toBeLessThan(3)

  await page.keyboard.press('End')
  await page.locator('[data-el-id="chapter-nav"]').getByText('TWILIGHT', { exact: true }).click()
  const sonar = page.locator('[data-el-id="sonar-mesopelagic-label"]')
  await expect(sonar).toHaveText('SONAR — ZONE BOUNDARY · MESOPELAGIC')
  await expect(sonar).toBeInViewport()
  await expect(page.locator('[data-el-id="tape-contact-612"]')).toBeAttached()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await expect(sonar).toBeVisible()
  await expect(page.locator('[data-el-id="entry-5-body"]')).toContainText('Siphonophore')
  await page.locator('[data-el-id="entry-5-card"]').evaluate((e) => {
    const r = e.getBoundingClientRect()
    scrollTo(0, scrollY + r.top + r.height / 2 - innerHeight * 0.55)
  })
  await expect
    .poll(async () =>
      Number((await page.locator('[data-el-id="hud-depth"]').innerText()).replaceAll(',', '')),
    )
    .toBeCloseTo(612, 0)

  await page.setViewportSize({ width: 768, height: 700 })
  const tabletIndex = await page.locator('[data-el-id="tape-index"]').boundingBox()
  expect(tabletIndex!.y + tabletIndex!.height / 2).toBeCloseTo(350, 0)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('[data-el-id="depth-tape"]')).toBeHidden()
  await expect(page.locator('[data-el-id="hud-depth"]')).toBeInViewport()
})
