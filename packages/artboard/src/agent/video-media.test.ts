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
import { probeMedia, probeSound } from '../media/probe'
import { createMedia } from '../media/media'
import { mediaClipMessage, mediaClips } from './media-report'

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
    expect(out, JSON.stringify((out as { failure?: unknown }).failure)).not.toHaveProperty(
      'failure',
    )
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
    expect(await probeMedia(CLIP_MP4)).toEqual({
      duration: 1000,
      width: 160,
      height: 120,
      audio: true,
    })
    expect(await probeMedia('data:video/mp4;base64,AAAA')).toBeNull()
  })

  it('a clip with media type parameters is read for its sound track', async () => {
    const withCodecs = CLIP_MP4.replace('data:video/mp4;', 'data:video/mp4;codecs=avc1;')
    expect(await probeSound(withCodecs)).toBe(true)
    expect(await probeSound('data:video/mp4;base64,AAAA')).toBe(false)
  })
})

describe('framing a clip (video.md, 11, Framing a clip)', () => {
  /** a portrait clip in the middle of a landscape scene, from 500 ms */
  const portrait = (): ArtboardDocument => {
    const doc = video()
    doc.pages[0]!.elements = [
      {
        ...createMedia({ kind: 'video', src: CLIP_MP4, mimeType: 'video/mp4' }),
        id: 'tall',
        name: 'Tall',
        x: 656,
        y: 0,
        width: 608,
        height: 1080,
        duration: 1000,
        clip: { offset: 200, rate: 2 },
        time: { start: 500, end: 3000 },
      },
    ]
    return doc
  }
  const applied = (doc: ArtboardDocument, ops: unknown[]) => {
    const out = applyDesignOps(doc, ops)
    expect(out, JSON.stringify((out as { failure?: unknown }).failure)).not.toHaveProperty(
      'failure',
    )
    return out as { doc: ArtboardDocument; records: { created?: string }[] }
  }

  it('updateElement frames a video with fit, crop and filters', () => {
    const { doc } = applied(portrait(), [
      {
        op: 'updateElement',
        id: 'tall',
        set: { fit: 'cover', cropScale: 1.2, cropX: 0.3, filters: { blur: 8 } },
      },
      { op: 'updateElement', id: 'tall', set: { filters: { brightness: 80 } } },
    ])
    const el = doc.pages[0]!.elements[0] as MediaElement
    expect(el).toMatchObject({ fit: 'cover', cropScale: 1.2, cropX: 0.3 })
    expect(el.filters).toMatchObject({ blur: 8, brightness: 80, contrast: 100 })
    const back = applied(doc, [{ op: 'updateElement', id: 'tall', set: { fit: 'contain' } }])
    expect(back.doc.pages[0]!.elements[0]).not.toHaveProperty('fit')
  })

  it('addBlurredBackdrop puts a muted, blurred, covering copy behind the clip', () => {
    const { doc, records } = applied(portrait(), [{ op: 'addBlurredBackdrop', id: 'tall' }])
    const [copy, clip] = doc.pages[0]!.elements as MediaElement[]
    expect(clip!.id).toBe('tall')
    expect(records[0]!.created).toBe(copy!.id)
    expect(copy).toMatchObject({
      type: 'media',
      kind: 'video',
      src: CLIP_MP4,
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      fit: 'cover',
      duration: 1000,
      clip: { offset: 200, rate: 2, muted: true },
      time: { start: 500, end: 3000 },
    })
    expect(copy!.filters).toMatchObject({ blur: 20, brightness: 70 })
    expect(applyDesignOps(portrait(), [{ op: 'addBlurredBackdrop', id: 'nope' }])).toHaveProperty(
      'failure',
    )
  })
})

describe('design check: the clips of a document', () => {
  it('design check reports each clip and that its frames are not checked', async () => {
    const doc = video()
    doc.pages[0]!.elements = [
      {
        ...createMedia({ kind: 'video', src: CLIP_MP4, mimeType: 'video/mp4' }),
        id: 'hero',
        name: 'Hero shot',
      },
    ]
    const [clip, ...rest] = await mediaClips(doc)
    expect(rest).toEqual([])
    expect(clip).toMatchObject({
      id: 'hero',
      page: 0,
      kind: 'video',
      duration: 1000,
      width: 160,
      height: 120,
      audio: true,
    })
    expect(clip!.bytes).toBe(
      readFileSync(join(REPO, 'e2e/fixtures/conversion-matrix/viewers/clip.mp4')).length,
    )
    expect(clip!.stored).toBe(CLIP_MP4.length)
    expect(mediaClipMessage(clip!)).toMatch(
      /^video hero \(Hero shot\): 1\.0 s, 160x120, with sound, 9 KB \(12 KB in the \.glad\); design check does not look inside a clip: its frames and its sound are not checked/,
    )
  })
})
