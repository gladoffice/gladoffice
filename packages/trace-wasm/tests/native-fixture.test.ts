// SPDX-License-Identifier: Apache-2.0
// The WebAssembly tracer's text for a scene drawn in integers, kept in tests/fixtures/: the
// desktop app's native tracer is checked against the same files (apps/desktop/native/core/
// src/native/trace.rs, the_native_trace_matches_the_web_builds). UPDATE_FIXTURES=1 rewrites them
// after a change of the tracer.
import { readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import type { Regions } from '../src/regions'
import { loadTraceText } from '../src/wasm'

const STACKED = [0, 90, 4, 45, 1.8, 10, 2]
const CUTOUT = [1, 90, 4, 45, 1.8, 10, 2]

/** trace.rs's `scene`, pixel for pixel */
function scene(width: number, height: number): Regions {
  const labels = new Uint32Array(width * height)
  let layers = 1
  const stamp = (inside: (x: number, y: number) => boolean) => {
    let any = false
    for (let p = 0; p < labels.length; p++)
      if (inside(p % width, Math.floor(p / width))) {
        labels[p] = layers
        any = true
      }
    if (any) layers++
  }
  const div = (a: number, b: number) => Math.floor(a / b)
  const d2 = (x: number, y: number, cx: number, cy: number) => (x - cx) ** 2 + (y - cy) ** 2
  for (let i = 0; i < 6; i++) {
    const [cx, cy, r] = [
      div(width * (15 + 14 * i), 100),
      div(height * 30, 100),
      div(width * 6, 100),
    ]
    stamp((x, y) => d2(x, y, cx, cy) < r * r)
  }
  for (let i = 0; i < 4; i++) {
    const [cx, cy] = [div(width * (20 + 20 * i), 100), div(height * 70, 100)]
    const [outer, inner] = [div(width * 8, 100), div(width * 4, 100)]
    stamp((x, y) => d2(x, y, cx, cy) < outer * outer && d2(x, y, cx, cy) > inner * inner)
  }
  for (let i = 0; i < 5; i++) {
    const top = div(height * (880 + 20 * i), 1000)
    const bottom = top + Math.max(1, div(height * 12, 1000))
    stamp((x, y) => y >= top && y < bottom && x > div(width, 10) && x < div(width * 9, 10))
  }
  return { width, height, labels, color: new Uint8Array(layers), scale: 1 }
}

it('the fixtures are the WebAssembly tracer’s text for the scene', async () => {
  const wasm = new URL('../generated/trace.wasm', import.meta.url)
  const text = await loadTraceText(await readFile(wasm))
  const map = scene(600, 400)
  for (const [name, params] of [
    ['stacked', STACKED],
    ['cutout', CUTOUT],
  ] as const) {
    const file = new URL(`./fixtures/scene-${name}.txt`, import.meta.url)
    const traced = await text(map, [...params])
    if (process.env.UPDATE_FIXTURES) writeFileSync(file, traced)
    expect(traced, name).toBe(readFileSync(file, 'utf8'))
    expect(traced.split('\n').filter(Boolean)).toHaveLength(map.color.length)
  }
})
