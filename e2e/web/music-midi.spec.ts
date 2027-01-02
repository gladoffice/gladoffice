// SPDX-License-Identifier: Apache-2.0
// A MIDI keyboard (docs/spec/music/editor.md, MIDI keyboard), with a stand-in for the device.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText } from '@gladoffice/music-core'
import { editor, fallbackFileApis, openFile } from './helpers'

async function keyboard(page: Page, testInfo: TestInfo) {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
    const input = new EventTarget()
    const access = Object.assign(new EventTarget(), { inputs: new Map([['keys', input]]) })
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access })
    Object.assign(window, {
      midi: (...bytes: number[]) =>
        input.dispatchEvent(
          Object.assign(new Event('midimessage'), { data: Uint8Array.from(bytes) }),
        ),
    })
  })
  await page.goto('/')
  const path = testInfo.outputPath('midi.gladmusic')
  await writeFile(path, serializeText(newScore('Keys')))
  await openFile(page, path)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const send = (...bytes: number[]) =>
    page.evaluate((b) => (window as unknown as { midi(...b: number[]): void }).midi(...b), bytes)

  const toggle = music.locator('[data-command="music.midiKeyboard"]')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  const status = music.locator('.music-status')
  const melody = music.locator('.music-system-svg').first().locator('[data-track="melody"]')
  return { music, send, status, melody }
}

test('a MIDI keyboard writes a chord and then a note', async ({ page }, testInfo) => {
  const { send, status, melody } = await keyboard(page, testInfo)
  // the input code loads on the press: the first key counts once it listens
  await expect(async () => {
    await send(0x90, 60, 90)
    await expect(status).toContainText('bar 1, note 2', { timeout: 500 })
  }).toPass()
  await send(0x90, 64, 90)
  await send(0x80, 60, 0)
  await send(0x80, 64, 0)
  await send(0x90, 67, 90)
  await send(0x80, 67, 0)
  await expect(melody.locator('.vf-stavenote').first().locator('.vf-notehead')).toHaveCount(2)
  await expect(melody.locator('.vf-stavenote').nth(1).locator('.vf-notehead')).toHaveCount(1)
  await page.screenshot({ path: testInfo.outputPath('midi.png') })
  await page.keyboard.press('ArrowLeft')
  await expect(status).toContainText('G4')
  await page.keyboard.press('ArrowLeft')
  await expect(status).toContainText('C4')
})

test('Record plays along and writes what the keyboard played', async ({
  page,
  browserName,
}, testInfo) => {
  // Linux WebKit's getOutputTimestamp() names a time as far ahead as the sound has played, so
  // every key counts as one of the count-in
  test.skip(browserName === 'webkit', 'WebKit has no Web MIDI: its users never see Record')
  const { music, send, melody } = await keyboard(page, testInfo)
  const record = music.locator('[data-command="music.recordTake"]')
  // rests are drawn as heads too
  const heads = melody.locator('.vf-notehead')
  const empty = await heads.count()
  await record.click()
  await expect(record).toHaveAttribute('aria-pressed', 'true')
  // past the count-in, into the first bar
  const at = music.locator('.music-scrubber')
  await expect
    .poll(async () => Number(await at.inputValue()), { timeout: 60_000 })
    .toBeGreaterThan(0.3)
  await send(0x90, 60, 90)
  await send(0x80, 60, 0)
  await expect(heads).toHaveCount(empty)
  await page.screenshot({ path: testInfo.outputPath('recording.png') })
  await record.click()
  await expect(record).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => heads.count()).toBeGreaterThan(empty)
  await page.screenshot({ path: testInfo.outputPath('recorded.png') })
  await page.keyboard.press('Control+z')
  await expect(heads).toHaveCount(empty)
})

test('the practice speed is picked and the song plays at it', async ({ page }, testInfo) => {
  const { music } = await keyboard(page, testInfo)
  const speed = music.locator('[data-command="music.practiceSpeed"]')
  await speed.click()
  await page.getByRole('option', { name: '50%' }).click()
  await expect(speed).toContainText('50%')
  await music.locator('[data-command="music.play"]').click()
  const at = music.locator('.music-scrubber')
  await expect
    .poll(async () => Number(await at.inputValue()), { timeout: 60_000 })
    .toBeGreaterThan(0.3)
  await page.screenshot({ path: testInfo.outputPath('speed.png') })
})
