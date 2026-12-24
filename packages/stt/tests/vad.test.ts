// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { WINDOW_SAMPLES } from '../src/mel'
import { FRAME, speechProbabilities, speechRegions, speechWindows } from '../src/vad'

/** frame probabilities from runs of [value, frames] */
const probs = (...runs: [number, number][]) =>
  Float32Array.from(runs.flatMap(([v, n]) => Array<number>(n).fill(v)))

describe('vad', () => {
  it('speech regions with hysteresis, padding and minimums', () => {
    // 1 s silence, 1 s speech with a 64 ms dip (bridged), 3 frames of blip (dropped), silence
    const p = probs([0, 31], [0.9, 15], [0.4, 2], [0.9, 15], [0, 31], [0.9, 3], [0, 31])
    const length = p.length * FRAME
    const regions = speechRegions(p, length)
    expect(regions).toEqual([{ start: 31 * FRAME - 3200, end: (31 + 32) * FRAME + 3200 }])
  })

  it('tells its progress, and hears a Cancel that comes as a message', async () => {
    const audio = new Float32Array(FRAME * 2000)
    const vad = { run: async (_input: Float32Array, state: Float32Array) => ({ p: 0, state }) }
    const shares: number[] = []
    await speechProbabilities(vad, audio, undefined, (done) => shares.push(done))
    expect(shares.length).toBeGreaterThan(5)
    expect(shares).toEqual([...shares].sort((a, b) => a - b))
    expect(shares.at(-1)).toBeGreaterThan(0.5)

    // no timer or message runs while the model's answers are microtasks only
    const stop = new AbortController()
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => stop.abort(new Error('Cancelled'))
    port2.postMessage(null)
    try {
      await expect(speechProbabilities(vad, audio, stop.signal)).rejects.toThrow('Cancelled')
    } finally {
      port1.close()
    }
  })

  it('windows of at most 30 seconds', () => {
    const second = 16000 / FRAME
    const p = probs([0.9, Math.round(70 * second)])
    p[Math.round(25 * second)] = 0.4
    const regions = [{ start: 0, end: p.length * FRAME }]
    const windows = speechWindows(regions, p)
    expect(windows.every((w) => w.end - w.start <= WINDOW_SAMPLES)).toBe(true)
    expect(windows[0]!.end).toBe(Math.round(25 * second) * FRAME)
    expect(windows.at(-1)!.end).toBe(p.length * FRAME)
    // short regions close together share a window
    const joined = speechWindows(
      [
        { start: 0, end: 16000 },
        { start: 32000, end: 48000 },
      ],
      p,
    )
    expect(joined).toEqual([{ start: 0, end: 48000 }])
    // a long gap is never in a window: Whisper invents text over silence and music
    const apart = speechWindows(
      [
        { start: 0, end: 16000 },
        { start: 21 * 16000, end: 22 * 16000 },
      ],
      p,
    )
    expect(apart).toEqual([
      { start: 0, end: 16000 },
      { start: 21 * 16000, end: 22 * 16000 },
    ])
  })
})
