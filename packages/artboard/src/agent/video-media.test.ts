// SPDX-License-Identifier: Apache-2.0
// Clips from outside in a video through the design ops (docs/spec/video.md, 11, Clips from
// outside): an added video file is a video element from the start.
import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ArtboardDocument, MediaElement } from '../types'
import { createDocument } from '../utils/factory'
import { applyDesignOps } from './design-ops'
import { registerVideoOps } from './video-ops'
import { probeMedia } from '../media/probe'

const REPO = join(__dirname, '../../../..')
/** a 1 s 160 x 120 H.264 clip with an AAC track (the conversion matrix's own) */
const CLIP_MP4 = `data:video/mp4;base64,${readFileSync(join(REPO, 'e2e/fixtures/conversion-matrix/viewers/clip.mp4')).toString('base64')}`

beforeAll(() => registerVideoOps())

const video = (): ArtboardDocument => ({
  ...createDocument({ name: 'Clip', width: 1920, height: 1080 }),
  kind: 'video',
})

describe('a video file added through the ops', () => {
  it('addElement with a video src makes a video element', () => {
    const out = applyDesignOps(video(), [
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'image',
          id: 'hero',
          name: 'Hero shot',
          src: CLIP_MP4,
          x: 0,
          y: 0,
          width: 1920,
          height: 1080,
        },
      },
      { op: 'setMediaClip', id: 'hero', fadeIn: 200 },
    ])
    expect(out, JSON.stringify((out as { failure?: unknown }).failure)).not.toHaveProperty('failure')
    const el = (out as { doc: ArtboardDocument }).doc.pages[0]!.elements[0] as MediaElement
    expect(el).toMatchObject({
      id: 'hero',
      type: 'media',
      kind: 'video',
      name: 'Hero shot',
      mimeType: 'video/mp4',
      src: CLIP_MP4,
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
    })
    expect(el).not.toHaveProperty('cropScale')
  })
})

describe('a clip read from its container', () => {
  it('a clip from outside is read for its length, size and sound', async () => {
    expect(await probeMedia(CLIP_MP4)).toEqual({ duration: 1000, width: 160, height: 120, audio: true })
    expect(await probeMedia('data:video/mp4;base64,AAAA')).toBeNull()
  })
})
