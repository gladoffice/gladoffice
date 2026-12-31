// SPDX-License-Identifier: Apache-2.0
// A MuseScore file opens as a new song (docs/spec/music/interchange.md, MuseScore).
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { editor, fallbackFileApis, openFile, repoRoot } from './helpers'

test('a MuseScore file opens with its parts, notes and words', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(
    page,
    resolve(repoRoot, 'packages/music-core/tests/fixtures/musicxml/openscore/lc6019054.mscz'),
  )
  const music = await editor(page, 'music')
  await expect(music.locator('.music-track')).toHaveCount(3, { timeout: 60_000 })
  const system = music.locator('.music-system-svg').first()
  await expect(system.locator('.vf-stavenote').first()).toBeVisible()
  await expect(music.locator('.music-score')).toContainText('Corona Elisabeth Wilhelmine Schröter')
})
