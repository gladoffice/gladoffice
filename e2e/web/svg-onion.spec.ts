// SPDX-License-Identifier: Apache-2.0
// The onion skin and motion paths of the SVG editor's Animate mode (docs/spec/svg-bones.md,
// Onion skin and motion paths), on the humanoid walk sample: the toggle shows ghosts under the
// artwork, scrubbing stays smooth, and the export is the same with them on.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import {
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  fileMenuItem,
  openFile,
  repoRoot,
} from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

async function exportAnimatedSvg(
  page: Page,
  svg: Locator,
  testInfo: TestInfo,
  name: string,
): Promise<string> {
  await fileMenuItem(page, /^Export…/)
  const dialog = svg.getByRole('dialog', { name: 'Export' })
  await dialog.getByRole('tab', { name: 'Animated SVG' }).click()
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download' }).click()
  const path = testInfo.outputPath(name)
  await (await download).saveAs(path)
  await expect(dialog).toBeHidden()
  return readFile(path, 'utf8')
}

test('onion skin shows ghosts under the artwork and leaves the export unchanged', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await openFile(page, resolve(repoRoot, 'apps/svg/samples/files/svg-character-walker.svg'))
  const svg = await editor(page, 'svg')
  const artboard = svg.getByRole('img', { name: /artboard/ })
  await expect(artboard).toBeVisible()
  // an animated document opens in Animate mode
  await expect(svg.getByRole('radio', { name: 'Animate' })).toHaveAttribute('aria-checked', 'true')

  const before = await exportAnimatedSvg(page, svg, testInfo, 'before.svg')

  // a few frames in, then View › Onion skin
  await artboard.click({ position: { x: 4, y: 4 } })
  for (let step = 0; step < 6; step += 1) await page.keyboard.press('.')
  await svg.getByRole('button', { name: 'View', exact: true }).click()
  const row = svg.getByRole('menuitemcheckbox', { name: /Onion skin/ })
  await expect(row).toHaveAttribute('aria-checked', 'false')
  await row.click()
  const ghosts = artboard.locator('.onion-skin .onion-ghost')
  await expect(ghosts).toHaveCount(4)
  await expect(artboard.locator('.onion-skin [data-node-id]')).toHaveCount(0)
  // the ghosts lie under the artwork: the skin comes before the first drawn node
  expect(
    await artboard.evaluate((element) => {
      const skin = element.querySelector('.onion-skin')!
      const first = element.querySelector('[data-node-id]')!
      return Boolean(skin.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)
    }),
  ).toBe(true)
  await expect(svg.getByRole('group', { name: 'Onion skin' })).toBeVisible()

  // scrubbing frame by frame stays smooth: the frame times while the playhead steps
  const frameTimes = await page.evaluate(async () => {
    const times: number[] = []
    let last = performance.now()
    let running = true
    const tick = (now: number) => {
      times.push(now - last)
      last = now
      if (running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    const target = document.querySelector('.gladoffice-svg .canvas-viewport')!
    for (let step = 0; step < 40; step += 1) {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: '.', bubbles: true }))
      await new Promise((done) => requestAnimationFrame(done))
    }
    running = false
    return times.slice(2)
  })
  const sorted = [...frameTimes].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  testInfo.annotations.push({
    type: 'scrub frame time',
    description: `median ${median.toFixed(1)} ms, worst ${sorted.at(-1)!.toFixed(1)} ms over ${sorted.length} frames`,
  })
  expect(median).toBeLessThan(50)
  await expect(ghosts).toHaveCount(4)

  // Shift+O hides them again; the export is the same with them on
  await artboard.click({ position: { x: 4, y: 4 } })
  await page.keyboard.press('Shift+O')
  await expect(artboard.locator('.onion-skin')).toHaveCount(0)
  await page.keyboard.press('Shift+O')
  await expect(ghosts).toHaveCount(4)
  const after = await exportAnimatedSvg(page, svg, testInfo, 'after.svg')
  expect(after).toBe(before)
  expect(after).not.toContain('onion')
})
