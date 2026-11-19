// SPDX-License-Identifier: Apache-2.0
// The explainer recipe for a video (docs/spec/video.md, 6, Explainer recipe; video-gaps item 19).
import { afterEach, describe, expect, it } from 'vitest'
import { readGuide } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument } from '../types'
import { createDocument } from '../utils/factory'
import { motionCheck } from '../video/motion-check'
import { critiqueDesign, estimateLayouter } from './critic'
import { applyDesignOps } from './design-ops'
import { artboardGuideTopics } from './tools'
import { EXPLAINER_EXAMPLE_OPS, VIDEO_EXPLAINER_GUIDE } from './video-explainer-guide'
import { VIDEO_MOTION_GUIDE } from './video-motion-guide'
import { dropVideoOps, registerVideoOps } from './video-ops'

afterEach(() => dropVideoOps())

describe('the video explainer guide', () => {
  it('the explainer guide holds the recipe and a worked example in ops', () => {
    for (const part of [
      'One point',
      'One running example',
      'One visible change proves the point',
      'from a formula or the data',
      'never nudge a diagram into place by eye',
      'One colour per quantity',
      'palette spectrum or palette data',
      "narration's word timings",
      'Illustrative, not to scale',
      'single-shot explainer',
      'the line explainer',
      'Worked example',
    ])
      expect(VIDEO_EXPLAINER_GUIDE, part).toContain(part)
    // every op of the example, as JSON, one a line
    for (const op of EXPLAINER_EXAMPLE_OPS)
      expect(VIDEO_EXPLAINER_GUIDE).toContain(JSON.stringify(op))
    expect(VIDEO_EXPLAINER_GUIDE.split('\n').filter((l) => l.trim()).length).toBeLessThanOrEqual(45)
    // the motion guide points to it
    expect(VIDEO_MOTION_GUIDE).toContain('guide video-explainer')
  })

  it("the explainer guide's example ops apply to a video", () => {
    registerVideoOps()
    const blank: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
    }
    const r = applyDesignOps(blank, EXPLAINER_EXAMPLE_OPS)
    if ('failure' in r) throw new Error(r.failure.error)
    const doc = r.doc
    expect(doc.pages[0]!.notes).toBe('explainer\nkey 4500')
    // the refracted beam is turned by the angle the law gives: 90° - asin(sin 45° / 1.33)
    const out = doc.pages[0]!.elements.find((e) => e.id === 'out')!
    expect(out.rotation).toBeCloseTo(
      90 - (Math.asin(Math.sin(Math.PI / 4) / 1.33) * 180) / Math.PI,
      0,
    )
    // it starts where the incoming beam ends
    const start = (e: typeof out) => {
      const r = (e.rotation * Math.PI) / 180
      const cx = e.x + e.width / 2
      const cy = e.y + e.height / 2
      return [
        cx - (Math.cos(r) * e.width) / 2,
        cy - (Math.sin(r) * e.width) / 2,
        cx + (Math.cos(r) * e.width) / 2,
        cy + (Math.sin(r) * e.width) / 2,
      ]
    }
    const inn = doc.pages[0]!.elements.find((e) => e.id === 'in')!
    expect(start(inn)[2]).toBeCloseTo(start(out)[0], -1)
    expect(start(inn)[3]).toBeCloseTo(start(out)[1], -1)
    // a clean example: no crossing or overlap, no long-shot warning for the declared single shot
    const issues = critiqueDesign(doc, { layouter: estimateLayouter })
    expect(issues.filter((i) => ['crossing', 'overlap', 'off-page'].includes(i.check))).toEqual([])
    expect(motionCheck(doc).findings.filter((f) => f.check === 'shot-length')).toEqual([])
  })

  it('is a guide topic of a video document only', () => {
    const names = () => artboardGuideTopics().map((t) => t.name)
    expect(names()).not.toContain('video-explainer')
    registerVideoOps()
    expect(names()).toContain('video-explainer')
    expect(readGuide(artboardGuideTopics(), { topic: 'video-explainer' }).output).toBe(
      VIDEO_EXPLAINER_GUIDE,
    )
  })
})
