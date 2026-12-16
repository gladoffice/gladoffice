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
  // the dialog stays open after a download; Escape closes it once it is idle
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  return readFile(path, 'utf8')
}

interface ScrubCost {
  /** the work a step does before the browser may draw, ms per step (median of three rounds) */
  script: number
  /** the time from step to step, each waiting for the next animation frame, ms per step */
  wall: number
  /** the steps that changed the drawing, of 25 per round */
  moved: number
}

/**
 * Three rounds of a scrub from the start: 25 steps forward, one per animation frame (the walk
 * is 30 frames and a step past the end stays there).
 */
function scrubCost(page: Page): Promise<ScrubCost> {
  return page.evaluate(async () => {
    const target = document.querySelector('.gladoffice-svg .canvas-viewport')!
    const artwork = document.querySelector('.gladoffice-svg svg.artboard')!
    const nextFrame = () => new Promise((done) => requestAnimationFrame(done))
    const middle = (values: number[]) => values.sort((a, b) => a - b)[1]!
    // the drawing's own nodes (ghosts carry no node ids), cheap to read
    const pose = () =>
      [...artwork.querySelectorAll('[data-node-id]')]
        .map((node) => node.getAttribute('transform'))
        .join()
    const scripts: number[] = []
    const walls: number[] = []
    let moved = 25
    for (let round = 0; round < 3; round += 1) {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
      await nextFrame()
      await nextFrame()
      const start = performance.now()
      let script = 0
      let changed = 0
      for (let step = 0; step < 25; step += 1) {
        const before = pose()
        const stepStart = performance.now()
        target.dispatchEvent(new KeyboardEvent('keydown', { key: '.', bubbles: true }))
        await Promise.resolve()
        script += performance.now() - stepStart
        await nextFrame()
        if (pose() !== before) changed += 1
      }
      walls.push((performance.now() - start) / 25)
      scripts.push(script / 25)
      moved = Math.min(moved, changed)
    }
    return { script: middle(scripts), wall: middle(walls), moved }
  })
}

const summary = (cost: ScrubCost) =>
  `script ${cost.script.toFixed(1)} ms, step to step ${cost.wall.toFixed(1)} ms`

test('onion skin shows ghosts under the artwork and leaves the export unchanged', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await openFile(page, resolve(repoRoot, 'apps/svg/samples/files/svg-character-walker.svg'))
  const svg = await editor(page, 'svg')
  const artboard = svg.getByRole('img', { name: /artboard/ })
  await expect(artboard).toBeVisible()
  // an animated document opens in Animate mode
  await expect(svg.locator('[data-command="svg.mode.animate"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )

  const before = await exportAnimatedSvg(page, svg, testInfo, 'before.svg')

  // a scrub without the ghosts leaves the playhead frames in, then View › Onion skin
  await artboard.click({ position: { x: 4, y: 4 } })
  const withoutGhosts = await scrubCost(page)
  expect(withoutGhosts.moved).toBe(25)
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

  // scrubbing stays smooth: a step's work with the ghosts on is about that of the same scrub
  // without them, since the ghosts wait while the playhead moves (drawing them every step
  // measured 6–10 ms against 3–4 ms here); this machine's load moves both alike
  const withGhosts = await scrubCost(page)
  expect(withGhosts.moved).toBe(25)
  testInfo.annotations.push({ type: 'scrub, onion off', description: summary(withoutGhosts) })
  testInfo.annotations.push({ type: 'scrub, onion on', description: summary(withGhosts) })
  expect(withGhosts.script).toBeLessThanOrEqual(withoutGhosts.script * 1.4 + 1)
  // at rest the ghosts follow the playhead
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

  // a narrow window hides the timeline's field labels, but not Before and After
  await page.setViewportSize({ width: 900, height: 800 })
  const settings = svg.getByRole('group', { name: 'Onion skin' })
  for (const name of ['Before', 'After'])
    await expect(
      settings.locator('.timeline-setting > span').getByText(name, { exact: true }),
    ).toBeVisible()
  await expect(
    svg.locator('.timeline-settings > .timeline-setting > span:first-child').first(),
  ).toBeHidden()
})
