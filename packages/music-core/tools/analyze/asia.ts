// SPDX-License-Identifier: Apache-2.0
/**
 * Acoustic estimates for the unsampled Asian plucks. The files contain spectra and
 * loop coefficients only, with no recorded audio or stored impulse-response samples.
 *
 * Koto: Ando (1986), via Coaldrake (2012), wooden-body modal frequencies:
 * https://www.comsol.com/paper/download/159347/coaldrake_poster.pdf
 * Guzheng: Zhang, Gupta, Greif and Paplinski (2019), string/bridge/body separation:
 * https://arxiv.org/abs/1910.05447 ; Yang and Tsai (2013), pluck at 1/7–1/8:
 * https://doi.org/10.6244/JOMR.2013.19.01
 * Pipa: Chen and Huang (2011), register-dependent loss and commuted body response:
 * https://doi.org/10.1109/JSTSP.2011.2162816
 * Only koto's modal centres are published measurements here. Gains, Qs, pick spectra,
 * guzheng/pipa body centres and decay curves are estimates, not recording fits or
 * coefficients claimed from those papers. Run: bun tools/analyze/asia.ts
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PluckedModel } from '../../src/synth/instruments/commuted'

interface Design {
  anchors: number[]
  /** Body modes: frequency (Hz), Q, peak contribution (dB). */
  modes: number[][]
  corner: number[]
  t60: number[]
  pole: number[]
  zero: number[]
  slope: number
}

const designs: Record<string, Design> = {
  koto: {
    anchors: [43, 55, 67, 79, 91],
    modes: [
      [98, 8, 5],
      [211, 11, 7],
      [343, 10, 6],
      [404, 12, 10],
      [441, 9, 5],
      [480, 8, 4],
      [534, 7, 5],
      [824, 6, 5],
    ],
    corner: [1800, 2200, 3000, 4000, 5200],
    t60: [3.8, 3.4, 2.6, 1.9, 1.4],
    pole: [0.55, 0.42, 0.24, 0.08, 0.01],
    zero: [-0.535, -0.4, -0.225, -0.07, -0.008],
    slope: -1.4,
  },
  guzheng: {
    anchors: [38, 50, 62, 74, 91],
    modes: [
      [92, 5, 5],
      [185, 7, 7],
      [310, 8, 8],
      [450, 7, 6],
      [680, 6, 5],
      [980, 4, 4],
      [1450, 3, 3],
    ],
    corner: [2500, 3200, 4200, 5500, 6800],
    t60: [6.5, 6, 5, 3.9, 2.5],
    pole: [0.36, 0.25, 0.13, 0.04, 0.005],
    zero: [-0.352, -0.244, -0.125, -0.036, -0.004],
    slope: -0.8,
  },
  pipa: {
    anchors: [45, 57, 69, 81, 89],
    modes: [
      [150, 3, 4],
      [285, 4, 8],
      [490, 5, 7],
      [740, 4, 6],
      [1120, 4, 5],
      [1900, 3, 3],
    ],
    corner: [1500, 1900, 2600, 5600, 7000],
    t60: [2.4, 1.8, 1.3, 0.95, 0.75],
    pole: [0.65, 0.5, 0.28, 0.1, 0.02],
    zero: [-0.61, -0.46, -0.25, -0.094, -0.018],
    slope: -0.4,
  },
}

const rounded = (v: number) => Math.round(v * 1000) / 1000
const interpolate = (values: number[], x: number) => {
  const i = Math.max(0, Math.min(values.length - 2, Math.floor(x)))
  const t = Math.max(0, Math.min(1, x - i))
  return values[i]! * (1 - t) + values[i + 1]! * t
}

for (const [name, d] of Object.entries(designs)) {
  const body = (hz: number) =>
    d.modes.reduce((db, [centre, q, gain]) => {
      const distance = q! * (hz / centre! - centre! / hz)
      return db + gain! / (1 + distance * distance)
    }, 0)
  const bodyBands = Array.from({ length: 27 }, (_, k) => body(50 * 2 ** (k / 3)))
  const model: PluckedModel & { bodyBands: number[] } = {
    anchors: d.anchors,
    bands: d.anchors.map((_, a) =>
      [0.3, 0.6, 1].map((vel) =>
        Array.from({ length: 27 }, (_, k) => {
          const hz = 50 * 2 ** (k / 3)
          const corner = d.corner[a]! * (0.65 + 0.6 * vel)
          // Bridge velocity is nearly flat below the contact-time corner. Runtime adds
          // the differentiated pluck-position comb once per stroke.
          return rounded(
            d.slope * Math.log2(hz / 400) -
              12 * Math.log2(1 + (hz / corner) ** 2) -
              12 * Math.log2(1 + (45 / hz) ** 2),
          )
        }),
      ),
    ),
    bodyBands: bodyBands.map(rounded),
    detail: Array.from({ length: 127 }, (_, k) => {
      const hz = 40 * 2 ** (k / 24)
      return rounded(body(hz) - interpolate(bodyBands, 3 * Math.log2(hz / 50)))
    }),
    loop: d.anchors.map((midi, a) => [midi, d.t60[a]!, d.pole[a]!, d.zero[a]!]),
  }
  const file = join(import.meta.dirname, '../../models', `body-${name}.json`)
  const json = JSON.stringify(model) + '\n'
  writeFileSync(file, json)
  console.log(`${name}: ${Buffer.byteLength(json)} bytes`)
}
