// SPDX-License-Identifier: Apache-2.0
// The video export and chart-focus (docs/spec/motion/build-batches.md, Chart focus).
import { describe, expect, it } from 'vitest'
import { createChart } from '../../chart/data'
import { createPage } from '../../utils/factory'
import { buildTimeline } from '../../animation/timeline'
import { sampledStep } from './split'

const CTX = { width: 1920, height: 1080, seed: 'video' }

describe('the video export and chart-focus', () => {
  it("the video export draws chart-focus's dimming itself and its band, series and line as the player shows them", () => {
    const steps = (type: 'column' | 'line', stops: string) =>
      buildTimeline(
        {
          ...createPage(),
          elements: [
            {
              ...createChart({ type }),
              id: 'c',
              animation: {
                effect: 'chart-focus',
                duration: 2000,
                delay: 0,
                trigger: 'auto',
                order: 0,
                params: { stops },
              },
            },
          ],
        },
        CTX,
      ).auto
    // pointing at columns: each category's opacity is drawn by the compositor, the band by the player
    const tour = steps('column', '0:1 900:3')
    const cats = tour.filter((s) => s.paragraph! < 4)
    expect(cats.every((s) => s.kf?.length && !sampledStep(s))).toBe(true)
    const rest = tour.find((s) => s.paragraph === 4)!
    expect(rest.parts!.map((p) => p.part)).toEqual(['band'])
    expect(sampledStep(rest)).toBe(true)
    // a series engaged or a line moving: the parts are the player's, frame by frame
    for (const s of steps('column', '0:1/2').filter((x) => x.paragraph! < 4))
      expect(sampledStep(s)).toBe(true)
    const line = steps('line', '0:1~2').find((s) => s.paragraph === 4)!
    expect(line.parts!.find((p) => p.part === 'series-0')!.kf[0]!.pts).toBeDefined()
    expect(sampledStep(line)).toBe(true)
  })
})
