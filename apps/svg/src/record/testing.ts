// SPDX-License-Identifier: Apache-2.0
// Recordings made up for the tests: what the page would answer for a script's motion.
import { importSvg } from '../io/svg-import'
import { AT, frameMs, RECORD_FRAMES, type Recording, type Sample } from './protocol'

export const scripted = (inside: string) =>
  importSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200"><script>go()</script>${inside}</svg>`,
  ).project

/** An element at `x`, `y`, black and without a stroke, but for what `change` says. */
export function sample(
  x: number,
  y: number,
  d = '',
  change: Partial<Record<'opacity' | 'strokeWidth', number>> & {
    matrix?: number[]
    fill?: number[]
    stroke?: number[]
  } = {},
): Sample {
  const n = [...(change.matrix ?? [1, 0, 0, 1, x, y]), 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0]
  n[AT.opacity] = change.opacity ?? 1
  n[AT.strokeWidth] = change.strokeWidth ?? 1
  if (change.fill) n.splice(AT.fill, 4, ...change.fill)
  if (change.stroke) n.splice(AT.stroke, 4, ...change.stroke)
  return { n, dash: 'none', d }
}

export const recording = (
  key: string,
  base: Sample | null,
  at: (ms: number) => Sample,
  more: Partial<Recording> = {},
): Recording => ({
  elements: [
    { key, base, samples: Array.from({ length: RECORD_FRAMES }, (_, k) => at(frameMs(k))) },
  ],
  added: [],
  losses: [],
  ...more,
})
