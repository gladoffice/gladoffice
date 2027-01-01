// SPDX-License-Identifier: Apache-2.0
// Lines kept as text over a trace (docs/spec/svg-editor.md, Trace image › Keep text as text).
import { parseHexColor } from '@gladoffice/ui/color'
import { nearestColor } from './palette'
import type { TraceSettings } from './settings'
import { hex } from './svg'
import type { TraceResult, TracedText } from './types'

/** what was read of a picture; without text to keep only `texts`, empty, and why */
export interface KeptText<P> {
  texts: TracedText[]
  /** the picture without the texts, to trace, and its size, which they are measured in */
  ground?: P
  size?: { width: number; height: number }
  /** why the text could not be read */
  unread?: string
}

/** the text `lift` takes out of a picture; the trace goes on without it when that fails */
export async function keptText<P>(
  lift: () => Promise<KeptText<P> | null>,
  signal?: AbortSignal,
): Promise<KeptText<P>> {
  try {
    return (await lift()) ?? { texts: [] }
  } catch (error) {
    signal?.throwIfAborted()
    return { texts: [], unread: (error as Error).message }
  }
}

/**
 * `result` with the kept texts at the size it was traced at. In Black & white and with a strict
 * palette a text takes the nearest colour the trace may use.
 */
export function withTexts(
  result: TraceResult,
  { texts, size = result, unread }: KeptText<unknown>,
  { mode, palette }: Pick<TraceSettings, 'mode' | 'palette'>,
): TraceResult {
  const [kx, ky] = [result.width / size.width, result.height / size.height]
  const only = palette?.strict ? palette.colors : mode === 'bw' ? BLACK_WHITE : null
  const allowed = (color: string) => {
    const { r, g, b } = parseHexColor(color)!
    return only ? hex(nearestColor([r, g, b], only)) : color
  }
  return {
    ...result,
    texts: texts.map((t) => ({
      ...t,
      x: t.x * kx,
      y: t.y * ky,
      size: t.size * ky,
      color: allowed(t.color),
    })),
    ...(unread === undefined ? {} : { unread }),
  }
}

const BLACK_WHITE: [number, number, number][] = [
  [0, 0, 0],
  [255, 255, 255],
]
