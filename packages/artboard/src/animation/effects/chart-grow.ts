// SPDX-License-Identifier: Apache-2.0
// Chart grow (docs/spec/motion.md, 2.5 and 9.10): on a chart's parts, bars rise from the
// baseline category by category, points pop as the line passes, lines draw from the
// left, areas fill up, radar webs open from the centre, pies sweep clockwise. The chart's
// frame, axes and labels are there from the start.
import type { MotionKeyframe } from '../frame'
import type { EffectContext, MotionEffect } from '../registry'
import { sweepFrames } from './kit-b2'

const UP: MotionKeyframe[] = [
  { o: 0, inset: [100, 0, 0, 0] },
  { o: 1, inset: [0, 0, 0, 0] },
]
const RIGHT: MotionKeyframe[] = [
  { o: 0, inset: [0, 100, 0, 0] },
  { o: 1, inset: [0, 0, 0, 0] },
]
const POP: MotionKeyframe[] = [
  { o: 0, opacity: 0, scale: 0 },
  { o: 0.6, opacity: 1, scale: 1.25 },
  { o: 1, scale: 1 },
]

/** the keyframes of one part of a chart (`part` the categories' count: the rest) */
export function chartPart(ctx: Pick<EffectContext, 'chart' | 'part'>): MotionKeyframe[] {
  const chart = ctx.chart
  // not on a chart's parts (the Animate panel on another element): the whole rises
  if (!chart || !ctx.part) return UP
  const type = chart.type
  if (ctx.part.index < chart.categories) {
    if (type === 'column' || type === 'combo') return UP
    if (type === 'bar') return RIGHT
    return POP
  }
  if (type === 'pie' || type === 'doughnut') return sweepFrames()
  if (type === 'radar')
    return [
      { o: 0, circle: [0, 50, 50] },
      { o: 1, circle: [75, 50, 50] },
    ]
  if (type === 'area' || type === 'column') return UP
  return RIGHT
}

export const chartGrow: MotionEffect = {
  id: 'chart-grow',
  kind: 'entrance',
  duration: 1200,
  easing: 'reveal',
  // the easing runs over the whole of each part (a pie's sweep has a keyframe each 30°)
  curve: true,
  params: { by: 'category', stagger: 60 },
  keyframes: chartPart,
  reduced: 'fade',
  // PowerPoint's chart build by category (pptx-artboard writes the steps)
  pptx: { effect: 'wipe', direction: 'bottom' },
  video: 'exact',
}
