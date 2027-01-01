// SPDX-License-Identifier: Apache-2.0
// The QR code tool (docs/spec/tools.md, QR code): a code made is read again, from its file and by
// the camera. The camera is Chromium's fake one, which plays a film written here.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const folder = join(process.env.TMPDIR ?? tmpdir(), `gladoffice-tools-qr-${process.pid}`)
mkdirSync(folder, { recursive: true })
const film = join(folder, 'camera.y4m')

/** a film of one grey frame with the code in its middle; the camera plays it again and again */
function writeFilm(size: number, dark: Set<string>) {
  const [width, height, scale] = [640, 480, 8]
  const luma = Buffer.alloc(width * height, 150)
  const [left, top] = [(width - size * scale) / 2, (height - size * scale) / 2]
  for (let y = 0; y < size * scale; y++)
    for (let x = 0; x < size * scale; x++) {
      const module = `${Math.floor(x / scale)} ${Math.floor(y / scale)}`
      luma[Math.floor(top + y) * width + Math.floor(left + x)] = dark.has(module) ? 20 : 230
    }
  const frame = [Buffer.from('FRAME\n'), luma, Buffer.alloc((width * height) / 2, 128)]
  writeFileSync(
    film,
    Buffer.concat([
      Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\n`),
      ...frame,
    ]),
  )
}
writeFilm(0, new Set())

test.use({
  launchOptions: [
    async ({ browserName }, use) =>
      use(
        browserName === 'chromium'
          ? {
              executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
              args: [
                '--use-fake-ui-for-media-stream',
                '--use-fake-device-for-media-stream',
                `--use-file-for-fake-video-capture=${film}`,
              ],
            }
          : {},
      ),
    { scope: 'worker' },
  ],
})

const code = (page: Page) => page.locator('[data-qr-code]')
const found = (page: Page) => page.locator('[data-qr-found]')

test('a code saved as PNG or SVG is read again from its file', async ({ page }, testInfo) => {
  await page.goto('/#/tools/qr')
  const text = '图书馆 – Grüße, 東京'
  await page.getByLabel('Type or paste it here').fill(text)
  await expect(code(page)).toBeVisible()
  const files: string[] = []
  for (const name of ['Save PNG', 'Save SVG']) {
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name }).click()
    const file = testInfo.outputPath((await download).suggestedFilename())
    await (await download).saveAs(file)
    files.push(file)
  }
  expect(readFileSync(files[1]!, 'utf8')).toContain('<svg')

  await page.getByRole('tab', { name: 'Read' }).click()
  for (const file of files) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose picture' }).click()
    await (await chooser).setFiles(file)
    await expect(found(page)).toHaveText(text)
    // the next one is not taken for this one
    await page.getByRole('tab', { name: 'Make' }).click()
    await page.getByRole('tab', { name: 'Read' }).click()
    await expect(found(page)).toHaveCount(0)
  }
})

test('the camera reads a code, then stops, and nothing leaves the device', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'a fake camera is Chromium’s')
  await page.goto('/#/tools/qr')
  await page.getByLabel('Type or paste it here').fill('https://example.com/you')
  await expect(code(page)).toBeVisible()
  const shape = await code(page).evaluate((svg: SVGSVGElement) => ({
    size: svg.viewBox.baseVal.width,
    path: svg.querySelector('path')!.getAttribute('d')!,
  }))
  const dark = [...shape.path.matchAll(/M(\d+) (\d+)/g)].map(([, x, y]) => `${x} ${y}`)
  writeFilm(shape.size, new Set(dark))

  const origin = new URL(page.url()).origin
  const away: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/^(?:data|blob):$/.test(url.protocol)) return
    if (url.origin !== origin || request.method() !== 'GET') away.push(request.url())
  })
  await page.evaluate(() => {
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    const tracks: MediaStreamTrack[] = []
    Object.assign(window, { tracks })
    navigator.mediaDevices.getUserMedia = async (asked) => {
      const stream = await ask(asked)
      tracks.push(...stream.getTracks())
      return stream
    }
  })
  const states = () =>
    page.evaluate(() =>
      (window as unknown as { tracks: MediaStreamTrack[] }).tracks.map((track) => track.readyState),
    )

  await page.getByRole('tab', { name: 'Read' }).click()
  expect(await states()).toEqual([])
  await page.getByRole('button', { name: 'Use camera' }).click()
  const link = found(page).getByRole('link')
  await expect(link).toHaveAttribute('href', 'https://example.com/you')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(page.locator('[data-qr-camera]')).toHaveCount(0)
  expect(await states()).toEqual(['ended'])
  expect(away).toEqual([])
  expect(page.context().pages()).toHaveLength(1)
})
