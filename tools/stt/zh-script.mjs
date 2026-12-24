#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Writes packages/stt/data/zh-script.json, the character tables that put Whisper's mixed
 * Chinese into one script (docs/spec/stt.md, 1): OpenCC's data through opencc-js (a dev
 * dependency, Apache-2.0 data), one character at a time over the BMP's Han blocks. Each table
 * is two strings of the same length: the character at i becomes the one at i.
 *
 *   node tools/stt/zh-script.mjs
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const toSimplified = OpenCC.Converter({ from: 't', to: 'cn' })
const toTraditional = OpenCC.Converter({ from: 'cn', to: 'tw' })

const HAN = [
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
]
const table = (convert) => {
  let from = ''
  let to = ''
  for (const [lo, hi] of HAN)
    for (let c = lo; c <= hi; c++) {
      const ch = String.fromCharCode(c)
      const out = convert(ch)
      if (out !== ch && out.length === 1) [from, to] = [from + ch, to + out]
    }
  return { from, to }
}

const out = { simplified: table(toSimplified), traditional: table(toTraditional) }
writeFileSync(join(ROOT, 'packages/stt/data/zh-script.json'), JSON.stringify(out) + '\n')
console.log('simplified', out.simplified.from.length, 'traditional', out.traditional.from.length)
