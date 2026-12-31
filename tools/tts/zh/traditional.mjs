#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Writes packages/tts/src/g2p/zh/traditional.json (docs/spec/tts.md, 3): OpenCC's Traditional to
// Simplified characters (Apache-2.0, as tools/stt/zh-script.mjs extracted them) whose Simplified
// form is common in the `tts` pack's dictionary. The character at i becomes the one at i.
//
//   node tools/tts/zh/traditional.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const ROOT = resolve(import.meta.dirname, '../../..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')
const COMMON = 30
// in Simplified words and names too; traditional.ts converts the last two by their words
const LEFT_OUT = '穇薹吒拚矇蹠乾徵'

const { from, to } = JSON.parse(read('packages/stt/data/zh-script.json')).simplified
const used = new Map()
for (const line of read('packages/tts/files/zh/dict.txt').split('\n')) {
  const [word, count] = line.split(' ')
  for (const char of word) used.set(char, (used.get(char) ?? 0) + Number(count))
}
const kept = [...from]
  .map((char, i) => [char, to[i]])
  // the compatibility characters from U+F900 on are normalised first
  .filter(([char, simple]) => char < '\uf900' && used.get(simple) >= COMMON)
  .filter(([char]) => !LEFT_OUT.includes(char))
const out = { from: kept.map((pair) => pair[0]).join(''), to: kept.map((pair) => pair[1]).join('') }
const json = JSON.stringify(out, null, 2) + '\n'
writeFileSync(join(ROOT, 'packages/tts/src/g2p/zh/traditional.json'), json)
console.log(`${kept.length} characters, ${gzipSync(json).length} bytes gzipped`)
