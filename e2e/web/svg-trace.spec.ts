// SPDX-License-Identifier: Apache-2.0
// Trace image (docs/spec/svg-editor.md, Trace image): the image's right-click menu opens the
// dialog, which traces in a worker and inserts one group per colour.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import {
  editor,
  emulateConnection,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  openFile,
  repoRoot,
} from './helpers'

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

/** bytes the dialog may fetch, its text files unpacked: its code, strings, worker and tracer */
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

/** `beforeTrace` runs once the context menu is open, before Trace image is pressed */
async function openTrace(svg: Locator, beforeTrace?: () => Promise<void>) {
  await svg.locator('.artboard [data-node-id="pic"]').click({ button: 'right' })
  const item = svg.getByRole('menuitem', { name: 'Trace image…' })
  await expect(item).toBeVisible()
  await beforeTrace?.()
  await item.click()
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
  // on a metered connection the shell preloads nothing while the user is idle: the window
  // below counts only what pressing Trace fetched, however long a busy machine takes to settle
  await emulateConnection(page, { saveData: true })
  const loaded: { url: string; bytes: number }[] = []
  page.on('response', async (response) => {
    if (!/\.(js|wasm|css)(\?|$)/.test(response.url())) return
    // a response the page navigated away from has no body left to measure (and is no trace chunk)
    const length = Number(
      (await response.allHeaders())['content-length'] ??
        (await response.body().then(
          (body) => body.length,
          () => 0,
        )),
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
  const origin = new URL(page.url()).origin
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  // the budget is what pressing Trace downloads: the editor's own idle-time chunks and what
  // selecting the picture loads (layers, handles) come first, once nothing has loaded for a second
  let before = 0
  const dialog = await openTrace(svg, async () => {
    await page.waitForLoadState('networkidle')
    await expect
      .poll(
        async () => {
          const seen = loaded.length
          await page.waitForTimeout(1000)
          return loaded.length === seen
        },
        { timeout: 30_000 },
      )
      .toBe(true)
    before = loaded.length
  })
  await traced(dialog)
  // a response is listed once its size is read, which can be after the trace has used it
  await expect
    .poll(() => loaded.slice(before).some((r) => isTrace(r.url) && /\.wasm/.test(r.url)))
    .toBe(true)
  const opened = loaded.slice(before)
  // each file once: WebKit reports a preloaded module again as the import takes it from memory
  const sizes = new Map(opened.map((r) => [r.url, r.bytes]))
  const bytes = [...sizes.values()].reduce((sum, size) => sum + size, 0)
  testInfo.annotations.push({ type: 'trace bytes', description: String(bytes) })
  // the dev server serves every module on its own: the budget is the build's
  if (!opened.some((r) => r.url.includes('/@fs/'))) expect(bytes).toBeLessThan(BUDGET)
  // everything it fetched is the app's own code from its own origin
  expect(
    requests.filter(
      (url) => !url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:'),
    ),
  ).toEqual([])
  await dialog.locator('[data-trace-apply]').click()
  await expect(dialog).toBeHidden()
  await svg.getByRole('tab', { name: 'Layers' }).click()
  await expect(svg.locator('.layer-row', { hasText: 'Traced image' })).toBeVisible()
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(svg.locator('.layer-row', { hasText: 'Traced image' })).toHaveCount(0)
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(1)

  await openTrace(svg)
  await traced(dialog)
  // a settings change traces again without fetching anything for the trace (the app may
  // load its own idle-time chunks meanwhile)
  requests.length = 0
  // the shared Select: its trigger opens the list, a row picks
  await dialog.locator('[data-trace-setting="layers"]').click()
  await dialog.locator('[role="option"][data-value="cutout"]').click()
  await expect(dialog.locator('[data-trace-stats]')).not.toHaveAttribute('data-trace-busy', '')
  await traced(dialog)
  expect(
    requests.filter(
      (url) =>
        !url.startsWith('data:') &&
        !url.startsWith('blob:') &&
        (!url.startsWith(origin) || /trace/i.test(url)),
    ),
  ).toEqual([])
})

test('Keep text as text turns a line into a text layer, as one undo step', async ({
  page,
}, testInfo) => {
  const lato = resolve(repoRoot, 'packages/fonts/hosted/lato')
  const { faces } = JSON.parse(await readFile(resolve(lato, 'faces.json'), 'utf8')) as {
    faces: { weight: [number, number]; file: string }[]
  }
  // the regular's files, one a part of the alphabet: a letter is drawn from the one that has it
  const files = faces.filter((f) => f.weight[0] === 400).map((f) => resolve(lato, f.file))
  const fonts = await Promise.all(files.map(async (f) => (await readFile(f)).toString('base64')))
  await page.goto('/')
  const href = await page.evaluate(async (fonts) => {
    const names = fonts.map((_, i) => `Sign${i}`)
    for (const [i, font] of fonts.entries()) {
      const bytes = Uint8Array.from(atob(font), (c) => c.charCodeAt(0))
      document.fonts.add(await new FontFace(names[i]!, bytes).load())
    }
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 200
    const c = canvas.getContext('2d')!
    c.fillStyle = '#faf5e6'
    c.fillRect(0, 0, 400, 200)
    c.fillStyle = '#142878'
    c.font = `48px ${names.join(', ')}`
    c.fillText('Garden Party', 40, 110)
    return canvas.toDataURL('image/png')
  }, fonts)
  const svg = await openDrawing(page, testInfo.outputPath('sign.svg'), drawing(href, 400, 200))
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(1)
  const origin = new URL(page.url()).origin
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  const dialog = await openTrace(svg)
  await traced(dialog)
  expect(requests.filter((url) => /tess|traineddata/i.test(url))).toEqual([])

  const choice = dialog.locator('[data-trace-text]')
  await expect(choice).not.toBeChecked()
  await choice.click()
  await expect(dialog.locator('[data-trace-apply]')).toBeDisabled()
  await expect(dialog.locator('[data-trace-apply]')).toBeEnabled({ timeout: 120_000 })
  await expect(choice).toBeChecked()
  expect(requests.some((url) => /traineddata/i.test(url))).toBe(true)
  // our own origin, and our font site where the build has one
  const own = [origin, ...(process.env.GLADOFFICE_TEST_FONTS_URL?.split(',') ?? [])]
  expect(
    requests.filter((url) => /^https?:/.test(url) && !own.some((site) => url.startsWith(site))),
  ).toEqual([])
  await dialog.locator('[data-trace-apply]').click()
  await expect(dialog).toBeHidden()
  const text = svg.locator('.artboard text', { hasText: 'Garden Party' })
  await expect(text).toHaveAttribute('font-family', 'Lato')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(text).toHaveCount(0)
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(1)
})

test('a traced picture never exceeds the node warning limit without saying so', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  // eighty small triangles: a few hundred nodes, over the lowest limit (100)
  const triangles = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 400
    const c = canvas.getContext('2d')!
    c.fillStyle = '#f4efe6'
    c.fillRect(0, 0, 400, 400)
    for (let i = 0; i < 80; i++) {
      const x = 20 + (i % 10) * 38
      const y = 20 + Math.floor(i / 10) * 46
      c.fillStyle = ['#16284c', '#e8552d', '#2b9c6a'][i % 3]!
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + 26, y + 6)
      c.lineTo(x + 8, y + 30)
      c.fill()
    }
    return canvas.toDataURL('image/png')
  })
  const svg = await openDrawing(
    page,
    testInfo.outputPath('triangles.svg'),
    drawing(triangles, 400, 400),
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
  await dialog.locator('[data-trace-cancel]').click()
  // timed from the click's return (not the test driver's own wait to click)
  const start = Date.now()
  await expect(dialog).toBeHidden()
  // a worker closes only when it is ended: closing at all is the cancel; within a second is
  // its budget
  expectBudget(expect, 'Cancel to the worker closed, ms', (await closed) - start, 1000)
  await expect(svg.locator('.artboard [data-node-id="pic"]')).toHaveCount(1)
})
