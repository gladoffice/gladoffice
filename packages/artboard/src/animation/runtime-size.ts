// SPDX-License-Identifier: Apache-2.0
/**
 * The exported runtime's size as it ships (docs/spec/motion.md, 9, Budgets): the sources a
 * page carries (player, reduction, hooks, pieces, material masks, segmenter, scroll module)
 * joined, minified by esbuild as the app's build and the CLI's design page minify them,
 * then gzipped. The budget tests measure it.
 */
import { gzipSync } from 'node:zlib'
import { transformWithEsbuild } from 'vite'
import { HOOKS_SOURCE } from './hooks'
import { MATERIAL_SOURCE } from './material'
import { PIECES_SOURCE } from './pieces'
import { PLAYER_SOURCE } from './player'
import { REDUCE_SOURCE } from './reduce'
import { SCROLL_SOURCE } from './scroll-dom'
import { SEGMENT_SOURCE } from './segment'

/** the runtime budget, gzip bytes */
export const RUNTIME_BUDGET = 14 * 1024

/** the browsers the app's build targets (apps/web/vite.config.ts, build.target) */
const TARGET = ['es2022', 'chrome120', 'firefox120', 'safari17']

/** the runtime's gzip bytes: minified as it ships, and unminified (as `toString()` gives it) */
export async function runtimeSize(): Promise<{ minified: number; unminified: number }> {
  const source = [
    PLAYER_SOURCE,
    REDUCE_SOURCE,
    HOOKS_SOURCE,
    PIECES_SOURCE,
    MATERIAL_SOURCE,
    SEGMENT_SOURCE,
    SCROLL_SOURCE,
  ].join('\n')
  const { code } = await transformWithEsbuild(source, 'runtime.js', {
    minify: true,
    target: TARGET,
    legalComments: 'none',
  })
  return { minified: gzipSync(code).length, unminified: gzipSync(source).length }
}
