// SPDX-License-Identifier: Apache-2.0
// The piano roll (docs/spec/music/editor.md, Piano roll): the same score on a time grid.
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText } from '@gladoffice/music-core'
import { editor, fallbackFileApis, measure, openFile } from './helpers'

test('the piano roll writes, moves, lengthens and deletes a note of the same score', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = newScore('Roll')
  doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 2)
  const path = testInfo.outputPath('roll.gladmusic')
  await writeFile(path, serializeText(doc))
  await openFile(page, path)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })

  const toggle = music.locator('[data-command="music.pianoRoll"]')
  await toggle.click()
  const roll = music.locator('.music-roll')
  await expect(roll).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(roll.locator('.roll-bar')).toHaveCount(2)

  // 40 px a quarter note: beat 2 of bar 1, on the row of C4
  const row = await measure(roll.getByRole('button', { name: 'C4', exact: true }))
  const grid = await measure(roll.locator('.roll-grid'))
  const y = row.y + row.height / 2
  await page.mouse.dblclick(grid.x + 45, y)
  const note = roll.locator('.roll-note')
  await expect(note).toHaveCount(1)
  await expect(note).toHaveAttribute('data-pitch', '60')
  const written = await measure(note)
  expect(written.x - grid.x).toBeCloseTo(40, 0)
  expect(written.width).toBeCloseTo(40, 0)
  await expect(music.locator('.music-status')).toContainText('bar 1, note 2: C4, Quarter note')

  // two rows up and a beat later
  await page.mouse.move(written.x + 10, y)
  await page.mouse.down()
  await page.mouse.move(written.x + 50, y - 2 * row.height, { steps: 4 })
  await page.mouse.up()
  await expect(note).toHaveAttribute('data-pitch', '62')
  expect((await measure(note)).x - grid.x).toBeCloseTo(80, 0)

  // its end over the bar line: one note still, tied on the staves
  const moved = await measure(note)
  const at = moved.y + moved.height / 2
  await page.mouse.move(moved.x + moved.width - 2, at)
  await page.mouse.down()
  await page.mouse.move(moved.x + moved.width + 78, at, { steps: 4 })
  await page.mouse.up()
  await expect(note).toHaveCount(1)
  expect((await measure(note)).width).toBeCloseTo(120, 0)
  await page.screenshot({ path: testInfo.outputPath('roll.png') })

  await toggle.click()
  await expect(music.locator('.music-system-svg .vf-stavetie').first()).toBeAttached()
  await page.screenshot({ path: testInfo.outputPath('staves.png') })
  await toggle.click()
  await expect(note).toHaveClass(/music-selected/)
  await roll.press('Delete')
  await expect(note).toHaveCount(0)
  await roll.press('ControlOrMeta+z')
  await expect(note).toHaveCount(1)
})
