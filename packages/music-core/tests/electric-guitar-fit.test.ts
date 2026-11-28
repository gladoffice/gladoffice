// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'

vi.mock(import('../tools/analyze/audio'), async (actual) => ({
  ...(await actual()),
  corpusIndex: () => [{ midi: 40, dynamic: 'pp', file: 'note.wav', source: 'test' }],
  corpusAudio: () =>
    Float64Array.from({ length: 8192 }, (_, i) => Math.exp(-i / 3000) * Math.sin(i / 85)),
}))

// The fitter normally writes its result back to the shipped instrument model.
vi.mock(import('node:fs'), async (actual) => ({ ...(await actual()), writeFileSync: vi.fn() }))

it('reports the envelope and harmonic fit for a soft guitar note', async () => {
  const argv = process.argv
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    for (const mode of ['--envelope', '--harmonics']) {
      vi.resetModules()
      process.argv = [argv[0]!, 'electric-guitars.ts', 'cleanGuitar', 'test', mode, '--notes', '40']
      await import('../tools/analyze/electric-guitars')
    }
    expect(log.mock.calls.map(([line]) => line)).toMatchInlineSnapshot(`
      [
        "cleanGuitar envelope MIDI 40: 14.52 -> 12.92 dB",
        "cleanGuitar partials MIDI 40: 14.52 -> 6.76 dB",
      ]
    `)
  } finally {
    process.argv = argv
    log.mockRestore()
  }
})
