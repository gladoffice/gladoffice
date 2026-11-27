// SPDX-License-Identifier: Apache-2.0
// Trace image (docs/spec/svg-editor.md, Trace image): the image's right-click menu opens the
// dialog, which traces in a worker and inserts one group per colour.
import { writeFile } from 'node:fs/promises'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { editor, fallbackFileApis, featureSvg, featureSvgOff, openFile } from './helpers'

test.skip(!featureSvg, featureSvgOff)
test.setTimeout(180_000)

/** a small flat logo drawn by the page (the repository holds no test pictures), as a PNG data URL */
async function logo(page: Page): Promise<string> {
  await page.goto('/')
  return page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 400
    const c = canvas.getContext('2d')!
    c.fillStyle = '#f4efe6'
    c.fillRect(0, 0, 400, 400)
    c.fillStyle = '#16284c'
    c.beginPath()
    c.roundRect(30, 30, 340, 340, 60)
    c.fill()
    c.fillStyle = '#f4efe6'
    c.beginPath()
    c.arc(200, 165, 95, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#e8552d'
    c.beginPath()
    c.arc(200, 165, 65, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#ffc83d'
    c.beginPath()
    for (const [x, y] of [
      [200, 100],
      [220, 150],
      [274, 153],
      [232, 186],
      [246, 238],
      [200, 209],
      [154, 238],
      [168, 186],
      [126, 153],
      [180, 150],
    ])
      c.lineTo(x!, y!)
    c.fill()
    return canvas.toDataURL('image/png')
  })
}

/** compressed bytes the dialog may fetch: its code, strings, worker and tracer */
const BUDGET = 260_000

function drawing(href: string, width: number, height: number) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n` +
      `  <image id="pic" x="0" y="0" width="${width}" height="${height}" href="${href}"/>\n` +
      '</svg>\n',
  )
}

async function openDrawing(page: Page, path: string, bytes: Buffer): Promise<Locator> {
  await page.goto('/')
  await writeFile(path, bytes)
  await openFile(page, path)
  return editor(page, 'svg')
}

async function openTrace(svg: Locator) {
  await svg.locator('.artboard [data-node-id="pic"]').click({ button: 'right' })
  await svg.getByRole('menuitem', { name: 'Trace image…' }).click()
  const dialog = svg.page().locator('[data-trace-dialog]')
  await expect(dialog).toBeVisible({ timeout: 60_000 })
  return dialog
}

const traced = (dialog: Locator) =>
  expect(dialog.locator('[data-trace-stats]')).toContainText('nodes', { timeout: 60_000 })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Trace image turns the picture into one group per colour, as one undo step', async ({
  page,
}, testInfo) => {
  const svg = await openDrawing(
    page,
    testInfo.outputPath('logo.svg'),
    drawing(await logo(page), 400, 400),
  )
  const dialog = await openTrace(svg)
  await traced(dialog)
  await dialog.locator('[data-trace-apply]').click()
  await expect(dialog).toBeHidden()
  await svg.getByRole('tab', { name: 'Layers' }).click()
  await expect(svg.locator('.layer-row', { hasText: 'Traced image' })).toBeVisible()
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(svg.locator('.layer-row', { hasText: 'Traced image' })).toHaveCount(0)
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(1)
})

test('the trace chunk loads only when the dialog opens and stays within its size budget', async ({
  page,
}, testInfo) => {
  const loaded: { url: string; bytes: number }[] = []
  page.on('response', async (response) => {
    if (!/\.(js|wasm|css)(\?|$)/.test(response.url())) return
    const length = Number(
      (await response.allHeaders())['content-length'] ?? (await response.body()).length,
    )
    loaded.push({ url: response.url(), bytes: length })
  })
  const svg = await openDrawing(
    page,
    testInfo.outputPath('logo.svg'),
    drawing(await logo(page), 400, 400),
  )
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(1)
  // its modules and chunks are named trace…: trace-dialog, trace-worker, trace.wasm
  const isTrace = (url: string) => /^trace/i.test(new URL(url).pathname.split('/').pop()!)
  expect(loaded.filter((r) => isTrace(r.url))).toEqual([])
  const before = loaded.length
  const dialog = await openTrace(svg)
  await traced(dialog)
  const opened = loaded.slice(before)
  expect(opened.some((r) => isTrace(r.url) && /\.wasm/.test(r.url))).toBe(true)
  const bytes = opened.reduce((sum, r) => sum + r.bytes, 0)
  testInfo.annotations.push({ type: 'trace bytes', description: String(bytes) })
  // the dev server serves every module on its own: the budget is the build's
  if (!opened.some((r) => r.url.includes('/@fs/'))) expect(bytes).toBeLessThan(BUDGET)
})

test('Trace image makes no network request', async ({ page }, testInfo) => {
  const svg = await openDrawing(
    page,
    testInfo.outputPath('logo.svg'),
    drawing(await logo(page), 400, 400),
  )
  const origin = new URL(page.url()).origin
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  const dialog = await openTrace(svg)
  await traced(dialog)
  // everything it fetched is the app's own code from its own origin
  expect(
    requests.filter(
      (url) => !url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:'),
    ),
  ).toEqual([])
  // a settings change traces again with no request at all
  requests.length = 0
  await dialog.locator('[data-trace-setting="layers"]').selectOption('cutout')
  await expect(dialog.locator('[data-trace-stats]')).not.toHaveAttribute('data-trace-busy', '')
  await traced(dialog)
  expect(requests.filter((url) => !url.startsWith('data:') && !url.startsWith('blob:'))).toEqual([])
})

test('a traced picture never exceeds the node warning limit without saying so', async ({
  page,
}, testInfo) => {
  const svg = await openDrawing(
    page,
    testInfo.outputPath('logo.svg'),
    drawing(await logo(page), 400, 400),
  )
  const dialog = await openTrace(svg)
  await traced(dialog)
  await expect(dialog.locator('[data-trace-many-nodes]')).toHaveCount(0)
  await dialog.getByText('Advanced').click()
  await dialog.getByRole('spinbutton', { name: 'Warn above (nodes)' }).fill('100')
  await dialog.getByRole('spinbutton', { name: 'Warn above (nodes)' }).press('Enter')
  await expect(dialog.locator('[data-trace-many-nodes]')).toContainText('more than 100', {
    timeout: 60_000,
  })
})

test('a 4000 px picture is scaled to the quality limit and the dialog says so', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const big = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 4000
    canvas.height = 2000
    const context = canvas.getContext('2d')!
    context.fillStyle = '#f4efe6'
    context.fillRect(0, 0, 4000, 2000)
    context.fillStyle = '#2b59c3'
    context.beginPath()
    context.arc(2000, 1000, 700, 0, Math.PI * 2)
    context.fill()
    return canvas.toDataURL('image/png')
  })
  const svg = await openDrawing(page, testInfo.outputPath('big.svg'), drawing(big, 400, 200))
  const dialog = await openTrace(svg)
  await traced(dialog)
  await expect(dialog.locator('[data-trace-scaled]')).toContainText('1600 × 800')
  await expect(dialog.locator('[data-trace-scaled]')).toContainText('4000 × 2000')
})

test('Cancel stops the worker within a second', async ({ page }, testInfo) => {
  const svg = await openDrawing(
    page,
    testInfo.outputPath('logo.svg'),
    drawing(await logo(page), 400, 400),
  )
  const worker = page.waitForEvent('worker', (w) => /trace|worker/i.test(w.url()))
  const dialog = await openTrace(svg)
  const traceWorker = await worker
  const closed = new Promise<number>((resolve) =>
    traceWorker.on('close', () => resolve(Date.now())),
  )
  const start = Date.now()
  await dialog.locator('[data-trace-cancel]').click()
  await expect(dialog).toBeHidden()
  expect((await closed) - start).toBeLessThan(1000)
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(1)
})
