// SPDX-License-Identifier: Apache-2.0
// Searches nearby trace settings by balancing raster error against node count.
import { countNodes, downscale, mae } from './metrics'
import { withoutSubject, type TraceExtras } from './pipeline'
import { rasterize } from './raster'
import type { TraceSettings } from './settings'
import type { Rgba, TraceResult } from './types'

function candidates(base: TraceSettings): TraceSettings[] {
  return [
    base,
    { ...base, detail: Math.max(0, base.detail - 20) },
    { ...base, detail: Math.min(100, base.detail + 20) },
    { ...base, smoothness: Math.max(0, base.smoothness - 20) },
    { ...base, smoothness: Math.min(100, base.smoothness + 20) },
    { ...base, layers: base.layers === 'stacked' ? 'cutout' : 'stacked' },
  ]
}

export async function findBestSettings(
  rgba: Rgba,
  base: TraceSettings,
  trace: (rgba: Rgba, settings: TraceSettings) => Promise<TraceResult>,
  {
    lambda = 0.5,
    longEdge = 400,
    ...extras
  }: { lambda?: number; longEdge?: number } & TraceExtras = {},
): Promise<TraceSettings> {
  // the mask is at the picture's size: applied before the copy is scaled down, so the scores
  // weigh only what the trace keeps
  const picture = downscale(withoutSubject(rgba, base, extras), longEdge)
  let best = base
  let bestScore = Infinity
  for (const settings of candidates(base)) {
    const result = await trace(picture, settings)
    const error = mae(rasterize(result, picture.width, picture.height), picture)
    const nodes = countNodes(result)
    const score = error + (lambda * nodes) / 1000
    if (score < bestScore) {
      best = settings
      bestScore = score
    }
  }
  return best
}
