// SPDX-License-Identifier: Apache-2.0
/**
 * Package the measured conga head modes and residual bands, with an estimated slap.
 * Reference: FreePats World Percussion 2020-09-05 (Versilian Studios), CC0:
 * https://freepats.zenvoid.org/Percussion/world-and-rare-percussion.html
 * Licence: "Published under the terms of the Creative Commons CC0 1.0 public domain dedication."
 * Corpus source prefixes are `open.<dynamic>` and `muted.<dynamic>`.
 *
 * First run: bun tools/analyze/bands.ts congas congas --modes 10 --highpass 40
 *   --max-hz 2200 --prominence 5
 * Then: bun tools/analyze/congas.ts
 * No recorded samples ship; these are noise envelopes and modal parameters.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLES } from './audio'
import type { BandModel } from '../../src/synth/instruments/bands'

const dir = join(import.meta.dirname, '../../models')
const input = join(dir, 'bands-congas.json')
const model = JSON.parse(readFileSync(input, 'utf8')) as BandModel
// The bank does not label a slap. Estimate its short, broadband contact and damped
// membrane from the two available articulations. This articulation is not scored.
model.variants.slap = model.variants.open!.map((table, d) =>
  table.map((row, b) =>
    row.map((db, t) => {
      const hz = model.bands[b]!
      const muted = model.variants.muted![d]![b]![t]!
      return Math.round(0.35 * db + 0.65 * muted + 10 * Math.log2(hz / 1000) - 80 * model.times[t]!)
    }),
  ),
)
model.modes!.slap = model.modes!.open!.map((modes) =>
  modes.map(([start, end, glide, db, t60]) => [
    start!,
    end!,
    glide!,
    db! + (end! < 200 ? -18 : 0),
    t60! * 0.4,
  ]),
)
const json = JSON.stringify(model) + '\n'
writeFileSync(join(dir, 'modes-congas.json'), json)
// Keep the intermediate analysis outside git for later refits.
renameSync(input, join(SAMPLES, 'scratch/asia-hand-drums/bands-congas.json'))
console.log(`congas: ${Buffer.byteLength(json)} bytes`)
