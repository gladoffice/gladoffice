// SPDX-License-Identifier: Apache-2.0
// Note entry and editing (docs/spec/music.md): write a melody by clicking, drag a note,
// add a chord note, delete and undo, as in Flat.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText } from '@gladoffice/music-core'
import {
  allowClipboard,
  clipboardTestOptions,
  editor,
  fallbackFileApis,
  measure,
  openFile,
} from './helpers'

/** A song with an empty melody over two bars of chords and accompaniment. */
async function emptySong(path: string): Promise<void> {
  const doc = newScore('Entry')
  doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 2)
  await writeFile(path, serializeText(doc))
}

/** The top line of the first system's melody staff, in page coordinates, and its step. */
async function staff(music: Locator) {
  // the first stave's lines: its box runs from the top line to the bottom one
  const box = await measure(music.locator('.music-system-svg').first().locator('.vf-stave').first())
  return { top: box.y, half: box.height / 8 }
}

/** The x of the n-th event drawn on the melody staff of the first system. */
async function eventX(music: Locator, n: number): Promise<number> {
  const note = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-stavenote')
    .nth(n)
  const box = await measure(note)
  return box.x + Math.min(box.width / 2, 8)
}

/** Treble staff steps from the top line (F5). */
const STEP = { G5: -1, F5: 0, E5: 1, D5: 2, C5: 3, B4: 4, A4: 5, G4: 6 } as const

async function clickAt(page: Page, music: Locator, n: number, pitch: keyof typeof STEP) {
  const { top, half } = await staff(music)
  await page.mouse.click(await eventX(music, n), top + STEP[pitch] * half)
}

test.use(clipboardTestOptions)

test.beforeEach(async ({ page, context }) => {
  await allowClipboard(context)
  await fallbackFileApis(page)
  await page.goto('/')
})

// docs/spec/music/editor.md, New song: the new-song card (the editor() helper closes it)
test('the new-song card offers the accompaniment, closes with Escape and the staff stays put', async ({
  page,
}) => {
  await page.goto('/new/music')
  const music = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="music"]')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const card = music.locator('.music-new-song')
  await expect(card.getByRole('heading', { name: 'New song' })).toBeVisible()
  // the focus starts on Pop, the starter's own band; No accompaniment comes first
  const pop = card.getByRole('button', { name: 'Pop', exact: true })
  await expect(pop).toBeFocused()
  await expect(pop).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByRole('button', { name: 'No accompaniment', exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Close', exact: true })).toHaveCSS(
    'cursor',
    'pointer',
  )
  const before = await staff(music)
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect(music.locator('.music-score')).toBeFocused()
  // the card lay over the score, so the staff did not move when it went
  expect((await staff(music)).top).toBeCloseTo(before.top, 0)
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
  // drawn too: the pasted notes had moved the ones the drag starts from
  await expect(
    music.locator('.music-system-svg').first().locator('[data-track="melody"] .vf-stavenote'),
  ).toHaveCount(5)

  // drag the first note (E5) up two steps without selecting it first: G5
  await page.keyboard.press('Escape')
  const { top, half } = await staff(music)
  const head = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-notehead')
    .first()
  const box = await measure(head)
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

test('voice 3 is written, moved and taken out of a bar with the mouse, voice 1 kept', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('voices.gladmusic')
  const doc = newScore('Voices')
  doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 2)
  doc.sections[0]!.bars[0]!.notes.melody = [{ pitch: 60, dur: { base: 1 } }]
  await writeFile(path, serializeText(doc))
  await openFile(page, path)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const status = music.locator('.music-status')
  const notes = (voice: number) =>
    music
      .locator('.music-system-svg')
      .first()
      .locator(`[data-track="melody"] [data-voice="${voice}"] .vf-stavenote`)
  // the first bar's only event; bar 2's rest is voice 1's too
  await expect(notes(1)).toHaveCount(2)

  await music.getByRole('button', { name: 'Voice 3', exact: true }).click()
  // the first click picks the voice's whole rest, not drawn yet; the second writes
  await clickAt(page, music, 0, 'E5')
  await expect(status).toContainText('A, bar 1, note 1: Rest, Whole note')
  await clickAt(page, music, 0, 'E5')
  await expect(status).toContainText('bar 1, note 2: Rest, Quarter note')
  await expect(notes(3)).toHaveCount(4)
  await expect(notes(1)).toHaveCount(2)

  // drag it up two steps: G5
  const { top, half } = await staff(music)
  const box = await measure(notes(3).first().locator('.vf-notehead').first())
  const from = { x: box.x + box.width / 2, y: top + STEP.E5 * half }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y - 2 * half, { steps: 4 })
  await expect(music.locator('.music-ghost text')).toHaveText('G5')
  await page.mouse.up()
  await expect(status).toContainText('bar 1, note 1: G5, Quarter note')

  // the note becomes a rest, then the voice of rests leaves the bar; one undo each
  await page.keyboard.press('Delete')
  await expect(status).toContainText('bar 1, note 1: Rest, Quarter note')
  await page.keyboard.press('Delete')
  await expect(status).toContainText('bar 1, note 1: Rest, Whole note')
  await expect(notes(3)).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(notes(3)).toHaveCount(4)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(status).toContainText('bar 1, note 1: G5, Quarter note')
  await page.keyboard.press('Shift+V')
  await expect(music.getByRole('button', { name: 'Voice 2', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test("a click on a chord's head selects that note, the stem the chord; an empty click clears; the loop band stays", async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('chord.gladmusic')
  await emptySong(path)
  await openFile(page, path)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const status = music.locator('.music-status')
  const first = () =>
    music
      .locator('.music-system-svg')
      .first()
      .locator('[data-track="melody"] .vf-stavenote')
      .first()

  // a chord C5 E5 G5 by keys: a quarter C, then Shift+E and Shift+G above it
  await music.locator('.music-score').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('5')
  await page.keyboard.press('c')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Shift+E')
  await page.keyboard.press('Shift+G')
  await expect(first().locator('.vf-notehead')).toHaveCount(3)
  await page.keyboard.press('Escape')

  /** The noteheads of the chord, lowest first. */
  const heads = async () => {
    const boxes = await Promise.all((await first().locator('.vf-notehead').all()).map(measure))
    return boxes.sort((a, b) => b.y - a.y)
  }
  const click = async (box: { x: number; y: number; width: number; height: number }) =>
    page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)

  // a click on the middle head selects E5 alone; ↑ moves only it
  const e5 = (await heads())[1]!
  await click(e5)
  await expect(status).toContainText('bar 1, note 1: E5, Quarter note')
  await page.keyboard.press('ArrowUp')
  await expect(status).toContainText('bar 1, note 1: F5, Quarter note')
  // drawn too: F5 beside G5 puts one of the two heads on the stem's other side
  await expect.poll(async () => (await heads())[1]?.y ?? Infinity).toBeLessThan(e5.y)
  await expect(first().locator('.vf-notehead')).toHaveCount(3)
  // Alt+Shift+↓ walks down the chord to C5
  await page.keyboard.press('Alt+Shift+ArrowDown')
  await expect(status).toContainText('bar 1, note 1: C5')

  // Delete on the top head removes that pitch only; undo brings it back
  await click((await heads())[2]!)
  await expect(status).toContainText('bar 1, note 1: G5')
  await page.keyboard.press('Delete')
  await expect(first().locator('.vf-notehead')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(first().locator('.vf-notehead')).toHaveCount(3)

  // the stem selects the whole chord: Delete makes it a rest
  const stem = await measure(first().locator('.vf-stem'))
  const tip =
    (await heads())[0]!.y > stem.y + stem.height / 2 ? stem.y + 3 : stem.y + stem.height - 3
  await page.mouse.click(stem.x + stem.width / 2, tip)
  await expect(status).toContainText('bar 1, note 1: C5, Quarter note')
  await page.keyboard.press('Delete')
  await expect(status).toContainText('bar 1, note 1: Rest, Quarter note')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(first().locator('.vf-notehead')).toHaveCount(3)

  // bars: a note click clears them, a second click on a selected bar clears it
  const numbers = music.locator('.music-bar-number')
  const selectedBars = music.locator('.music-bar-number.selected')
  await numbers.nth(1).click()
  await expect(selectedBars).toHaveCount(1)
  await click((await heads())[0]!)
  await expect(selectedBars).toHaveCount(0)
  await expect(music.locator('.music-bar-selected')).toHaveCount(0)
  await numbers.nth(1).click()
  await expect(selectedBars).toHaveCount(1)
  await numbers.nth(1).click()
  await expect(selectedBars).toHaveCount(0)

  // the loop: its own band, kept when an empty click clears the selection
  await numbers.nth(1).click()
  await music.getByRole('button', { name: 'Loop', exact: true }).click()
  const band = music.locator('.music-loop-band')
  await expect(band).toHaveCount(1)
  await expect(band).toHaveAttribute('title', 'Loop: bars 2 to 2')
  await music.locator('.music-title').click()
  await expect(selectedBars).toHaveCount(0)
  await expect(status).not.toContainText('bar ')
  await expect(band).toHaveCount(1)
  await music
    .locator('.music-system')
    .first()
    .screenshot({ path: testInfo.outputPath('loop-band.png') })
  await music
    .locator('.music-toolbar')
    .getByRole('button', { name: 'Marks' })
    .screenshot({ path: testInfo.outputPath('marks-icon.png') })
  await music.getByRole('button', { name: 'Loop', exact: true }).click()
  await expect(band).toHaveCount(0)
})

test.describe('on touch', () => {
  test.use({ hasTouch: true })

  test('the first tap on a rest selects it and a second tap on it writes', async ({
    page,
  }, testInfo) => {
    const path = testInfo.outputPath('touch.gladmusic')
    await emptySong(path)
    await openFile(page, path)
    const music = await editor(page, 'music')
    await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
    const status = music.locator('.music-status')
    const notes = music
      .locator('.music-system-svg')
      .first()
      .locator('[data-track="melody"] .vf-stavenote')
    const tap = async (n: number, pitch: keyof typeof STEP) => {
      const { top, half } = await staff(music)
      await page.touchscreen.tap(await eventX(music, n), top + STEP[pitch] * half)
    }
    // the first tap selects bar 1's whole rest and writes nothing
    await tap(0, 'E5')
    await expect(status).toContainText('A, bar 1, note 1: Rest, Whole note')
    // a tap on another rest (bar 2's) only selects that one
    await tap(1, 'E5')
    await expect(status).toContainText('A, bar 2, note 1: Rest, Whole note')
    // a second tap on the selected rest writes there
    await tap(1, 'E5')
    await expect(status).not.toContainText('bar 2, note 1: Rest')
    await expect(notes.nth(1)).toBeAttached()
  })
})
