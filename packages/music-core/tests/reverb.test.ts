// SPDX-License-Identifier: Apache-2.0
// The reverb's network alone (docs/spec/music/synthesizer.md, Synthesizer).
import { expect, it } from 'vitest'
import { reverbPlan, reverbState, reverberateFrom } from '../src/synth/reverb'

const SR = 8000

it('the reverb comes to rest in a long silence', () => {
  const plan = reverbPlan({ decay: 0.2, preDelayMs: 20, damping: 0.5, wet: 1 }, SR)
  const state = reverbState(plan)
  const values = () => [...state.lines, state.filters, ...state.diffusers, ...state.pre]
  // a tenth of a second of noise, then only silence
  let seed = 1
  const send = Float32Array.from({ length: SR / 10 }, () => {
    seed = (seed * 48_271) % 2_147_483_647
    return seed / 2_147_483_647 - 0.5
  })
  const run = (from: number, count: number) => {
    const left = new Float32Array(count)
    const right = new Float32Array(count)
    reverberateFrom(plan, state, send, send, from, count, left, right, from, 1)
    return { left, right }
  }
  run(0, SR / 10)
  // ringing: −60 dB a decay, so nothing is cut that a sound file could hold
  const tail = run(SR / 10, SR / 2)
  expect(tail.left.some((x) => x !== 0)).toBe(true)
  // the network never holds a value on its way to the subnormal numbers (under 2.2e-308)
  let least = Infinity
  for (let second = 1; second <= 8; second++) {
    run(second * SR, SR)
    for (const value of state.filters) if (value) least = Math.min(least, Math.abs(value))
  }
  expect(least).toBeGreaterThanOrEqual(1e-30)
  for (const held of values()) expect(held.every((value) => value === 0)).toBe(true)
  const rest = run(9 * SR, SR)
  expect([...rest.left, ...rest.right].every((x) => x === 0)).toBe(true)
})
