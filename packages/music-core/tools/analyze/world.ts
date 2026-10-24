// SPDX-License-Identifier: Apache-2.0
/**
 * Fit a commuted body and loop to short, isolated world-string corpus cuts.
 * Usage: bun tools/analyze/world.ts <corpus>
 *
 * Unlike the long-note fitter, search stable loop parameters directly against the
 * log-mel score. For each candidate inverse-filter the attack, retain only 26 spectral
 * band levels, and reconstruct a minimum-phase excitation. No waveform or phase is
 * retained. Each observed pitch gets its own anchor. Only mf has been recorded, so
 * the three dynamic rows repeat that observation; velocity tilt remains procedural.
 * Short excerpts cannot identify the late decay uniquely. Scores are fitting errors,
 * and extrapolated pitches and dynamics have no recording-based validation.
 */
import { writeFileSync } from 'node:fs'
import { corpusAudio, corpusIndex, SR } from './audio'
import { fft } from './dsp'
import { commutedNote, stringLoop, type PluckedModel } from '../../src/synth/instruments/commuted'
import { mulberry32 } from '../../src/synth/prng'
/** These are physical approximations, not fits to the unavailable recordings.
 * Oud radiation regions: Degirmenli (2023), doi:10.7816/idil-12-104-08.
 * Kora construction: https://omeka-s.grinnell.edu/s/MusicalInstruments/item/632 .
 * All gains, widths, string losses and the kora mode frequencies are assumptions.
 */
function acoustics() {
  const definitions = [
    {
      name: 'oud',
      anchors: [40, 58, 76],
      decay: 1.8,
      cutoff: 500,
      slope: 24,
      modes: [
        [120, 3, 9],
        [205, 2.2, 7],
        [700, 1.5, 4],
      ],
    },
    {
      name: 'kora',
      anchors: [41, 59, 77],
      decay: 3.2,
      cutoff: 3000,
      slope: 12,
      modes: [
        [180, 2, 4],
        [350, 1.8, 7],
        [560, 1.5, 4],
        [800, 1.5, 2],
      ],
    },
  ]
  for (const definition of definitions) {
    const response = (frequency: number) => {
      let db =
        -10 * Math.log10(1 + (70 / frequency) ** 4) -
        (definition.slope / 6) * 10 * Math.log10(1 + (frequency / definition.cutoff) ** 2)
      for (const [hz, q, gain] of definition.modes)
        db += gain! / (1 + (q! * (frequency / hz! - hz! / frequency)) ** 2)
      return db
    }
    const model: PluckedModel = {
      anchors: definition.anchors,
      bands: definition.anchors.map(() =>
        [-3, 0, 2].map((tilt) =>
          Array.from({ length: 26 }, (_, i) => {
            const hz = 50 * 2 ** (i / 3)
            return Math.round(10 * (response(hz) + tilt * Math.max(0, Math.log2(hz / 1000)))) / 10
          }),
        ),
      ),
      detail: Array<number>(125).fill(0),
      loop: definition.anchors.map((midi) => [
        midi,
        Math.round(100 * definition.decay * 2 ** ((definition.anchors[1]! - midi) / 48)) / 100,
        0.55,
        -0.5,
      ]),
    }
    writeFileSync(
      new URL(`../../models/body-world-${definition.name}.json`, import.meta.url),
      JSON.stringify({ $comment: 'SPDX-License-Identifier: Apache-2.0', ...model }) + '\n',
    )
  }
}
if (process.argv[2] === '--acoustics') {
  acoustics()
  process.exit(0)
}
const { distance } = await import('./score')
const inst = process.argv[2] || 'charango'
const notes = corpusIndex(inst).map((n) => ({ ...n, x: corpusAudio(inst, n) }))
const bandsHz = Array.from({ length: 26 }, (_, i) => 50 * 2 ** (i / 3))
function fit(n: (typeof notes)[number], t60: number, a: number, b: number): PluckedModel {
  const f = 440 * 2 ** ((n.midi - 69) / 12),
    loop = stringLoop(f, SR, t60, a, b),
    size = 16384,
    len = Math.min(n.x.length, 4096)
  const re = new Float64Array(size),
    im = new Float64Array(size)
  let prev = 0,
    pole = 0,
    apIn = 0,
    apOut = 0
  for (let i = 0; i < len; i++) {
    const d = i >= loop.len ? n.x[i - loop.len]! : 0
    const z = (d + b * prev) / (1 + b)
    prev = d
    pole = (1 - a) * z + a * pole
    const all = loop.ap * pole + apIn - loop.ap * apOut
    apIn = pole
    apOut = all
    re[i] =
      (n.x[i]! - loop.g * all) *
      (i < len / 2 ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - len / 2)) / (len / 2)))
  }
  fft(re, im)
  const band = bandsHz.map((hz) => {
    const lo = Math.max(1, Math.round((hz * 2 ** (-1 / 6) * size) / SR)),
      hi = Math.max(lo, Math.round((hz * 2 ** (1 / 6) * size) / SR))
    let e = 0
    for (let k = lo; k <= hi; k++) e += re[k]! ** 2 + im[k]! ** 2
    return 10 * Math.log10(e / (hi - lo + 1) + 1e-20)
  })
  const mean = band.reduce((s, v) => s + v, 0) / band.length
  const row = band.map((v) => Math.round((v - mean) * 10) / 10)
  return {
    anchors: [n.midi],
    bands: [[row, row, row]],
    detail: Array(125).fill(0),
    loop: [[n.midi, t60, a, b]],
  }
}
const models = []
for (const n of notes) {
  let best = { d: Infinity, model: null as PluckedModel | null }
  const hold = Math.max(0.1, n.x.length / SR - 0.1)
  const v = {
    f: 440 * 2 ** ((n.midi - 69) / 12),
    midi: n.midi,
    hold,
    vel: 0.6,
    p: {},
    sr: SR,
    n: Math.ceil((hold + 0.2) * SR),
    rng: mulberry32(1),
  }
  for (const t60 of [0.3, 0.5, 0.8, 1.2, 1.8, 2.5, 3.5, 5])
    for (const a of [0, 0.3, 0.6, 0.8])
      for (const difference of [0, 0.02, 0.1, 0.3]) {
        const model = fit(n, t60, a, -a + difference)
        const x = commutedNote(v, model, {
          decay: 1,
          brightness: 0,
          position: 0,
          tilt: 0,
          treble: 1,
          release: 0.1,
          level: 0.75,
        })
        const d = distance(x, n.x).envelope
        if (d < best.d) best = { d, model }
      }
  console.log(n.midi, best.d, best.model!.loop)
  models.push(best.model!)
}
const model: PluckedModel = {
  anchors: models.flatMap((m) => m.anchors),
  bands: models.flatMap((m) => m.bands),
  detail: models[0]!.detail,
  loop: models.flatMap((m) => m.loop),
}
writeFileSync(
  new URL('../../models/body-world-' + inst + '.json', import.meta.url),
  JSON.stringify({ $comment: 'SPDX-License-Identifier: Apache-2.0', ...model }) + '\n',
)
