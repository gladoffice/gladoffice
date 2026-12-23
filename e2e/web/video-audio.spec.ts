// SPDX-License-Identifier: Apache-2.0
// The `+` on a video's audio lanes (docs/spec/video.md, 3. Audio rows): a built-in sound,
// an uploaded file through the music picker, and Record asking for the microphone only
// when pressed. The lanes and clips are the timeline's markup (components/video/
// AudioLanes.svelte): each lane `[data-audio-lane="music|sfx|voice"]` holds its `+`
// `[data-add-clip]` and its clips `[data-clip]` with `data-clip-start` (ms).
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'

test.skip(!featureVideo, featureVideoOff)

// a fake microphone for Record: Chromium flags, a launch option, so for the whole file and
// for Chromium only (WebKit will not launch with them)
test.use({
  launchOptions: [
    async ({ browserName }, use) =>
      use(
        browserName === 'chromium'
          ? {
              executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
              args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
            }
          : {},
      ),
    { scope: 'worker' },
  ],
})

const lane = (frame: FrameLocator, id: 'music' | 'sfx' | 'voice') =>
  frame.locator(`[data-audio-lane="${id}"]`)

async function newVideo(page: Page): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/new/video')
  const frame = await editor(page, 'design')
  await expect(lane(frame, 'sfx')).toBeVisible({ timeout: 30_000 })
  return frame
}

/** a second of a 440 Hz tone as a 16-bit mono WAV at 8 kHz */
function toneWav(): Buffer {
  const rate = 8000
  const n = rate
  const out = Buffer.alloc(44 + n * 2)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + n * 2, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(rate * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++)
    out.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2)
  return out
}

test('a built-in sound added on the Sound effects lane is a clip at the playhead', async ({
  page,
}) => {
  const frame = await newVideo(page)
  const sfx = lane(frame, 'sfx')
  await expect(sfx.locator('[data-clip]')).toHaveCount(0)
  await sfx.locator('[data-add-clip]').click()
  const menu = frame.locator('[data-add-clip-menu="sfx"]')
  await expect(menu).toBeVisible()
  await expect(menu.locator('[data-add-sound-choose]').first()).toHaveCSS('cursor', 'pointer')
  await menu.locator('[data-add-sound="whoosh"] [data-add-sound-choose]').click()
  await expect(menu).toHaveCount(0)
  // a new video's playhead is at its start
  await expect(sfx.locator('[data-clip]')).toHaveCount(1)
  await expect(sfx.locator('[data-clip]')).toHaveAttribute('data-clip-start', '0')
  // Esc closes the menu without adding anything
  await sfx.locator('[data-add-clip]').click()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(sfx.locator('[data-clip]')).toHaveCount(1)
})

test('an uploaded file becomes a Music clip', async ({ page }) => {
  const frame = await newVideo(page)
  const music = lane(frame, 'music')
  await music.locator('[data-add-clip]').click()
  const dialog = frame.locator('[data-music-dialog]')
  await expect(dialog).toBeVisible()
  await dialog
    .locator('[data-music-file]')
    .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneWav() })
  await expect(dialog.locator('[data-music-chosen]')).toHaveText('tone')
  await dialog.locator('[data-music-loop]').uncheck()
  await frame.locator('[data-music-apply]').click()
  await expect(dialog).toHaveCount(0, { timeout: 60_000 })
  // a clip on the Music lane, not a page element
  await expect(music.locator('[data-clip]')).toHaveCount(1)
  await expect(frame.locator('.artboard-viewport [data-el-type="media"]')).toHaveCount(0)
})

test("an audio clip's Speed and Duck under voice", async ({ page }) => {
  const frame = await newVideo(page)
  const music = lane(frame, 'music')
  await music.locator('[data-add-clip]').click()
  const dialog = frame.locator('[data-music-dialog]')
  await dialog
    .locator('[data-music-file]')
    .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneWav() })
  await expect(dialog.locator('[data-music-chosen]')).toHaveText('tone')
  await frame.locator('[data-music-apply]').click()
  await expect(dialog).toHaveCount(0, { timeout: 60_000 })
  await music.locator('[data-clip]').click()
  const pop = music.locator('[data-clip-popover]')
  await expect(pop).toBeVisible()
  // Speed: 1× until changed, then the clip plays at 2×
  const speed = pop.locator('[data-clip-speed]')
  await expect(speed).toHaveAttribute('value', '1')
  await expect(speed).toHaveCSS('cursor', 'pointer')
  await speed.click()
  await pop.locator('[role="option"][data-value="2"]').click()
  await expect(pop.locator('input[data-clip-rate]')).toHaveValue('2')
  // Music starts with the default dip.
  const duck = pop.locator('input[data-clip-duck]')
  await expect(duck).toBeChecked()
  await expect(pop.locator('[data-clip-duck-amount]')).toHaveValue('12')
  await expect(pop.locator('[data-clip-duck-attack]')).toHaveValue('150')
  await expect(pop.locator('[data-clip-duck-release]')).toHaveValue('400')
  await pop.locator('[data-clip-duck-amount]').fill('18')
  // leaving the field commits it, and Ctrl+Z then reaches the editor, not the field's text
  await pop.locator('[data-clip-duck-amount]').blur()
  await expect(pop.locator('[data-clip-duck-amount]')).toHaveValue('18')
  await duck.uncheck()
  await expect(pop.locator('[data-clip-duck-amount]')).toHaveCount(0)
  await duck.check()
  await expect(pop.locator('[data-clip-duck-amount]')).toHaveValue('12')
  // Undo restores off, the custom dip, the default dip, then the original speed.
  await duck.blur()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(duck).not.toBeChecked()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(pop.locator('[data-clip-duck-amount]')).toHaveValue('18')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(pop.locator('[data-clip-duck-amount]')).toHaveValue('12')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(speed).toHaveAttribute('value', '1')
})

test.describe('Record', () => {
  test('Record asks for the microphone only when pressed', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'a fake microphone is a Chromium flag')
    await page.addInitScript(() => {
      const w = window as Window & { __micAsks?: number }
      w.__micAsks = 0
      const media = navigator.mediaDevices
      const ask = media.getUserMedia.bind(media)
      media.getUserMedia = (c) => {
        w.__micAsks!++
        return ask(c)
      }
    })
    const frame = await newVideo(page)
    const voice = lane(frame, 'voice')
    await voice.locator('[data-add-clip]').click()
    const menu = frame.locator('[data-add-clip-menu="voice"]')
    await expect(menu).toBeVisible()
    // the editor iframe has its own window: count there
    const asks = () =>
      page
        .frames()
        .map((f) => f.evaluate(() => (window as Window & { __micAsks?: number }).__micAsks ?? 0))
    const total = async () =>
      (await Promise.all(asks().map((p) => p.catch(() => 0)))).reduce((a, b) => a + b, 0)
    expect(await total()).toBe(0)
    await menu.locator('[data-voice-record]').click()
    // the count-in, then the meter while it records; the count-in first, as it lasts only 3 s
    await expect(menu.locator('[data-voice-count]')).toBeVisible()
    await expect.poll(total).toBe(1)
    await expect(menu.locator('[data-voice-time]')).toBeVisible({ timeout: 10_000 })
    await expect(menu.locator('[data-voice-level]')).toBeVisible()
    await page.waitForTimeout(1200)
    await menu.locator('[data-voice-stop]').click()
    await expect(menu).toHaveCount(0, { timeout: 20_000 })
    await expect(voice.locator('[data-clip]')).toHaveCount(1)
    await expect(voice.locator('[data-clip]')).toHaveAttribute('data-clip-start', '0')
  })
})

test('a box drag over the Sound effects lane and Delete remove those clips', async ({ page }) => {
  const frame = await newVideo(page)
  const sfx = lane(frame, 'sfx')
  for (const n of [1, 2]) {
    await sfx.locator('[data-add-clip]').click()
    const menu = frame.locator('[data-add-clip-menu="sfx"]')
    await menu.locator('[data-add-sound="whoosh"] [data-add-sound-choose]').click()
    await expect(menu).toHaveCount(0)
    await expect(sfx.locator('[data-clip]')).toHaveCount(n)
  }
  // from empty lane space right of the clips back over them (video.md, 3, Many clips)
  const track = await sfx.locator('.lane-track').boundingBox()
  if (!track) throw new Error('no Sound effects track')
  const y = track.y + track.height / 2
  await page.mouse.move(track.x + 600, y + 4)
  await page.mouse.down()
  await page.mouse.move(track.x + 300, y, { steps: 4 })
  await page.mouse.move(track.x + 2, y - 4, { steps: 4 })
  await page.mouse.up()
  await expect(sfx.locator('[data-clip][aria-pressed="true"]')).toHaveCount(2)
  await expect(frame.locator('[data-clip-count]')).toContainText('2')
  await page.keyboard.press('Delete')
  await expect(sfx.locator('[data-clip]')).toHaveCount(0)
})
