// SPDX-License-Identifier: Apache-2.0
// The Audio editor's own project file (docs/format/gladaudio.md; docs/spec/audio.md, Project
// file): a two-track document saved as .gladaudio and opened again with its tracks and label.
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { writeWav } from '../../packages/audio-core/src/wav'
import { fallbackFileApis, openFile, saveDownload } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const RATE = 44100

test('a two-track project with a label saves as .gladaudio and opens again the same', async ({
  page,
}, testInfo) => {
  const tone = Float32Array.from(
    { length: RATE * 2 },
    (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / RATE),
  )
  const wav = testInfo.outputPath('session.wav')
  await writeFile(wav, writeWav([tone, tone.slice()], RATE))
  await page.goto('/')
  await openFile(page, wav)
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  // a second track, and a label at the cursor
  await root.getByRole('button', { name: 'Add track', exact: true }).click()
  await expect(root.locator('.au-track')).toHaveCount(2)
  await root.locator('[data-command="menu.edit"]').click()
  await root.locator('[data-command="toolbar.addLabel"]').click()
  const field = root.locator('.au-label-field')
  await expect(field).toBeFocused()
  await field.fill('Intro')
  await field.press('Enter')
  await expect(root.locator('.au-label')).toHaveText('Intro')

  const { path, bytes } = await saveDownload(page, testInfo, 'session.gladaudio', 'gladaudio')
  // the stored mimetype at offset 30, the WAV kept as its own bytes
  expect(bytes.subarray(30, 38).toString('latin1')).toBe('mimetype')
  expect(bytes.subarray(38, 74).toString('latin1')).toBe('application/vnd.gladoffice.audio+zip')
  const entries = unzipSync(new Uint8Array(bytes))
  const project = JSON.parse(strFromU8(entries['project.json']!))
  expect(project.tracks).toHaveLength(2)
  expect(project.labels.map((l: { text: string }) => l.text)).toEqual(['Intro'])
  expect(Object.keys(entries).filter((n) => n.startsWith('media/'))).toEqual([
    project.sources[0].file,
  ])
  expect(project.sources[0].name).toBe('session.wav')

  // the tab is now the project (owner decision, 2026-12-02): its name, and Save writes the
  // project with a third track, not the WAV
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('session')
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute('title', /gladaudio/)
  await root.getByRole('button', { name: 'Add track', exact: true }).click()
  await expect(root.locator('.au-track')).toHaveCount(3)
  const resaved = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  const again2 = await resaved
  expect(again2.suggestedFilename()).toBe('session.gladaudio')
  const after = unzipSync(new Uint8Array(await readFile((await again2.path())!)))
  expect(JSON.parse(strFromU8(after['project.json']!)).tracks).toHaveLength(3)

  await page.goto('/')
  await openFile(page, path)
  const again = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(again.locator('.au-track')).toHaveCount(2)
  await expect(again.locator('.au-label')).toHaveText('Intro')
})
