// SPDX-License-Identifier: Apache-2.0
// A clef that changes inside a piece (docs/spec/music/format-ops.md, Tracks › Clef changes).
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText } from '@gladoffice/music-core'
import { editor, fallbackFileApis, openFile } from './helpers'

test('Clef from here changes the staff that was right-clicked, from that bar on', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = newScore('Cello')
  doc.tracks = doc.tracks.slice(0, 1)
  doc.tracks.push({ ...structuredClone(doc.tracks[0]!), id: 'cello', name: 'Cello' })
  const whole = (pitch: number) => [{ pitch, dur: { base: 1 as const } }]
  doc.sections[0]!.bars = [1, 2, 3].map(() => ({ notes: { melody: whole(71), cello: whole(71) } }))
  const path = testInfo.outputPath('cello.gladmusic')
  await writeFile(path, serializeText(doc))
  await openFile(page, path)
  const music = await editor(page, 'music')
  const system = music.locator('.music-system-svg').first()
  const heads = system.locator('[data-track="cello"] .vf-notehead')
  await expect(heads).toHaveCount(3, { timeout: 60_000 })
  await expect(system.locator('.vf-clef')).toHaveCount(2)
  const place = async (bar: number) => (await heads.nth(bar).boundingBox())!

  const second = await place(1)
  await page.mouse.click(second.x + second.width / 2, second.y + second.height / 2, {
    button: 'right',
  })
  await music.getByRole('menuitem', { name: 'Clef from here · Cello' }).click()
  await music.getByRole('menuitemradio', { name: 'Tenor clef' }).click()
  await expect(system.locator('.vf-clef')).toHaveCount(3)
  // the B stands on the middle line in the treble clef and eight steps, a staff's height, higher
  // in the tenor clef; a note head's own box is the music font's, four staves tall; within half a step
  const [first, moved, after] = [await place(0), await place(1), await place(2)]
  // from the top line to the bottom one: Firefox's box of the whole staff is a tenth taller
  const staff = await system
    .locator('.vf-stave')
    .first()
    .evaluate((stave) => {
      const tops = [...stave.querySelectorAll('path')].map((p) => p.getBoundingClientRect().top)
      return Math.max(...tops) - Math.min(...tops)
    })
  expect(staff).toBeGreaterThan(0)
  expect(Math.abs(first.y - moved.y - staff)).toBeLessThan(staff / 16)
  expect(after.y).toBeCloseTo(moved.y, 0)
  // the small clef stands between the first bar's note and the second's
  const boxes = await Promise.all(
    [0, 1, 2].map(async (i) => (await system.locator('.vf-clef').nth(i).boundingBox())!),
  )
  expect(boxes.filter((b) => b.x > first.x + first.width && b.x < moved.x)).toHaveLength(1)

  // the notes are what they were
  await page.mouse.click(moved.x + moved.width / 2, moved.y + moved.height / 2)
  await expect(music.locator('.music-status')).toContainText('B4')
  await page.screenshot({ path: testInfo.outputPath('clef.png') })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(system.locator('.vf-clef')).toHaveCount(2)
})
