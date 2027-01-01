// SPDX-License-Identifier: Apache-2.0
// The 16-bit sound of a long piece (docs/spec/music/editor.md, Progressive playback).
import { expect, it } from 'vitest'
import { fc } from '../../../tools/testing/properties'
import { PackedSound } from '../src/packed-sound'

it('packed sound is within a 16-bit step of the loudest sample around it, however it is written', async () => {
  const length = 5_000
  const write = fc.record({
    from: fc.integer({ min: 0, max: length - 1 }),
    size: fc.integer({ min: 1, max: length }),
    // silence, a soft passage, full level and over it
    level: fc.constantFrom(0, 1e-4, 1, 3),
  })
  await fc.assert(
    fc.property(fc.array(write, { maxLength: 8 }), (writes) => {
      const sound = new PackedSound(length)
      const plain = new Float32Array(length)
      /** the loudest sample ever written in each block */
      const peaks = [0, 0, 0, 0, 0]
      for (const { from, size, level } of writes) {
        const samples = Float32Array.from(
          { length: Math.min(size, length - from) },
          (_, i) => level * Math.sin(i * 0.37 + from),
        )
        sound.set(samples, from)
        plain.set(samples, from)
        peaks.forEach((peak, k) => {
          const block = plain.subarray(k * 1_024, (k + 1) * 1_024)
          peaks[k] = block.reduce((top, x) => Math.max(top, Math.abs(x)), peak)
        })
      }
      const read = sound.slice()
      peaks.forEach((peak, k) => {
        const block = plain.subarray(k * 1_024, (k + 1) * 1_024)
        // half a step for every time the block was written
        const most = (peak / 65_534) * writes.length * 1.01 + 1e-9
        expect(block.every((x, i) => Math.abs(x - read[k * 1_024 + i]!) <= most)).toBe(true)
      })
      expect(sound.slice(1_000, 3_000)).toEqual(read.slice(1_000, 3_000))
    }),
    { numRuns: 100 },
  )
})
