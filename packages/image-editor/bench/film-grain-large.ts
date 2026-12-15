// SPDX-License-Identifier: Apache-2.0
// Film grain on a 24 MP picture (docs/spec/image-editor.md, Film grain and Vignette › Large
// pictures): the time and a SHA-256 of the result, so a change to how the filter works through
// the picture can be shown to give the same bytes. Run by hand, its peak memory with time(1):
//
//   /usr/bin/time -v bunx tsx packages/image-editor/bench/film-grain-large.ts [size] [colour]
import { createHash } from 'node:crypto'
import filmGrain from '../src/filters/film-grain'
import { blank } from '../src/pixels'

const width = 6000
const height = 4000
const size = Number(process.argv[2] ?? 1.5)
const colour = process.argv[3] === 'colour'
const src = blank(width, height)
for (let y = 0; y < height; y++)
  for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    src.data[i] = (x * 255) / width
    src.data[i + 1] = (y * 255) / height
    src.data[i + 2] = ((x + y) * 97) & 255
    src.data[i + 3] = 255
  }
const dst = blank(width, height)
const start = performance.now()
filmGrain.render({ amount: 60, size, roughness: 50, monochromatic: !colour })(src, dst)
const ms = performance.now() - start
const sha = createHash('sha256').update(dst.data).digest('hex')
console.log(`size ${size}${colour ? ' colour' : ''}: ${ms.toFixed(0)} ms, sha256 ${sha}`)
