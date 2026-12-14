// SPDX-License-Identifier: Apache-2.0
// A small stamping loop over the brush engine's pure functions, for the tests and the
// contact sheet only (docs/spec/image-editor.md, Brush engine). The editor's own stroke
// (src/paint.ts) takes these functions up in batch 2a; this loop is not that stroke: its
// spacing, taper and build-up are stand-ins.
import { pressureCurve, type PressureShape } from '../../src/brush/curve'
import { fieldValue } from '../../src/brush/fields'
import { grainCoverage, sampleGrain, sampleTip, type GrayMap } from '../../src/brush/grain'
import { dabFlow, depositToward, inkAt, inkDeposit } from '../../src/brush/ink'
import { TIP_SPACING, type TipId } from '../../src/brush/media'
import type { BrushValues } from '../../src/brush/presets'
import { jitter, pickVariant } from '../../src/brush/random'
import { resample, type StrokePoint } from '../../src/brush/resample'

/**
 * The coverage (0–1 a pixel, before the stroke's opacity) of one stroke of `values` over a
 * `w` × `h` canvas; `tips` are the bitmap tip's variants (none: the round or flat shape),
 * `paper` the picture's paper.
 */
export function paintStroke(
  w: number,
  h: number,
  points: StrokePoint[],
  values: BrushValues,
  tips: GrayMap[] | null,
  paper: GrayMap | null,
  seed = 1,
  out = new Float32Array(w * h),
): Float32Array {
  const v = (path: string) => fieldValue(values, path) as number
  const share = (path: string) => v(path) / 100
  const size = v('size')
  const shape = fieldValue(values, 'tip.shape') as string
  const sizeCurve = fieldValue(values, 'dynamics.sizeCurve') as PressureShape
  const flowCurve = fieldValue(values, 'dynamics.flowCurve') as PressureShape
  const follows = fieldValue(values, 'tip.angleFollowsStroke') as boolean
  const roundness = share('tip.roundness')
  const hard = Math.min(0.99, share('hardness'))
  const spacing = TIP_SPACING[shape as TipId] ?? 0.1
  const variation = {
    scatter: share('dynamics.scatter'),
    sizeJitter: share('dynamics.sizeJitter'),
    angleJitter: v('dynamics.angleJitter'),
  }
  let length = 0
  for (let i = 1; i < points.length; i++)
    length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y)
  const sizeAt = (pressure: number) =>
    size * pressureCurve(sizeCurve, share('dynamics.sizeMin'), pressure)
  const dabs = resample(points, (d) => Math.max(0.5, spacing * sizeAt(d.pressure)))
  const taperStart = v('dynamics.taperStart')
  const taperEnd = v('dynamics.taperEnd')
  const flow = dabFlow(share('flow'), spacing)
  dabs.forEach((d, index) => {
    const j = jitter(seed, index, variation)
    let taper = 1
    if (taperStart > 0) taper = Math.min(taper, d.distance / taperStart)
    if (taperEnd > 0) taper = Math.min(taper, (length - d.distance) / taperEnd)
    const r = Math.max(0.5, (sizeAt(d.pressure) * j.size * Math.max(0, taper)) / 2)
    const pressureFlow = pressureCurve(flowCurve, share('dynamics.flowMin'), d.pressure)
    const ink = inkAt(d.distance, size, share('ink.load'), share('ink.depletion'))
    const angle = (follows ? d.direction : 0) + (v('tip.angle') * Math.PI) / 180 + j.angle
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const mask = tips?.length ? tips[pickVariant(seed, index, tips.length)]! : null
    const cx = d.x + j.dx * size
    const cy = d.y + j.dy * size
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, Math.ceil(cy + r) + 1); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, Math.ceil(cx + r) + 1); x++) {
        const dx = x + 0.5 - cx
        const dy = y + 0.5 - cy
        const u = (dx * c + dy * s) / r
        const t = (dy * c - dx * s) / (r * roundness)
        let value: number
        if (mask) value = sampleTip(mask, u, t)
        else {
          const dist = shape === 'round' ? Math.hypot(u, t) : Math.sqrt(Math.sqrt(u ** 4 + t ** 4))
          value = dist >= 1 ? 0 : dist <= hard ? 1 : (1 - dist) / (1 - hard)
        }
        if (value <= 0) continue
        let cov = inkDeposit(value, ink) * pressureFlow
        if (paper)
          cov = grainCoverage(cov, sampleGrain(paper, x + 0.5, y + 0.5, 1), share('texture.grain'))
        const p = y * w + x
        out[p] = depositToward(out[p]!, cov, flow)
      }
  })
  return out
}
