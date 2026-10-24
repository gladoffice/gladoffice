// SPDX-License-Identifier: Apache-2.0
/**
 * Paired CPU-time benchmark, independent of scheduling delays on a shared machine.
 * Both versions render the same two-second buffer, a one-second hold, default parameters
 * and velocity 1. Silent tail allocation therefore cannot make a version appear faster.
 * bun tools/analyze/spectral-benchmark.ts <previous music-core> [preset ...]
 */
import { join, resolve } from 'node:path'
import type { Voice } from '../../src/synth/instruments/voice'

const [previous, ...presets] = process.argv.slice(2)
if (!previous) throw new Error('usage: spectral-benchmark.ts <previous music-core> [preset ...]')
const versions = []
for (const root of [resolve(previous), resolve(import.meta.dirname, '../..')]) {
  const { SPECTRAL } = await import(join(root, 'src/synth/instruments/spectral.ts'))
  const { loadDataFromDisk } = await import(join(root, 'src/synth/data-disk.ts'))
  const { mulberry32 } = await import(join(root, 'src/synth/prng.ts'))
  loadDataFromDisk()
  versions.push({ voices: SPECTRAL as Record<string, Voice>, mulberry32 })
}
for (const name of presets.length ? presets : Object.keys(versions[1]!.voices)) {
  const renderers = versions.map(({ voices, mulberry32 }) => {
    const voice = voices[name]!
    const midi = Math.round((voice.range[0] + voice.range[1]) / 2)
    const p = Object.fromEntries(
      Object.entries(voice.params).map(([key, spec]) => [key, spec.default]),
    )
    return () =>
      voice.render({
        midi,
        f: 440 * 2 ** ((midi - 69) / 12),
        hold: 1,
        vel: 1,
        p,
        sr: 44100,
        n: 88200,
        rng: mulberry32(1),
      })
  })
  for (let warm = 0; warm < 20; warm++) for (const render of renderers) render()
  const blocks: number[][] = [[], []]
  for (let block = 0; block < 5; block++)
    for (const version of block % 2 ? [1, 0] : [0, 1]) {
      const start = process.cpuUsage()
      for (let repeat = 0; repeat < 4; repeat++) renderers[version]!()
      const cpu = process.cpuUsage(start)
      blocks[version]!.push((cpu.user + cpu.system) / 1000 / 8)
    }
  const median = blocks.map((samples) => [...samples].sort((a, b) => a - b)[2]!)
  console.log(
    JSON.stringify({
      preset: name,
      before: median[0],
      after: median[1],
      unit: 'CPU ms/note-second',
      blocks,
    }),
  )
}
