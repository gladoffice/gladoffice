// SPDX-License-Identifier: Apache-2.0
// Music marks (docs/spec/music.md, Editing marks): the Marks tab adds a slur, a trill
// and pizz. to selected notes; the saved file holds them, and undo takes them back.
import { expect, test, type Page } from '@playwright/test'
import { parseMusicFile, type NoteEvent } from '@gladoffice/music-core'
import { editor, fallbackFileApis, openFile, saveDownload } from './helpers'

const sample = 'fixtures/music/morning-light.gladmusic'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** bar 1 of section a's melody in a saved file */
const barOne = (bytes: Buffer): NoteEvent[] =>
  parseMusicFile(bytes).sections.find((s) => s.id === 'a')!.bars[0]!.notes.melody!

async function clickNote(
  page: Page,
  music: Awaited<ReturnType<typeof editor>>,
  n: number,
  shift = false,
) {
  const notes = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-notehead')
  await notes.nth(n).scrollIntoViewIfNeeded()
  const box = (await notes.nth(n).boundingBox())!
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  if (shift) await page.keyboard.up('Shift')
}

test('music marks: slur, trill and pizz. are saved and undone', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })

  // A, bar 1: notes 1 to 3 (the intro's two whole rests come first on the staff)
  await clickNote(page, music, 2)
  await clickNote(page, music, 4, true)
  await expect(music.locator('.music-status')).toContainText('A, bar 1, note 1')
  await music.locator('.music-toolbar').getByRole('button', { name: 'Marks' }).click()
  const marks = music.locator('.music-marks')
  await marks.getByRole('button', { name: 'Add slur' }).click()
  await expect(music.locator('.vf-music-slur')).not.toHaveCount(0)
  // the shared Selects: open the list, pick the row; the trigger carries the value
  const ornament = marks.getByRole('combobox', { name: 'Ornament' })
  await ornament.click()
  await marks.locator('[role="option"][data-value="trill"]').click()
  await marks.getByRole('combobox', { name: 'pizz. / arco' }).click()
  await marks.locator('[role="option"][data-value="pizz"]').click()
  await expect(ornament).toHaveAttribute('value', 'trill')

  const saved = barOne((await saveDownload(page, testInfo, 'marks.gladmusic')).bytes)
  expect(saved[0]).toMatchObject({ slur: { start: [1] }, orn: { type: 'trill' }, tech: 'pizz' })
  expect(saved[1]!.orn).toEqual({ type: 'trill', upper: 78 })
  expect(saved[2]).toMatchObject({ slur: { end: [1] }, orn: { type: 'trill' } })
  expect(saved[1]!.tech).toBeUndefined()

  // three edits, three undo steps; the file is back to no marks
  await music.locator('.music-score').focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ControlOrMeta+z')
  await expect(marks.getByLabel('Ornament')).toHaveValue('none')
  const undone = barOne((await saveDownload(page, testInfo, 'undone.gladmusic')).bytes)
  for (const event of undone.slice(0, 3)) {
    expect(event.slur).toBeUndefined()
    expect(event.orn).toBeUndefined()
    expect(event.tech).toBeUndefined()
  }
})
