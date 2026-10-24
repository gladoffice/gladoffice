// SPDX-License-Identifier: Apache-2.0
/** Fit erhu harmonic/noise envelopes along the measured pitch, never storing audio. */
import { writeFileSync } from 'node:fs'
import { analyseNote } from './analyze'
import { SR, VELOCITY, corpusIndex } from './audio'
import { spectralAudio } from './spectral-audio'
import { erhuPitchTrack } from './erhu-expression'
import { longSpectrum, pitchTrack } from './spectral-partials'
import {
  bandCentres,
  encodeModel,
  RELEASE_MS,
  type SpectralModel,
} from '../../src/synth/spectral/format'
import { mtof } from '../../src/synth/instruments/voice'

function main() {
  // A denser held grid keeps bow changes in the short phrase cuts; still below 50 KiB.
  const grid = [
    0, 2, 5, 10, 20, 35, 60, 100, 160, 250, 400, 550, 700, 900, 1150, 1400, 1700, 2100, 2500, 3000,
    4000, 6300, 10000,
  ]
  const model: SpectralModel = {
    kind: 'sustained',
    grid,
    releaseGrid: RELEASE_MS,
    bands: bandCentres(),
    notes: [],
  }
  for (const c of corpusIndex('erhu')) {
    const x = spectralAudio('erhu', c)
    const track = erhuPitchTrack(x)
    const top = Math.max(...track.map((f) => f.db))
    const voiced = track.filter(
      (f) => f.periodicity > 0.85 && f.db > top - 20 && Math.abs(f.midi - c.midi) < 0.8,
    )
    const midis = voiced.map((f) => f.midi).sort((a, b) => a - b)
    const f0 = mtof(midis[midis.length >> 1] ?? c.midi)
    const size = 1 << 17
    const spectrum = longSpectrum(
      x,
      Math.min(x.length / 4, SR / 4),
      Math.min(x.length / 2, SR),
      size,
    )
    let strongest = 1
    for (let k = 2; k * f0 < 1800; k++)
      if (
        spectrum[Math.round((k * f0 * size) / SR)]! >
        spectrum[Math.round((strongest * f0 * size) / SR)]!
      )
        strongest = k
    const ratios = pitchTrack(x, strongest * f0, f0, SR)
    const note = analyseNote(x, c.midi, VELOCITY[c.dynamic], {
      kind: 'sustained',
      grid,
      harmonic: { fundamental: f0, ratios },
    })
    model.notes.push(note)
    console.log(
      c.midi,
      strongest,
      'tracking partial;',
      note.partials.length,
      'partials; sustain',
      grid[note.sustain],
    )
  }
  const bytes = encodeModel(model)
  writeFileSync(process.argv[2] ?? 'models/erhu.bin', bytes)
  console.log(bytes.length, 'parameter bytes')
}

if (process.argv[1]?.endsWith('/erhu.ts')) main()
