// SPDX-License-Identifier: Apache-2.0
// Clips from outside in a video in the CLI (docs/spec/video.md, 11, Clips from outside): a
// video file added through the ops, design check's report of each clip, render's frames.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { findBrowser } from '../src/formats/diagrams'
import { createDocument } from '@gladoffice/artboard/utils/factory'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { serializeDesign } from '../src/formats/design'
import { readGladFile, run, tempDir } from './helpers'

const REPO = join(__dirname, '../../..')
/** a 1 s 160 x 120 H.264 clip with an AAC track */
const CLIP = join(REPO, 'e2e/fixtures/conversion-matrix/viewers/clip.mp4')

async function apply(file: string, ops: unknown[]) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  return run(['design', 'apply', file, '--ops', opsFile, '--json'])
}

/** a 1 s 160 x 120 VP9 clip of ffmpeg's test pattern (fixed bars, a frame counter) */
const WEBM = join(REPO, 'e2e/fixtures/conversion-matrix/viewers/clip.webm')

/** a new 16:9 video with the clip added as `hero` over its whole frame */
async function heroVideo(dir: string) {
  const file = join(dir, 'hero.glad')
  const made = await run(['design', 'create', '--kind', 'video', '--out', file, '--json'])
  expect(made.code, made.stdout).toBe(0)
  const clip = join(dir, 'shot.mp4')
  copyFileSync(CLIP, clip)
  const r = await apply(file, [
    { op: 'setSceneLength', page: 0, length: 2000 },
    {
      op: 'addElement',
      page: 0,
      element: { type: 'image', id: 'hero', src: clip, x: 0, y: 0, width: 1920, height: 1080 },
    },
    { op: 'setMediaClip', id: 'hero', fadeIn: 200 },
  ])
  expect(r.code, r.stdout).toBe(0)
  return file
}

describe('gladoffice design: clips from outside', () => {
  it('a video file path in addElement is a video element with its length', async () => {
    const file = await heroVideo(tempDir())
    const el = (await readGladFile(file)).pages[0].elements[0]
    expect(el).toMatchObject({
      id: 'hero',
      type: 'media',
      kind: 'video',
      mimeType: 'video/mp4',
      duration: 1000,
      width: 1920,
      height: 1080,
    })
    expect(el.src).toMatch(/^data:video\/mp4;base64,/)
  })

  it('setSceneLength takes the length of a clip the same batch adds', async () => {
    const dir = tempDir()
    const file = join(dir, 'cut.glad')
    const made = await run(['design', 'create', '--kind', 'video', '--out', file, '--json'])
    expect(made.code, made.stdout).toBe(0)
    copyFileSync(CLIP, join(dir, 'shot.mp4'))
    const r = await apply(file, [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'image', id: 'shot', src: join(dir, 'shot.mp4'), x: 0, y: 0 },
      },
      { op: 'setSceneLength', page: 0, clip: 'shot' },
    ])
    expect(r.code, r.stdout).toBe(0)
    const doc = await readGladFile(file)
    expect(doc.pages[0].advanceAfter).toBe(1000)
    expect(doc.pages[0].elements[0]).toMatchObject({ id: 'shot', duration: 1000 })
  })

  it('design check reports each clip and that its frames are not checked', async () => {
    const file = await heroVideo(tempDir())
    const r = await run(['design', 'check', file, '--json'])
    const clip = r.json().detail.issues.find((i: { code: string }) => i.code === 'media_clip')
    expect(clip, r.stdout).toMatchObject({ level: 'info', path: 'page 0' })
    expect(clip.message).toMatch(/^video hero: 1\.0 s, 160x120, with sound, 9 KB/)
    expect(clip.message).toContain('its frames and its sound are not checked')
  })

  it.skipIf(!findBrowser())(
    'render draws a clip at its moment, as the export does',
    async () => {
      const dir = tempDir()
      const file = join(dir, 'small.glad')
      const made = await run([
        'design',
        'create',
        '--kind',
        'video',
        '--blank',
        '640x480',
        '--out',
        file,
        '--json',
      ])
      expect(made.code, made.stdout).toBe(0)
      copyFileSync(WEBM, join(dir, 'shot.webm'))
      const r = await apply(file, [
        { op: 'setSceneLength', page: 0, length: 1000 },
        {
          op: 'addElement',
          page: 0,
          element: {
            type: 'image',
            id: 'shot',
            src: join(dir, 'shot.webm'),
            x: 0,
            y: 0,
            width: 640,
            height: 480,
          },
        },
      ])
      expect(r.code, r.stdout).toBe(0)
      const frame = async (time: number) => {
        const out = await run([
          'render',
          file,
          '--out',
          join(dir, 'frames'),
          '--time',
          String(time),
          '--json',
        ])
        expect(out.code, out.stdout).toBe(0)
        return PNG.sync.read(readFileSync(out.json().detail.files[0].path))
      }
      const rgb = (png: PNG, x: number, y: number) => [
        ...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3),
      ]
      // the frame counter, 4x the clip's own 125-145 x 45-75 px
      const counter = (png: PNG) =>
        Array.from({ length: 60 }, (_, k) =>
          rgb(png, 500 + (k % 6) * 14, 180 + Math.floor(k / 6) * 12).join(),
        ).join(' ')
      const early = await frame(100)
      const late = await frame(900)
      // the clip's magenta bar, not a play icon on grey
      for (const png of [early, late]) {
        const [r0, g0, b0] = rgb(png, 200, 160)
        expect([r0! > 200, g0! < 60, b0! > 200], JSON.stringify(rgb(png, 200, 160))).toEqual([
          true,
          true,
          true,
        ])
      }
      expect(counter(early)).not.toBe(counter(late))
    },
    600_000,
  )

  it.skipIf(!findBrowser())(
    'render --transitions draws a frame inside a transition',
    async () => {
      const dir = tempDir()
      const doc: ArtboardDocument = {
        ...createDocument({ width: 200, height: 100 }),
        kind: 'video',
      }
      const [one] = doc.pages
      one!.background = '#ff0000'
      one!.advanceAfter = 1000
      doc.pages.push({
        ...one!,
        id: 'two',
        background: '#0000ff',
        transition: { effect: 'fade', duration: 1000 },
      })
      const file = join(dir, 'cut.glad')
      writeFileSync(file, await serializeDesign(doc))
      const pixel = async (time: number, extra: string[] = []) => {
        const r = await run([
          'render',
          file,
          '--out',
          join(dir, 'f'),
          '--time',
          String(time),
          ...extra,
          '--json',
        ])
        expect(r.code, r.stdout).toBe(0)
        const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
        const at = (50 * png.width + 100) * 4
        return [png.data[at]!, png.data[at + 2]!]
      }
      // at rest: the second scene alone; with transitions: the red scene fading out under it
      expect(await pixel(1500)).toEqual([0, 255])
      const [early] = await pixel(1150, ['--transitions'])
      const [late, blue] = await pixel(1500, ['--transitions'])
      expect(early! > late! && late! > 0 && blue! < 255, `${early} ${late} ${blue}`).toBe(true)
      const bad = await run(['render', file, '--out', join(dir, 'f'), '--transitions', '--json'])
      expect(bad.code).toBe(1)
    },
    600_000,
  )
})
