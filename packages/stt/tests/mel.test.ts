// SPDX-License-Identifier: Apache-2.0
// The log-mel against Whisper's own computation (fixtures/mel.json, tools/stt/model/golden.py).
import { describe, expect, it } from 'vitest'
import golden from './fixtures/mel.json' with { type: 'json' }
import { FRAMES, logMel, melFilters } from '../src/mel'

describe('mel', () => {
  it("mel filters match Whisper's mel_filters.npz", () => {
    for (const [bins, rows] of [
      [80, golden.filters.mel_80],
      [128, golden.filters.mel_128],
    ] as const) {
      const bank = melFilters(bins)
      expect(rows.length).toBeGreaterThan(0)
      for (const [m, k, value] of rows) expect(bank[m! * 201 + k!]).toBeCloseTo(value!, 6)
    }
  })

  it("log-mel matches Whisper's reference values", () => {
    const t = (i: number) => i / 16000
    const audio = Float32Array.from(
      { length: 32000 },
      (_, i) =>
        0.5 * Math.sin(2 * Math.PI * (200 + 900 * t(i)) * t(i)) +
        0.1 * Math.sin(2 * Math.PI * 3000 * t(i)),
    )
    const mel = logMel(audio, 80)
    expect(mel.length).toBe(80 * FRAMES)
    for (const [m, f, value] of golden.mel) expect(mel[m! * FRAMES + f!]).toBeCloseTo(value!, 3)
  })
})
