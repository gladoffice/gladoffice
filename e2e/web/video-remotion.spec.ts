// SPDX-License-Identifier: Apache-2.0
// The Remotion project export (docs/spec/video.md, 13) as the browser makes it: the Export
// dialog's choice downloads a zip whose files, composition length and scene markup (the
// page root's size and background, which jsdom does not serialise) are right.
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)

test.setTimeout(120_000)

function videoDoc(): ArtboardDocument {
  const doc = createDocument({ width: 1280, height: 720, name: 'Harbour' })
  return {
    ...doc,
    kind: 'video',
    pages: [
      {
        ...createPage('#0b1d2a'),
        advanceAfter: 3000,
        elements: [
          {
            ...createShape({ x: 100, y: 200, width: 300, height: 300 }),
            animation: { effect: 'fade', duration: 600, delay: 0, trigger: 'auto', order: 1 },
          },
        ],
      },
      {
        ...createPage('#f2b134'),
        advanceAfter: 2000,
        transition: { effect: 'fade', duration: 500 },
        elements: [createShape({ x: 400, y: 200, width: 300, height: 300 })],
      },
    ],
  }
}

test('the Export dialog downloads a Remotion project of a video', async ({ page }, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Harbour.glad', gladBytes(videoDoc()), GLAD_MIME)
  const frame = await editor(page, 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export video/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as Remotion project (.zip)').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/-remotion\.zip$/)
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const files = unzipSync(new Uint8Array(readFileSync(path)))

  expect(
    Object.keys(files)
      .filter((f) => !f.startsWith('public/'))
      .sort(),
  ).toEqual([
    'README.md',
    'package.json',
    'src/Root.tsx',
    'src/Video.tsx',
    'src/index.ts',
    'src/scenes/Scene1.tsx',
    'src/scenes/Scene2.tsx',
    'tsconfig.json',
  ])
  // 3 s + 2 s at 30 fps
  expect(strFromU8(files['src/Root.tsx']!)).toContain('durationInFrames={150}')
  // the scene's page root keeps its size and background
  const scene = strFromU8(files['src/scenes/Scene1.tsx']!)
  const root = /<div data-artboard-page[^\n]*>/.exec(scene)![0]
  expect(root).toMatch(/width: "1280px"/)
  expect(root).toMatch(/height: "720px"/)
  expect(root).toMatch(/background: "(#0b1d2a|rgb\(11, 29, 42\))"/)
  expect(scene).toContain('interpolate(frame')
})

test('the Export dialog downloads a Remotion project of a deck', async ({ page }, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc: ArtboardDocument = { ...videoDoc(), kind: 'deck', name: 'Pitch' }
  doc.pages[0]!.notes = 'Open with the harbour.'
  doc.pages[1]!.transition = { effect: 'wipe', duration: 500 }
  await dropFile(page, 'Pitch.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'slides')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export / }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await dialog.getByTitle('Export as Remotion project (.zip)').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/-remotion\.zip$/)
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const files = unzipSync(new Uint8Array(readFileSync(path)))
  // 3 s + 2 s at 30 fps; the wipe a TransitionSeries transition of the generated project
  expect(strFromU8(files['src/Root.tsx']!)).toContain('durationInFrames={150}')
  const video = strFromU8(files['src/Video.tsx']!)
  expect(video).toContain("presentation={wipe({ direction: 'from-left' })}")
  expect(JSON.parse(strFromU8(files['package.json']!)).dependencies).toHaveProperty(
    '@remotion/transitions',
  )
  expect(strFromU8(files['src/scenes/Scene1.tsx']!)).toContain('//   Open with the harbour.')
})
