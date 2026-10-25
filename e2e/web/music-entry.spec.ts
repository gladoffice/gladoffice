// SPDX-License-Identifier: Apache-2.0
// Note entry and editing (docs/spec/music.md): write a melody by clicking, drag a note,
// add a chord note, delete and undo, as in Flat.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText } from '@gladoffice/music-core'
import { editor, fallbackFileApis, openFile } from './helpers'

/** A song with an empty melody over two bars of chords and accompaniment. */
async function emptySong(path: string): Promise<void> {
  const doc = newScore('Entry')
  doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 2)
  await writeFile(path, serializeText(doc))
}

/** The top line of the first system's melody staff, in page coordinates, and its step. */
async function staff(music: Locator) {
  // the first stave's lines: its box runs from the top line to the bottom one
  const box = (await music
    .locator('.music-system-svg')
    .first()
    .locator('.vf-stave')
    .first()
    .boundingBox())!
  return { top: box.y, half: box.height / 8 }
}

/** The x of the n-th event drawn on the melody staff of the first system. */
async function eventX(music: Locator, n: number): Promise<number> {
  const note = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-stavenote')
    .nth(n)
  const box = (await note.boundingBox())!
  return box.x + Math.min(box.width / 2, 8)
}

/** Treble staff steps from the top line (F5). */
const STEP = { G5: -1, F5: 0, E5: 1, D5: 2, C5: 3, B4: 4, A4: 5, G4: 6 } as const

async function clickAt(page: Page, music: Locator, n: number, pitch: keyof typeof STEP) {
  const { top, half } = await staff(music)
  await page.mouse.click(await eventX(music, n), top + STEP[pitch] * half)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('writes a melody by clicking, drags a note, adds a chord note, deletes and undoes', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('entry.gladmusic')
  await emptySong(path)
  await openFile(page, path)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  // the accompaniment is drawn in the same score, lighter
  await expect(music.locator('[data-accompaniment]').first()).toBeAttached()
  const status = music.locator('.music-status')

  // rest: the first click picks bar 1's whole rest
  await clickAt(page, music, 0, 'E5')
  await expect(status).toContainText('A, bar 1, note 1: Rest, Whole note')
  // quarter: the rest splits into four quarter rests
  await music.getByRole('button', { name: 'Quarter note', exact: true }).click()
  await expect(status).toContainText('note 1: Rest, Quarter note')
  await expect(
    music.locator('.music-system-svg').first().locator('[data-track="melody"] .vf-stavenote'),
  ).toHaveCount(5)

  // hovering shows the ghost note with its pitch
  const hover = await staff(music)
  await page.mouse.move(await eventX(music, 0), hover.top + STEP.E5 * hover.half)
  await expect(music.locator('.music-ghost text')).toHaveText('E5')

  // four clicks: each writes a note and selects the next rest
  const melody = ['E5', 'D5', 'C5', 'D5'] as const
  for (const [n, pitch] of melody.entries()) {
    await clickAt(page, music, n, pitch)
    await expect(status).toContainText(
      n < 3 ? `note ${n + 2}: Rest, Quarter note` : 'bar 2, note 1: Rest',
    )
  }
  for (const [n, pitch] of melody.entries()) {
    await page.keyboard.press('ArrowLeft')
    await expect(status).toContainText(`bar 1, note ${4 - n}: ${melody[3 - n]}, Quarter note`)
    void pitch
  }

  // copy the first two notes and paste them at bar 2, then undo the paste
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('ControlOrMeta+c')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await expect(status).toContainText('bar 2, note 1: Rest')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(status).toContainText('bar 2, note 1: E5, Quarter note')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(status).toContainText('bar 2, note 1: Rest')

  // drag the first note (E5) up two steps without selecting it first: G5
  await page.keyboard.press('Escape')
  // the empty-melody banner went away: measure the staff again
  const { top, half } = await staff(music)
  const head = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-notehead')
    .first()
  const box = (await head.boundingBox())!
  const from = { x: box.x + box.width / 2, y: top + STEP.E5 * half }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y - half, { steps: 3 })
  await page.mouse.move(from.x, from.y - 2 * half, { steps: 3 })
  await expect(music.locator('.music-ghost text')).toHaveText('G5')
  await page.mouse.up()
  await expect(status).toContainText('bar 1, note 1: G5, Quarter note')

  // with the note selected, a click below it adds a chord note (B4)
  await page.mouse.click(from.x, top + STEP.B4 * half)
  await expect(
    music
      .locator('.music-system-svg')
      .first()
      .locator('[data-track="melody"] .vf-stavenote')
      .first()
      .locator('.vf-notehead'),
  ).toHaveCount(2)

  // delete: the note becomes a rest; undo brings back the chord, then the drag
  await page.keyboard.press('Delete')
  await expect(status).toContainText('bar 1, note 1: Rest, Quarter note')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(status).toContainText('bar 1, note 1: G5, Quarter note')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(status).toContainText('bar 1, note 1: E5, Quarter note')
})
