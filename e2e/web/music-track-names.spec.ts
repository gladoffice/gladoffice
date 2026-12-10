// SPDX-License-Identifier: Apache-2.0
// Music track names (docs/spec/music.md, Tracks › Names; Tracks in the panel › Rename): a
// track is renamed in its header or its settings, one undoable step, saved and exported.
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseMusicFile } from '@gladoffice/music-core'
import { editor, fallbackFileApis, fileMenuItem, openFile, saveDownload } from './helpers'

const sample = 'fixtures/music/morning-light.gladmusic'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('music e2e renames a track in its header and its settings, with undo, redo, save and reload', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const melody = music.locator('.music-track[data-track="melody"]')
  const name = melody.locator('.music-track-name')
  await expect(name).toHaveText('Melody')

  // double-click: the name becomes a field; Enter commits
  await name.dblclick()
  const field = melody.locator('.music-track-name-input')
  await expect(field).toBeFocused()
  await field.fill('Violin I')
  await field.press('Enter')
  await expect(name).toHaveText('Violin I')
  await expect(music.locator('.music-staff-name').first()).toHaveText('Violin I')

  // F2 on the focused name, then Escape: nothing changes
  await name.focus()
  await page.keyboard.press('F2')
  await melody.locator('.music-track-name-input').fill('Something else')
  await page.keyboard.press('Escape')
  await expect(name).toHaveText('Violin I')

  // one undoable step each way
  await music.getByRole('button', { name: /^Undo/ }).click()
  await expect(name).toHaveText('Melody')
  await music.getByRole('button', { name: /^Redo/ }).click()
  await expect(name).toHaveText('Violin I')

  // the settings' Name field; blur commits, the text is kept as typed
  const low = music.locator('.music-track[data-track="low"]')
  // the Name field is behind the row's Track settings (Tracks in the panel › Mixer rows)
  await low.getByRole('button', { name: 'Track settings' }).click()
  const lowField = low.getByLabel('Name', { exact: true })
  await lowField.fill('  Bratsche — 中提琴 ')
  await lowField.blur()
  await expect(low.locator('.music-track-name')).toHaveText('Bratsche — 中提琴')

  // saved and opened again
  const { path, bytes } = await saveDownload(page, testInfo, 'renamed.gladmusic')
  const saved = parseMusicFile(bytes)
  expect(saved.tracks.find((t) => t.id === 'melody')!.name).toBe('Violin I')
  expect(saved.tracks.find((t) => t.id === 'low')!.name).toBe('Bratsche — 中提琴')
  await openFile(page, path)
  const reopened = await editor(page, 'music')
  await expect(reopened.locator('.music-track[data-track="melody"] .music-track-name')).toHaveText(
    'Violin I',
  )
  await expect(reopened.locator('.music-track[data-track="low"] .music-track-name')).toHaveText(
    'Bratsche — 中提琴',
  )
})

test('music e2e a renamed track exports its name to MIDI and MusicXML', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const melody = music.locator('.music-track[data-track="melody"]')
  // the Name field is behind the row's Track settings (Tracks in the panel › Mixer rows)
  await melody.getByRole('button', { name: 'Track settings' }).click()
  const field = melody.getByLabel('Name', { exact: true })
  await field.fill('Violin I')
  await field.press('Enter')
  await expect(melody.locator('.music-track-name')).toHaveText('Violin I')

  const exported = async (item: RegExp, file: string) => {
    const next = page.waitForEvent('download')
    await fileMenuItem(page, item, /^Export$/)
    const download = await next
    const path = testInfo.outputPath(file)
    await download.saveAs(path)
    return readFile(path)
  }
  const xml = (await exported(/^MusicXML/, 'renamed.musicxml')).toString('utf8')
  expect(xml).toContain('<part-name>Violin I</part-name>')
  // the export's Conversion report is the shell's modal dialog (shell.md, no browser
  // dialogs; music/interchange.md): OK answers it before the next export
  await page.locator('#confirm-dialog').getByRole('button', { name: 'OK', exact: true }).click()
  const midi = await exported(/^MIDI/, 'renamed.mid')
  // the track name meta event (FF 03 len "Violin I")
  const meta = Buffer.from([0xff, 0x03, 8, ...Buffer.from('Violin I')])
  expect(midi.includes(meta)).toBe(true)
})

test('music Ctrl+Z and Ctrl+Y undo and redo wherever focus is in the editor, except in a text field', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const melody = music.locator('.music-track[data-track="melody"]')
  const name = melody.locator('.music-track-name')
  await melody.getByRole('button', { name: 'Track settings' }).click()
  const field = melody.getByLabel('Name', { exact: true })
  await field.fill('Violin I')
  await field.press('Enter')
  await expect(name).toHaveText('Violin I')

  // focus on a toolbar button: the keys still step the score's history
  await music.getByRole('button', { name: /^Undo/ }).click()
  await expect(name).toHaveText('Melody')
  await page.keyboard.press('Control+y')
  await expect(name).toHaveText('Violin I')
  await page.keyboard.press('Control+z')
  await expect(name).toHaveText('Melody')
  await page.keyboard.press('Control+Shift+z')
  await expect(name).toHaveText('Violin I')

  // nothing focused (a click on an empty part of the page)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect(name).toHaveText('Melody')
  await page.keyboard.press('Control+y')
  await expect(name).toHaveText('Violin I')

  // a text field keeps the keys for its own text
  const lowRow = music.locator('.music-track[data-track="low"]')
  await lowRow.getByRole('button', { name: 'Track settings' }).click()
  const low = lowRow.getByLabel('Name', { exact: true })
  await low.click()
  await page.keyboard.press('Control+z')
  await expect(name).toHaveText('Violin I')
})
