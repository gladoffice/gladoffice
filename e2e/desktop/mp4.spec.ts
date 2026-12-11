// SPDX-License-Identifier: Apache-2.0
// Video export in the desktop app (docs/spec/desktop-electron.md, Video codecs, Tests): an MP4
// is H.264 from Chromium's own encoder, with no download of Cisco's, and its sound AAC (the
// system's encoder where it has one, else the bundled one). The file goes through the save
// dialog and the addon's write.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import { gladBytes } from '../web/glad-file'
import { editor, featureVideo, featureVideoOff } from '../web/helpers'
import { launchApp } from './electron'
import { answerDialogs, closeUpdateQuestion, dialogsAsked, stubDialogs } from './desktop-helpers'

test.skip(!featureVideo, featureVideoOff)

/** the four-letter boxes and sample entries the file names, in order */
const boxes = (bytes: Buffer) =>
  ['ftyp', 'moov', 'avc1', 'avcC', 'mp4a', 'esds'].filter((name) =>
    bytes.includes(name, 0, 'latin1'),
  )

test('an MP4 export is H.264', async () => {
  test.setTimeout(240_000)
  const folder = await mkdtemp(join(tmpdir(), 'gladoffice-mp4-'))
  const doc = createDocument({ name: 'Clip deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const one = createPage('#ffffff')
  one.transitionSound = 'chime'
  one.elements = [
    createShape({ id: 'red', x: 160, y: 140, width: 600, height: 600, fill: '#e01010' }),
  ]
  const two = createPage('#10b040')
  two.transition = { effect: 'fade', duration: 500 }
  doc.pages = [one, two]
  const deck = join(folder, 'Clip deck.glad')
  await writeFile(deck, gladBytes(doc))
  const out = join(folder, 'Clip deck.mp4')
  const launched = await launchApp([], [deck])
  try {
    const { app, page } = launched
    await stubDialogs(app)
    await closeUpdateQuestion(page)
    const slides = await editor(page, 'slides')
    await slides.locator('.gladoffice-file-menu-trigger').click()
    await slides.getByRole('menuitem', { name: /^Export design/ }).click()
    const dialog = slides.getByRole('dialog', { name: 'Export' })
    await dialog.getByTitle('Export as Video').click()
    for (const label of ['MP4', '720p', '30 fps', '3 s', 'All (2)'])
      await dialog.getByRole('button', { name: label, exact: true }).click()
    await expect(dialog.getByRole('checkbox', { name: 'Sound' })).toBeChecked()
    await answerDialogs(app, out)
    await dialog.getByRole('button', { name: 'Export', exact: true }).click()
    // the system's save dialog, with no "Your file is ready" click before it
    await expect
      .poll(async () => (await readFile(out).catch(() => Buffer.alloc(0))).length, {
        timeout: 180_000,
      })
      .toBeGreaterThan(1000)
    await expect(page.getByRole('dialog', { name: 'Your file is ready' })).toHaveCount(0)
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    expect((await dialogsAsked(app)).map(({ kind }) => kind)).toEqual(['save'])
    const bytes = await readFile(out)
    expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp')
    expect(boxes(bytes)).toEqual(['ftyp', 'moov', 'avc1', 'avcC', 'mp4a', 'esds'])
  } finally {
    await launched.close()
    await rm(folder, { recursive: true, force: true })
  }
})
