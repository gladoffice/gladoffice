// SPDX-License-Identifier: Apache-2.0
// HyperFrames carries chart-focus (docs/spec/motion/build-batches.md, Chart focus).
import { describe, expect, it } from 'vitest'
import { createChart } from '../../chart/data'
import { createPage } from '../../utils/factory'
import { buildTimeline } from '../../animation/timeline'
import { sceneMotion } from './motion'

const CTX = { width: 1920, height: 1080, seed: 'hf' }
const chart = (type: 'column' | 'line', stops: string) => ({
  ...createChart({ type }),
  id: 'c',
  animation: {
    effect: 'chart-focus' as const,
    duration: 2000,
    delay: 0,
    trigger: 'auto' as const,
    order: 0,
    params: { stops },
  },
})
const motion = (el: ReturnType<typeof chart>, duration = 2500) =>
  sceneMotion(buildTimeline({ ...createPage(), elements: [el] }, CTX), {
    scope: '#scene-1',
    name: 'hf1',
    sceneWindow: { start: 0, duration },
  })
/** the keyframes the rule on `target` plays */
const keyframesOf = (css: string, target: string) => {
  const rule = css.split('\n').find((l) => l.startsWith(`#scene-1 ${target}{`))
  expect(rule, target).toBeDefined()
  const name = /animation:(\S+) /.exec(rule!)![1]!
  return new RegExp(`@keyframes ${name}\\{([^\\n]*)\\}`).exec(css)![1]!
}

describe('HyperFrames and chart-focus', () => {
  it("HyperFrames carries chart-focus's dimming, band and series as CSS keyframes", () => {
    const { css, lossy } = motion(chart('column', '0:1 1000:2/0'))
    // a category's group dims to 30 %
    expect(keyframesOf(css, '[data-el-id="c"] [data-para-index="0"]')).toMatch(/opacity:0\.3[;}]/)
    // the band: hidden as drawn before and after the run, shown and moved by whole slots
    const band = keyframesOf(
      css,
      '[data-el-id="c"] [data-para-index="4"] [data-motion-part="band"]',
    )
    expect(band).toMatch(/^0%\{opacity:0;translate:/)
    expect(band).toMatch(/translate:200% 0px/)
    expect(band).toMatch(/100%\{opacity:0;/)
    // a series inside its category's group
    expect(
      keyframesOf(css, '[data-el-id="c"] [data-para-index="3"] [data-motion-part="series-1"]'),
    ).toMatch(/opacity:0\.17[;}]/)
    // nothing is lost
    expect([...lossy.keys()]).toEqual([])
  })

  it("the line's points are not carried: the chart is listed", () => {
    const { lossy } = motion(chart('line', '0:1~2'))
    expect([...lossy.entries()]).toEqual([['c#4', 'other']])
  })
})
