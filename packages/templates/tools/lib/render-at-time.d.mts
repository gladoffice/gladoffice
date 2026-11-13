// SPDX-License-Identifier: MIT
// Types for render-at-time.mjs (a template drawn at chosen moments; AUTHORING.md, Frames
// at a moment).

/** the CLI's launcher in this checkout */
export const CLI: string
/** `--time`'s moments: whole ms, 0 or more, each once, in order (throws on anything else) */
export function parseTimes(raw: string): number[]
/** `t<ms>.png`, or `p<n>-t<ms>.png` on scene `n`'s clock */
export function frameName(time: number, page?: number): string
/** the CLI calls that draw `template` at `times` (`page`: 1-based, that scene's clock) */
export function renderCalls(opts: {
  template: string
  work: string
  times: number[]
  page?: number
}): string[][]
/** draws `template` at `times` into `out`; the files written */
export function renderAtTime(opts: {
  template: string
  out: string
  times: number[]
  page?: number
  env?: NodeJS.ProcessEnv
}): string[]
