#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Builds the robot voice's Chinese readings (docs/spec/tts.md, 12) from the `tts` pack
// (tools/tts/zh) into packages/tts/src/robot/data/: a selection small enough to be part of the
// code, in the pack's own line formats. Deterministic. Its English words are the robot
// singer's too: packages/music-core/tools/sing-data.ts builds them.
//
//   node tools/tts/robot/build.mjs [--speech packages/tts/files]
//
//   zh.json the common words with their frequency and tag, the readings of the words that do
//            not read as their characters do, and every character of the pack by reading
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'

const ROOT = resolve(import.meta.dirname, '../../..')
const { values } = parseArgs({
  options: {
    speech: { type: 'string', default: join(ROOT, 'packages/tts/files') },
  },
})
const OUT = join(ROOT, 'packages/tts/src/robot/data')
const licence = (name) => readFileSync(join(values.speech, name), 'utf8').trim()
const speech = (name) => licence(name).split('\n')

/** how often (jieba) a word is used to be kept, for its bounds and its tag */
const COMMON = 250
/** and a word that reads otherwise than its characters */
const READ = 10
const used = new Map(
  speech('zh/dict.txt').map((line) => {
    const [word, count] = line.split(' ')
    return [word, Number(count)]
  }),
)
const chars = new Map(speech('zh/chars.txt').map((line) => line.split('\t')))
const phrases = speech('zh/phrases.txt').filter((line) => {
  const [word, reading] = line.split('\t')
  return (
    (used.get(word) ?? 0) >= READ &&
    reading !== [...word].map((char) => chars.get(char) ?? '?').join(' ')
  )
})
const kept = new Set(phrases.map((line) => line.split('\t')[0]))
const byReading = new Map()
for (const [char, reading] of chars) byReading.set(reading, (byReading.get(reading) ?? '') + char)
const data = {
  licences: [licence('zh/LICENSE-jieba.txt'), licence('zh/LICENSE-pypinyin.txt')],
  dict: speech('zh/dict.txt')
    .filter((line) => {
      const [word] = line.split(' ')
      return used.get(word) >= COMMON || kept.has(word) || (word.length === 1 && used.get(word))
    })
    .join('\n'),
  phrases: phrases.join('\n'),
  chars: [...byReading].map(([reading, all]) => `${all}\t${reading}`).join('\n'),
}
const json = JSON.stringify(data, null, 2) + '\n'
mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'zh.json'), json)
console.log(`zh.json: ${json.length} characters, ${gzipSync(json).length} bytes gzipped`)
