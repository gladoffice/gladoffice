// SPDX-License-Identifier: Apache-2.0
// Generate narration from text on a video's Voice lane (docs/spec/tts.md, 7 and 10;
// video.md, 3. Audio rows): the speech dialog's result is one Voice clip at the playhead
// and word-timed captions, and the exported MP4 carries the sound (tools/verify-mp4.mjs).
// Skipped where the build ships no speech files (the dialog says so) or ffmpeg is missing.
import { execFileSync, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { createDocument } from '../../packages/artboard/src/utils/factory'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  repoRoot,
} from './helpers'

test.skip(!featureVideo, featureVideoOff)
test.setTimeout(300_000)

test.beforeEach(({ browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit in Playwright cannot export video')
})

/** ffprobe and ffmpeg on PATH (verify-mp4 needs both) */
const ffmpeg = ['ffprobe', 'ffmpeg'].every((cmd) => {
  try {
    execFileSync(cmd, ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})

/** verify-mp4's report on `file` against `glad`, sound required in `codec` */
function verify(file: string, glad: string, codec: string) {
  const run = spawnSync(
    process.execPath,
    [
      join(repoRoot, 'tools/verify-mp4.mjs'),
      file,
      '--glad',
      glad,
      '--size',
      '1280x720',
      '--audio',
      'required',
      '--audio-codec',
      codec,
      '--json',
    ],
    { cwd: repoRoot, encoding: 'utf8' },
  )
  return JSON.parse(run.stdout) as {
    ok: boolean
    checks: { name: string; status: string; detail: string }[]
  }
}

test('generate narration adds a voice clip and word-timed captions', async ({
  page,
}, testInfo) => {
  test.skip(!ffmpeg, 'ffprobe and ffmpeg are needed on PATH for verify-mp4')
  const doc = createDocument({ name: 'Narration', width: 1920, height: 1080 })
  doc.kind = 'video'
  doc.pages[0]!.advanceAfter = 4000
  const glad = testInfo.outputPath('Narration.glad')
  writeFileSync(glad, JSON.stringify(doc))

  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await dropFile(
    page,
    'Narration.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'design')
  const voice = frame.locator('[data-audio-lane="voice"]')
  await expect(voice).toBeVisible({ timeout: 30_000 })

  // the Voice lane's `+` offers narration; the dialog loads on the click
  await voice.locator('[data-add-clip]').click()
  const item = frame.locator('[data-add-clip-menu="voice"] [data-voice-narration]')
  await expect(item).toHaveCSS('cursor', 'pointer')
  await item.click()
  const dialog = frame.locator('[data-speech-dialog="narration"]')
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog.locator('[data-speech-text], [data-speech-missing]').first()).toBeVisible()
  test.skip(
    (await dialog.locator('[data-speech-missing]').count()) > 0,
    'This build ships no speech files (bun run assets:fetch with the tts pack)',
  )

  await dialog.locator('[data-speech-text]').fill('Hello there. This is a short narration.')
  await dialog.locator('[data-speech-generate]').click()
  // the first use downloads the files, then generates
  await expect(dialog).toHaveCount(0, { timeout: 240_000 })

  // one Voice clip at the playhead (a new video's playhead is at its start)
  const clip = voice.locator('[data-clip]')
  await expect(clip).toHaveCount(1)
  await expect(clip).toHaveAttribute('data-clip-start', '0')
  // its captions, inside the clip's span
  const cues = frame.locator('[data-cue]')
  await expect(cues.first()).toBeVisible()
  expect(await cues.count()).toBeGreaterThanOrEqual(2)
  await expect(cues.first()).toContainText('Hello there.')
  expect(Number(await cues.first().getAttribute('data-cue-start'))).toBeGreaterThanOrEqual(0)

  // one undo step: Undo removes clip and captions together, Redo brings both back
  const root = frame.locator('.artboard-root')
  await root.press('ControlOrMeta+z')
  await expect(clip).toHaveCount(0)
  await expect(cues).toHaveCount(0)
  await root.press('ControlOrMeta+Shift+z')
  await expect(clip).toHaveCount(1)

  // the exported MP4 carries the sound
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export (design|video)/ }).click()
  const exportDialog = frame.getByRole('dialog', { name: 'Export' })
  await exportDialog.getByTitle('Export as Video').click()
  for (const label of ['MP4', '720p', '30 fps'])
    await exportDialog.getByRole('button', { name: label, exact: true }).click()
  const next = page.waitForEvent('download', { timeout: 170_000 })
  await exportDialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.mp4$/)
  const mp4 = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(mp4)

  // AAC where the browser encodes it, else Opus (docs/spec/video.md, 6)
  let report = verify(mp4, glad, 'aac')
  const audio = report.checks.find((c) => c.name.startsWith('audio'))
  if (audio?.status === 'failed' && audio.detail === 'opus') report = verify(mp4, glad, 'opus')
  // a blank test video holds one frame, so the frozen-picture warning is expected: only
  // failures count, and the sound must be there
  expect(report.checks.filter((c) => c.status === 'failed')).toEqual([])
  expect(report.checks.find((c) => c.name.startsWith('audio'))?.status).toBe('passed')
  expect(report.ok).toBe(true)
})
