// SPDX-License-Identifier: Apache-2.0
// Video export in the desktop app (docs/spec/desktop-electron.md, Video codecs, Tests): an MP4
// is H.264 from Chromium's own encoder, with no download of Cisco's, and its sound AAC (the
// system's encoder where it has one, else the bundled one). The file goes through the save
// dialog and the addon's write. It is read back without ffmpeg, which the Windows runner lacks:
// Mediabunny reads the container, the app's own Chromium decodes it.
import { openAsBlob } from 'node:fs'
import { stat, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny'
import { frameCount, planVideo } from '../../packages/artboard/src/export/video/plan'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import { gladBytes } from '../web/glad-file'
import { editor, featureVideo, featureVideoOff } from '../web/helpers'
import { launchApp } from './electron'
import { answerDialogs, closeUpdateQuestion, dialogsAsked, stubDialogs } from './desktop-helpers'

test.skip(!featureVideo, featureVideoOff)

const RED = [224, 16, 16]
const GREEN = [16, 176, 64]

/** a scene red in the middle, then a green one */
function redThenGreen(name: string, kind: 'deck' | 'video'): ArtboardDocument {
  const doc = createDocument({ name, width: 1920, height: 1080 })
  doc.kind = kind
  const one = createPage('#ffffff')
  one.elements = [
    createShape({ id: 'red', x: 480, y: 270, width: 960, height: 540, fill: '#e01010' }),
  ]
  doc.pages = [one, createPage('#10b040')]
  return doc
}

/** what the container holds */
async function readContainer(path: string) {
  const input = new Input({
    source: new BlobSource(await openAsBlob(path)),
    formats: ALL_FORMATS,
  })
  try {
    const video = await input.getPrimaryVideoTrack()
    const audio = await input.getPrimaryAudioTrack()
    return {
      container: (await input.getFormat()).mimeType,
      video: video && {
        codec: video.codec,
        width: video.displayWidth,
        height: video.displayHeight,
        frames: (await video.computePacketStats()).packetCount,
      },
      audio: audio && {
        codec: audio.codec,
        rate: audio.sampleRate,
        channels: audio.numberOfChannels,
      },
      videoSeconds: (await video?.computeDuration()) ?? 0,
      audioSeconds: (await audio?.computeDuration()) ?? 0,
    }
  } finally {
    input.dispose()
  }
}

/** the file as Chromium decodes it: the colour in the middle at each time, the loudest sample */
async function decode(page: Page, path: string, times: number[]) {
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.id = 'exported-file'
    input.hidden = true
    document.body.append(input)
  })
  await page.setInputFiles('#exported-file', path)
  return page.evaluate(async (times) => {
    const file = document.querySelector<HTMLInputElement>('#exported-file')!.files![0]!
    const video = document.createElement('video')
    video.muted = true
    video.src = URL.createObjectURL(file)
    const draw = new OffscreenCanvas(1, 1).getContext('2d')!
    const colours: number[][] = []
    for (const time of times) {
      await new Promise<void>((done, fail) => {
        video.onseeked = () => done()
        video.onerror = () => fail(new Error(`At ${time} s: ${video.error?.message}`))
        video.currentTime = time
      })
      draw.drawImage(video, video.videoWidth / 2, video.videoHeight / 2, 1, 1, 0, 0, 1, 1)
      colours.push([...draw.getImageData(0, 0, 1, 1).data.slice(0, 3)])
    }
    const sound = await new OfflineAudioContext(2, 48_000, 48_000).decodeAudioData(
      await file.arrayBuffer(),
    )
    let peak = 0
    for (const sample of sound.getChannelData(0)) peak = Math.max(peak, Math.abs(sample))
    return { colours, peak }
  }, times)
}

/**
 * `doc` exported as MP4 at 720p and 30 fps through the Export dialog, with the options `more`,
 * and the file checked against the document's own plan (`perPage`: the seconds the dialog gives
 * a page). The file stays in the test's output folder.
 */
async function exportsMp4(doc: ArtboardDocument, more: string[], perPage: number) {
  test.setTimeout(240_000)
  const source = test.info().outputPath(`${doc.name}.glad`)
  const out = test.info().outputPath(`${doc.name}.mp4`)
  await writeFile(source, gladBytes(doc))
  const launched = await launchApp([], [source])
  try {
    const { app, page } = launched
    await stubDialogs(app)
    await closeUpdateQuestion(page)
    const frame = await editor(page, doc.kind === 'deck' ? 'slides' : 'design')
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export (design|video)/ }).click()
    const dialog = frame.getByRole('dialog', { name: 'Export' })
    await dialog.getByTitle('Export as Video').click()
    for (const label of ['MP4', '720p', '30 fps', ...more])
      await dialog.getByRole('button', { name: label, exact: true }).click()
    await expect(dialog.getByRole('checkbox', { name: 'Sound' })).toBeChecked()
    await answerDialogs(app, out)
    await dialog.getByRole('button', { name: 'Export', exact: true }).click()

    // the system's save dialog, with no "Your file is ready" click before it; an export that
    // fails says why in the Export dialog
    const failure = dialog.getByRole('alert')
    await expect
      .poll(async () => (await dialogsAsked(app)).length + (await failure.count()), {
        timeout: 180_000,
      })
      .toBeGreaterThan(0)
    expect(await failure.allInnerTexts()).toEqual([])
    const [asked, ...others] = await dialogsAsked(app)
    // Electron brings its own H.264 encoder on every system, so the export's fallback, WebM,
    // is a fault here, on a Windows without Media Foundation too
    if (asked)
      expect(asked.defaultPath, 'WebM: this Chromium offers no H.264 encoder').toMatch(/\.mp4$/)
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    expect(asked?.kind).toBe('save')
    expect(others).toEqual([])
    await expect(page.getByRole('dialog', { name: 'Your file is ready' })).toHaveCount(0)
    await expect
      .poll(() =>
        stat(out).then(
          ({ size }) => size,
          () => 0,
        ),
      )
      .toBeGreaterThan(1000)

    const plan = planVideo(doc, { pages: [0, 1], perPage })
    const seconds = plan.duration / 1000
    const { videoSeconds, audioSeconds, ...tracks } = await readContainer(out)
    expect(tracks).toEqual({
      container: 'video/mp4',
      video: { codec: 'avc', width: 1280, height: 720, frames: frameCount(plan, 30) },
      // Opus, the fallback, is a fault too: the app carries an AAC encoder for a system
      // without one
      audio: { codec: 'aac', rate: 48_000, channels: 2 },
    })
    expect(Math.abs(videoSeconds - seconds)).toBeLessThan(0.1)
    expect(Math.abs(audioSeconds - seconds)).toBeLessThan(0.1)

    const { colours, peak } = await decode(page, out, [0.2, seconds - 0.2])
    for (const [i, want] of [RED, GREEN].entries())
      expect(
        Math.max(...want.map((v, c) => Math.abs(v - colours[i]![c]!))),
        `the colour ${colours[i]}, not ${want}`,
      ).toBeLessThan(28)
    expect(peak).toBeGreaterThan(0.01)
  } finally {
    await launched.close()
  }
}

test('an MP4 export is H.264', async () => {
  const doc = redThenGreen('Clip deck', 'deck')
  doc.pages[0]!.transitionSound = 'chime'
  doc.pages[1]!.transition = { effect: 'fade', duration: 500 }
  await exportsMp4(doc, ['3 s', 'All (2)'], 3000)
})

test('a video document with sound exports to MP4', async () => {
  const doc = redThenGreen('Clip film', 'video')
  // a video's scenes keep their own lengths, and it exports all of them
  for (const scene of doc.pages) scene.advanceAfter = 1000
  doc.audio = [
    { id: 'm', track: 'music', src: 'chime', name: 'Chime', start: 0, duration: 2000, loop: true },
  ]
  await exportsMp4(doc, [], 5000)
})
