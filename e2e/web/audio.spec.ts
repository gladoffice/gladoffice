// SPDX-License-Identifier: Apache-2.0
// The Audio editor (docs/spec/audio.md): a new document from Home, and a WAV that opens,
// loses a part, gets it back with Undo and saves as FLAC that the browser decodes.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { writeWav } from '../../packages/audio-core/src/wav'
import { COMMON_SFX } from '@gladoffice/music-core/sfx-ids'
import { fallbackFileApis, openFile, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the Audio tab's page editor, once it shows its File row */
async function audioEditor(page: Page) {
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root).toBeVisible()
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  return root
}

test("Home's Audio card opens an empty editor", async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.audio').click()
  const root = await audioEditor(page)
  await expect(root.locator('.au-track')).toHaveCount(1)
  await expect(root.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expect(root.locator('.au-time')).toHaveText('0:00.000')
})

test('a built-in sound effect goes in as a clip and undo takes it out', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.audio').click()
  const root = await audioEditor(page)
  const length = root.getByRole('toolbar', { name: 'Playback' })
  await expect(length).toContainText('Length 0:00.000')
  await root.getByRole('button', { name: 'Sound effects', exact: true }).click()
  const pop = root.getByRole('dialog', { name: 'Sound effects' })
  await expect(pop.locator('[data-sfx]')).toHaveCount(COMMON_SFX.length)
  // a preview leaves the document as it is
  await pop.getByRole('button', { name: 'Play Chime', exact: true }).click()
  await expect(root.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await pop.locator('[data-sfx="whoosh"] [data-sfx-insert]').click()
  await expect(pop).toHaveCount(0)
  // the empty track holds the sound now, as a clip drawn like any other
  await expect(root.locator('.au-track')).toHaveCount(1)
  await expect(length).not.toContainText('Length 0:00.000')
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(length).toContainText('Length 0:00.000')
  await expect(undo).toBeDisabled()
})

// Home's Audio card count (docs/spec/libraries.md, 2 and 4): the sound effects library at
// `#/sound-lib`, as many sounds as the count says; a sound chosen from Home is a new Audio tab
test("Home's sound effects count opens the sound effects library", async ({ page }) => {
  await page.goto('/#/home')
  const count = page.locator('.create-slot:has(.create-card.audio) a.card-templates')
  await expect(count).toHaveText(/^[\d,]+ sounds$/)
  await expect(count).toHaveAttribute('href', '#/sound-lib')
  const n = Number((await count.textContent())!.split(' ')[0]!.replace(/,/g, ''))
  await count.click()
  const sounds = page.locator('#library-dialog')
  await expect(sounds).toHaveAttribute('data-library', 'sounds')
  await expect(sounds.locator('[data-sound-library-status]')).toHaveText(
    `${n.toLocaleString('en')} sounds`,
  )
  await sounds.locator('[data-sound-library-search]').fill('chime')
  await sounds.locator('[data-sound="chime"] [data-sound-choose]').click()
  await expect(sounds).toHaveCount(0)
  // one new Audio tab with the sound in it
  const root = await audioEditor(page)
  await expect(page.locator('.tab.audio')).toHaveCount(1)
  await expect(root.getByRole('toolbar', { name: 'Playback' })).not.toContainText('Length 0:00.000')
})

test('a WAV opens, cuts a part, undoes and saves as FLAC', async ({ page }, testInfo) => {
  const rate = 44100
  const tone = Float32Array.from(
    { length: rate * 2 },
    (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate),
  )
  const path = testInfo.outputPath('tone.wav')
  await writeFile(path, writeWav([tone, tone], rate))
  await page.goto('/')
  await openFile(page, path)
  const root = await audioEditor(page)
  const wave = root.locator('canvas.au-wave')
  const box = (await wave.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeDisabled()
  await root.getByRole('button', { name: 'Cut', exact: true }).click()
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(root.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled()
  const { bytes } = await saveDownload(page, testInfo, 'tone.flac', 'flac')
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('fLaC')
  // the browser decodes it to the whole two seconds
  const seconds = await page.evaluate(
    async (data) => {
      const context = new OfflineAudioContext(1, 1, 44100)
      return (await context.decodeAudioData(new Uint8Array(data).buffer)).duration
    },
    [...bytes],
  )
  expect(seconds).toBeCloseTo(2, 2)
})

test('one track fills the height, the ruler seeks, Zoom to fit, and Save As MP3 at 128 kbit/s', async ({
  page,
}, testInfo) => {
  const rate = 44100
  const tone = Float32Array.from(
    { length: rate * 2 },
    (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate),
  )
  const path = testInfo.outputPath('fit.wav')
  await writeFile(path, writeWav([tone, tone], rate))
  await page.goto('/')
  await openFile(page, path)
  const root = await audioEditor(page)
  // the only track takes the free height (docs/spec/audio.md, View)
  const wave = (await root.locator('canvas.au-wave').boundingBox())!
  expect(wave.height).toBeGreaterThan(200)
  await expect(root.getByRole('toolbar', { name: 'Playback' })).toContainText('Length 0:02.000')
  await root.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await root.getByRole('button', { name: 'Zoom to fit', exact: true }).click()
  // a quarter of the way along the ruler is about half a second in
  const ruler = (await root.getByRole('img', { name: 'Time ruler' }).boundingBox())!
  await page.mouse.click(ruler.x + ruler.width / 4, ruler.y + ruler.height / 2)
  await expect(root.locator('.au-time')).toHaveText(/^0:00\.[45]\d\d$/)
  const { bytes } = await saveDownload(page, testInfo, 'fit.mp3', 'mp3', 128)
  // the first audio frame after the Info frame: MPEG-1 layer III at 128 kbit/s (index 9)
  const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
  const info = Math.floor((144 * kbps[bytes[2]! >> 4]! * 1000) / rate) + ((bytes[2]! >> 1) & 1)
  expect(kbps[bytes[info + 2]! >> 4]).toBe(128)
})

// a touch screen's larger buttons fold nearly the whole toolbar: 47 rows
test.describe('on a touch phone', () => {
  test.use({ viewport: { width: 390, height: 798 }, hasTouch: true })

  test('audio: the last command of the folded toolbar can be reached on a phone', async ({
    page,
  }) => {
    await page.goto('/')
    await page.locator('.create-card.audio').click()
    const root = await audioEditor(page)
    await root.getByRole('button', { name: 'More', exact: true }).tap()
    const menu = root.getByRole('menu', { name: 'More', exact: true })
    const last = menu.getByRole('menuitem').last()
    await expect(last).not.toBeInViewport()
    const box = (await menu.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(798)
    await menu.hover()
    // Firefox goes one page of the menu at most for each turn of the wheel
    await expect(async () => {
      await page.mouse.wheel(0, 5000)
      await expect(last).toBeInViewport({ ratio: 1, timeout: 1000 })
    }).toPass()
  })
})

test('audio: the Sound effects popover stays in the window on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.locator('.create-card.audio').click()
  const root = await audioEditor(page)
  await root.getByRole('button', { name: 'Sound effects', exact: true }).click()
  const pop = root.getByRole('dialog', { name: 'Sound effects' })
  await expect(pop.locator('[data-sfx]')).toHaveCount(COMMON_SFX.length)
  const box = (await pop.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
})

// docs/spec/audio.md, Editor: one row that folds its trailing groups into More
test('audio: the toolbar stays one row and folds into More on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.locator('.create-card.audio').click()
  const root = await audioEditor(page)
  const row = root.locator('.gladoffice-file-row')
  await expect(row).toHaveCount(1)
  // nothing in the row reaches past the window, and it is one control high
  const height = (await row.boundingBox())!.height
  expect(height).toBeLessThan(60)
  const overflow = await row.evaluate((el) =>
    [...el.querySelectorAll('*')].some(
      (child) => child.getBoundingClientRect().right > innerWidth + 0.5,
    ),
  )
  expect(overflow).toBe(false)
  const more = row.locator('.gladoffice-toolbar-more')
  await expect(more).toBeVisible()
  await more.click()
  const menu = row.locator('.gladoffice-toolbar-more-wrap .gladoffice-menu')
  await menu.getByRole('menuitem', { name: 'Zoom to fit', exact: true }).click()
  await expect(menu).toHaveCount(0)
  // wide again: every group is back and More goes
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(more).toBeHidden()
  await expect(root.locator('[data-toolbar-group]:not([hidden])')).toHaveCount(5)
})
