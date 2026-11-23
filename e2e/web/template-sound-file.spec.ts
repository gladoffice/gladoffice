// SPDX-License-Identifier: Apache-2.0
// A video template's own sound file (docs/spec/template-semantics.md, Sound and captions,
// Sound file): New from template fetches the template's MP3 from beside its pictures and puts
// it on the Music lane as an ordinary clip, without the music library.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

const TEMPLATE = 'video-ferro-light-launch-g34337'

test("New from template puts a video template's sound file on the Music lane", async ({ page }) => {
  test.setTimeout(120_000)
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  const sound = page.waitForResponse((r) => r.url().includes(`${TEMPLATE}.mp3`), {
    timeout: 60_000,
  })
  await page.goto(`/new?template=${TEMPLATE}`)
  const frame = await editor(page, 'design')
  const response = await sound
  expect(response.status()).toBe(200)
  // the file's bytes join the document as the Music lane's one clip
  const music = frame.locator('[data-audio-lane="music"]')
  await expect(music.locator('[data-clip]')).toHaveCount(1, { timeout: 30_000 })
  await expect(frame.locator('[data-audio-lane="sfx"] [data-clip]')).toHaveCount(0)
  await expect(frame.getByText('The music could not be added.')).toHaveCount(0)
})
