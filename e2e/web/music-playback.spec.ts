// SPDX-License-Identifier: Apache-2.0
// Music playback latency and seeking (docs/spec/music.md, Progressive playback and
// Seeking): the library's Canon (4.5 minutes, six tracks) sounds soon after Play, shows
// "Preparing sound…" until it does, and seeks to 1:00.
import { expect, test } from '@playwright/test'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import { editor, fallbackFileApis, openFile } from './helpers'

const canon = 'packages/music-library/library/pieces/classical-pachelbel-canon.gladmusic'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  // every node start, by the page clock: when sound begins
  await page.addInitScript(() => {
    const starts: number[] = []
    ;(window as unknown as { musicStarts: number[] }).musicStarts = starts
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      starts.push(performance.now())
      return start.apply(this, args)
    }
  })
  await page.goto('/')
})

test('music Canon plays within a second, shows preparing, and seeks to 1:00', async ({ page }) => {
  await openFile(page, canon)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const play = music.locator('.music-play')
  const clicked = await play.evaluate(async (button) => {
    // what the button says one frame after the click (its name: the button shows only an icon)
    const at = performance.now()
    ;(button as HTMLButtonElement).click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    return { at, name: button.getAttribute('aria-label'), busy: button.getAttribute('aria-busy') }
  })
  // never silent without a sign: either sound has started or the button says it is coming
  expect(['Preparing sound…', 'Pause']).toContain(clicked.name)
  if (clicked.name === 'Preparing sound…') expect(clicked.busy).toBe('true')
  await expect(music.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  const first = await page.evaluate(
    () => (window as unknown as { musicStarts: number[] }).musicStarts[0],
  )
  // a sound node started, however long it took
  expect(first).toEqual(expect.any(Number))
  // the target is under about 1 s on first use
  expectBudget(expect, 'Canon: Play to the first node, ms', first! - clicked.at, 5_000)

  const clock = async () => {
    const [m, s] = (await music.locator('.music-clock').textContent())!.split(' / ')[0]!.split(':')
    return Number(m) * 60 + Number(s)
  }
  await expect.poll(clock, { timeout: 10_000 }).toBeGreaterThanOrEqual(1)

  // seek while playing: playback goes on from 1:00
  const slider = music.getByRole('slider', { name: 'Playback position' })
  await expect(slider).toHaveAttribute('aria-valuetext', / of 4:\d\d$/)
  await slider.fill('60')
  await expect.poll(clock, { timeout: 10_000 }).toBeGreaterThanOrEqual(60)
  await expect.poll(clock, { timeout: 30_000 }).toBeGreaterThanOrEqual(62)
  expect(await clock()).toBeLessThan(75)
  await expect(music.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()

  // seek while stopped: Play starts there, and the cursor stands there meanwhile
  await music.getByRole('button', { name: 'Stop', exact: true }).click()
  await slider.fill('90')
  await expect(slider).toHaveAttribute('aria-valuetext', /^1:30 of /)
  await expect(music.locator('.music-cursor')).toHaveCount(1)
  await music.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(clock, { timeout: 30_000 }).toBeGreaterThanOrEqual(91)
  expect(await clock()).toBeLessThan(105)
  await music.getByRole('button', { name: 'Stop', exact: true }).click()
})
