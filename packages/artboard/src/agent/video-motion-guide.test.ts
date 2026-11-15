// SPDX-License-Identifier: Apache-2.0
// The motion guide for a video (docs/spec/video.md, 6, Motion guide).
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readGuide } from '@gladoffice/platform/op-catalog'
import { designOpCatalogBody } from './design-ops'
import { artboardGuideTopics } from './tools'
import { dropVideoOps, registerVideoOps } from './video-ops'
import {
  ARROW_POINTER_PATH,
  ARROW_POINTER_SRC,
  HAND_POINTER_PATH,
  HAND_POINTER_SRC,
  VIDEO_MOTION_GUIDE,
} from './video-motion-guide'

const asset = (id: string) =>
  readFileSync(new URL(`../../../../apps/svg/samples/files/${id}.svg`, import.meta.url), 'utf8')

describe('the video motion guide', () => {
  it('is a guide topic of a video document only', () => {
    const names = () => artboardGuideTopics().map((t) => t.name)
    expect(names()).not.toContain('video-motion')
    registerVideoOps()
    try {
      expect(names()).toContain('video-motion')
      expect(readGuide(artboardGuideTopics(), { topic: 'video-motion' }).output).toBe(
        VIDEO_MOTION_GUIDE,
      )
    } finally {
      dropVideoOps()
    }
    expect(names()).not.toContain('video-motion')
  })

  it('covers treatment, shots, beats, easing, density, cuts, type, photos, footage and a demo', () => {
    for (const part of [
      'carrier',
      'signature shot',
      'Shot table',
      'video.beats',
      'reveal',
      'glide',
      'leave',
      'at most a third of the elements',
      'more than 1.5 s',
      'at least 2 s',
      'no fade or dissolve',
      '0.5 s plus 0.3 s per word',
      'Ken Burns) is texture',
      '1.15 times',
      'One grade and grain for the whole film: setFilm',
      'well-paced animated slides',
      'Lower third',
      'Picture in picture',
      'Device frame',
      'software demo',
      'ripple',
      'design check reports motion problems for videos',
      'Film a subject, not a page',
      'No slide stacks',
      'Something turns',
      'Cross, then land',
      'never freezes',
      'Pivot',
    ])
      expect(VIDEO_MOTION_GUIDE).toContain(part)
    // about 60-90 lines of guidance, plus the two pointer pictures
    const lines = VIDEO_MOTION_GUIDE.split('\n').filter((l) => l.trim()).length
    expect(lines).toBeGreaterThanOrEqual(50)
    expect(lines).toBeLessThanOrEqual(90)
  })

  it('names only ops the video catalog has', () => {
    registerVideoOps()
    try {
      const ops = new Set(designOpCatalogBody().ops.map((e) => e.op))
      for (const op of [
        'addAnimation',
        'setTransition',
        'groupElements',
        'setElementTime',
        'setMediaClip',
        'splitElement',
        'setCaptions',
        'addCaption',
      ]) {
        expect(VIDEO_MOTION_GUIDE).toContain(op)
        expect(ops.has(op), op).toBe(true)
      }
    } finally {
      dropVideoOps()
    }
  })

  it("the pointer pictures are the SVG assets' drawings", () => {
    for (const [id, path, src] of [
      ['svg-cursor-arrow', ARROW_POINTER_PATH, ARROW_POINTER_SRC],
      ['svg-cursor-hand', HAND_POINTER_PATH, HAND_POINTER_SRC],
    ] as const) {
      expect(asset(id)).toContain(`d="${path}"`)
      expect(src).toMatch(/^data:image\/svg\+xml;base64,/)
      expect(Buffer.from(src.split(',')[1]!, 'base64').toString()).toContain(`d="${path}"`)
      expect(VIDEO_MOTION_GUIDE).toContain(src)
      expect(VIDEO_MOTION_GUIDE).toContain(id)
    }
  })
})
