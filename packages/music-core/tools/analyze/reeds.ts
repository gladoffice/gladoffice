// SPDX-License-Identifier: Apache-2.0
/**
 * Fit CC0 Hohner accordion and Highland chanter corpora (docs/spec/music-reeds.md).
 * Run after preparing the external single-note corpora:
 *   bun tools/analyze/reeds.ts accordion|bagpipe|drones
 * Measured partial envelopes ship; no waveform, loop or recorded phase ships.
 */
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { analyse } from './analyze'
import { CORPUS, SR, corpusIndex, readAudio } from './audio'
import { longSpectrum } from './spectral-partials'
import { encodeModel } from '../../src/synth/spectral/format'

const name = process.argv[2]
if (name === 'drones') {
  const recording = readAudio(join(CORPUS, '../free/bagpipe/527270.mp3'))
  const size = 1 << 20
  const spectrum = longSpectrum(recording, 5 * SR, 15 * SR, size)
  const amplitudes = Array.from({ length: 32 }, (_, i) => {
    const k = i + 1
    const width = 4 + k * 0.4
    const low = Math.ceil(((k * 122.35 - width) * size) / SR)
    const high = Math.floor(((k * 122.35 + width) * size) / SR)
    let power = 0
    for (let bin = low; bin <= high; bin++) power += 10 ** (spectrum[bin]! / 10)
    return Math.sqrt(power)
  })
  const rms = Math.sqrt(amplitudes.reduce((sum, a) => sum + (a * a) / 2, 0))
  const data = amplitudes.map((a) => Number((a / rms).toFixed(5)))
  writeFileSync(
    new URL('../../models/reeds-drones.json', import.meta.url),
    JSON.stringify(data) + '\n',
  )
} else {
  if (name !== 'accordion' && name !== 'bagpipe')
    throw new Error('Expected accordion, bagpipe or drones')
  const corpus = name === 'accordion' ? 'accordion' : 'bagpipe-chanter'
  const model = analyse(corpus, corpusIndex(corpus), { kind: 'sustained' }, console.log)
  // The tonal residual contains detuned reed ranks, not breath noise. Shipping it as
  // random noise worsens the match. Release follows the player's release control.
  model.bands = []
  model.releaseGrid = []
  for (const note of model.notes) {
    note.noise = []
    // Free reeds and chanters have harmonic series, unlike stiff piano strings.
    // Musette is generated at the played pitch; unstable chanter pitch is not vibrato.
    note.b = 0
    note.vibratoCents = 0
    for (const partial of note.partials) {
      // A neighbouring pitch can have a later sustain point. Keep this reed held
      // there as well so interpolation does not blend its level toward silence.
      partial.env.fill(partial.env[note.sustain]!, note.sustain + 1)
      partial.release = undefined
      partial.cents = 0
      partial.beatHz = 0
      partial.beatDb = 0
    }
  }
  const bytes = encodeModel(model)
  writeFileSync(new URL(`../../models/reeds-${name}.bin`, import.meta.url), bytes)
  console.log(`${name}: ${bytes.length} bytes`)
}
