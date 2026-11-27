// SPDX-License-Identifier: Apache-2.0
// Searches nearby trace settings by balancing raster error against node count.
import { countNodes, downscale, mae } from './metrics'
import { rasterize } from './raster'
import type { TraceSettings } from './settings'
import type { Rgba, TraceResult } from './types'

interface CandidateScore {
  settings: TraceSettings
  error: number
  nodes: number
  score: number
}

export function candidates(base: TraceSettings): TraceSettings[] {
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
    signal,
  }: { lambda?: number; longEdge?: number; signal?: AbortSignal } = {},
): Promise<{ settings: TraceSettings; scores: CandidateScore[] }> {
  const checkAbort = () => {
    if (signal?.aborted)
      throw new DOMException('The trace settings search was aborted.', 'AbortError')
  }
  checkAbort()
  const picture = downscale(rgba, longEdge)
  const scores: CandidateScore[] = []
  let best = base
  let bestScore = Infinity
  for (const settings of candidates(base)) {
    const result = await trace(picture, settings)
    checkAbort()
    const error = mae(rasterize(result, picture.width, picture.height), picture)
    const nodes = countNodes(result)
    const score = error + (lambda * nodes) / 1000
    scores.push({ settings, error, nodes, score })
    if (score < bestScore) {
      best = settings
      bestScore = score
    }
  }
  return { settings: best, scores }
}
