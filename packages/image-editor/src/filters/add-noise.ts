// SPDX-License-Identifier: Apache-2.0
// Filter › Add noise (docs/spec/image-editor.md, More adjustments and filters): amount
// (percent: 100 % spreads a uniform noise over half the range each way), Uniform or Gaussian,
// Monochromatic (one value for red, green and blue). The noise is a hash of the pixel's place,
// so the preview, OK and a repeat give the same grain and tests are deterministic.
import { within } from './blur'
import { defineFilter } from './def'

/** a 32-bit integer hash (lowbias32), as a number in [0, 1) */
function random(k: number): number {
  k = Math.imul(k ^ (k >>> 16), 0x7feb352d)
  k = Math.imul(k ^ (k >>> 15), 0x846ca68b)
  return ((k ^ (k >>> 16)) >>> 0) / 4294967296
}

/** the noise for key `k`: uniform in [−1, 1), or Gaussian with σ ½ (Box–Muller) */
function noise(k: number, gaussian: boolean): number {
  if (!gaussian) return random(k) * 2 - 1
  const u = 1 - random(k * 2 + 1)
  return 0.5 * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random(k * 2 + 2))
}

export default defineFilter({
  name: 'addNoise',
  defaults: () => ({ amount: 10, distribution: 'uniform', monochromatic: false as boolean }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 400, unit: '%' },
    { key: 'distribution', kind: 'choice', options: ['uniform', 'gaussian'] },
    { key: 'monochromatic', kind: 'check' },
  ],
  render: (values) => (src, dst) => {
    const scale = (within(values.amount, 0, 400) / 100) * 127.5
    const gaussian = values.distribution === 'gaussian'
    const mono = values.monochromatic === true
    const s = src.data
    const d = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const one = mono ? scale * noise(i, gaussian) : 0
      for (let c = i; c < i + 3; c++) d[c] = s[c]! + (mono ? one : scale * noise(c, gaussian))
      d[i + 3] = s[i + 3]!
    }
  },
})
