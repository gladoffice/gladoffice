// SPDX-License-Identifier: Apache-2.0
// Music lyrics entry (docs/spec/music.md, Lyrics entry): words typed under a melody with
// Space, hyphen and Tab are drawn and saved, one undo step each; the Marks tab's Lyrics
// button opens the field on a phone-sized window too.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, openFile, saveDownload } from './helpers'

const sample = 'fixtures/music/morning-light.gladmusic'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

interface Event {
  pitch: number | null
  lyric?: { text: string; syllabic?: string }[]
}
const barsOfA = (bytes: Buffer): Event[][] => {
  const doc = JSON.parse(bytes.toString('utf8')) as {
    sections: { id: string; bars: { notes: Record<string, Event[]> }[] }[]
  }
  return doc.sections.find((s) => s.id === 'a')!.bars.map((bar) => bar.notes.melody ?? [])
}

async function openSample(page: Page) {
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  return music
}

/** Click a melody note of the first system (the intro's two whole rests come first). */
async function clickNote(page: Page, music: Awaited<ReturnType<typeof editor>>, n: number) {
  const notes = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-notehead')
  await notes.nth(n).scrollIntoViewIfNeeded()
  const box = (await notes.nth(n).boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

test('music lyrics: type words under a melody with space, hyphen and tab, see them drawn, undo and redo', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  const music = await openSample(page)
  // A, bar 1, note 1
  await clickNote(page, music, 2)
  await expect(music.locator('.music-status')).toContainText('A, bar 1, note 1')
  await page.keyboard.press('l')
  const field = music.locator('.music-lyric-field')
  await expect(field).toBeFocused()
  await expect(field).toHaveAccessibleName('Lyrics, verse 1, bar 1, note 1')
  await page.keyboard.type('Morn')
  await page.keyboard.press('-')
  await expect(field).toHaveAccessibleName('Lyrics, verse 1, bar 1, note 2')
  await page.keyboard.type('ing')
  await page.keyboard.press(' ')
  await page.keyboard.type('light')
  await page.keyboard.press('Tab')
  await expect(field).toHaveAccessibleName('Lyrics, verse 1, bar 2, note 1')
  await expect(music.locator('.music-status')).toContainText('Lyrics, verse 1, bar 2, note 1')
  await page.keyboard.type('sun')
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(music.locator('.music-score')).toBeFocused()

  // the score draws the words where the field was
  const words = music.locator('.vf-music-lyrics text')
  await expect(words.filter({ hasText: 'Morn' })).toHaveCount(1)
  for (const text of ['ing', 'light', 'sun'])
    await expect(words.filter({ hasText: text }).first()).toBeVisible()
  const saved = barsOfA((await saveDownload(page, testInfo, 'lyrics.gladmusic')).bytes)
  expect(saved[0]!.slice(0, 3).map((e) => e.lyric)).toEqual([
    [{ text: 'Morn', syllabic: 'begin' }],
    [{ text: 'ing', syllabic: 'end' }],
    [{ text: 'light' }],
  ])
  expect(saved[1]![0]!.lyric).toEqual([{ text: 'sun' }])

  // four syllables, four undo steps; redo brings them back
  await music.locator('.music-score').focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+z')
  await expect(music.locator('.vf-music-lyrics')).toHaveCount(0)
  for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(words.filter({ hasText: 'sun' }).first()).toBeVisible()
})

test('music lyrics: the Marks tab button opens the field on a phone-sized window', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const music = await openSample(page)
  // a score with notes opens to listen on a phone (Phone listen layout): Edit to write lyrics
  await music.getByRole('button', { name: 'Edit', exact: true }).click()
  // the first event is the intro's rest: the field opens at the next sung note
  await music.locator('.music-score').focus()
  await page.keyboard.press('ArrowRight')
  await music.locator('.music-toolbar').getByRole('button', { name: 'Marks' }).click()
  await music.locator('.music-marks').getByRole('button', { name: 'Lyrics' }).click()
  const field = music.locator('.music-lyric-field')
  await expect(field).toBeFocused()
  await expect(field).toHaveAccessibleName('Lyrics, verse 1, bar 1, note 1')
  await expect(music.locator('.music-status')).toContainText('Lyrics, verse 1, bar 1, note 1')
  await expect(field).toBeInViewport()
  await expect(field).toHaveAttribute('enterkeyhint', 'next')
  await page.keyboard.type('Sing')
  await page.keyboard.press('Enter')
  await expect(field).toHaveCount(0)
  await expect(music.locator('.vf-music-lyrics text').filter({ hasText: 'Sing' })).toHaveCount(1)
})
