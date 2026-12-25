// SPDX-License-Identifier: Apache-2.0
// The phone listen layout and the Tracks tab's mixer rows (docs/spec/music.md, Phone listen
// layout; Tracks in the panel › Mixer rows, Mix for; Accompaniment styles).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, openFile } from './helpers'

const sample = 'fixtures/music/morning-light.gladmusic'

test('music phone opens a score to listen, Edit switches to editing', async ({ browser }) => {
  test.setTimeout(180_000)
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  })
  const page = await context.newPage()
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  await expect(music.locator('.gladoffice-music')).toHaveClass(/listening/)
  // the transport and Edit show; the palette, the panel and the bar commands do not
  await expect(music.locator('.music-play')).toBeVisible()
  const edit = music.getByRole('button', { name: 'Edit', exact: true })
  await expect(edit).toBeVisible()
  await expect(music.locator('.music-palette')).toBeHidden()
  await expect(music.locator('.music-panel')).toBeHidden()
  await expect(music.getByRole('group', { name: 'Bars' })).toBeHidden()
  // a tap on the staff writes nothing
  const before = await music.locator('.music-system svg').first().innerHTML()
  await music.locator('.music-system').first().tap()
  await expect(music.locator('.music-system svg').first()).toHaveJSProperty('innerHTML', before)
  await edit.click()
  await expect(music.locator('.gladoffice-music')).not.toHaveClass(/listening/)
  await expect(music.locator('.music-palette')).toBeVisible()
  await expect(edit).toBeHidden()
  await context.close()
})

test('music phone: the Marks panel shows its note above the piano keyboard', async ({
  browser,
}) => {
  test.setTimeout(180_000)
  const context = await browser.newContext({
    viewport: { width: 390, height: 700 },
    hasTouch: true,
  })
  const page = await context.newPage()
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  await music.locator('[data-command="music.editScore"]').click()
  await music.locator('.music-toolbar').getByRole('button', { name: 'Marks' }).click()
  await music.locator('[data-command="music.pianoKeyboard"]').click()
  await expect(music.locator('.music-piano')).toBeVisible()
  await expect(music.locator('.music-marks-hint')).toBeInViewport({ ratio: 1 })
  await context.close()
})

test('music tracks are compact mixer rows with a section scope and styles', async ({ page }) => {
  test.setTimeout(180_000)
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/')
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const rows = music.locator('.music-track')
  await expect(rows.first()).toBeVisible()
  // eight tracks fit in well under the old 1700 px: about 60 px a row
  const box = await rows.first().boundingBox()
  expect(box!.height).toBeLessThan(80)
  const melody = music.locator('.music-track[data-track="melody"]')
  await melody.getByRole('button', { name: 'Track settings' }).click()
  await expect(melody.getByRole('button', { name: 'Delete the track' })).toBeVisible()
  // Mix for a section: the level reads 0 there
  // the shared Select: open the list, pick the row
  await music.getByRole('combobox', { name: 'Mix for' }).click()
  await music.getByRole('option', { name: 'Intro', exact: true }).click()
  await expect(melody.getByRole('slider', { name: 'Level' })).toHaveValue('0')
  // a style is offered for the 4/4 sample
  await expect(music.getByRole('combobox', { name: 'Accompaniment style' })).toBeVisible()
})
