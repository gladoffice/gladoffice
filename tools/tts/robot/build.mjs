#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Builds the robot voice's own pronunciation data (docs/spec/tts.md, 12) from the `tts` pack
// (tools/tts/en, tools/tts/zh) into packages/tts/src/robot/data/: a selection small enough to
// be part of the code, in the pack's own line formats. Deterministic.
//
//   node tools/tts/robot/build.mjs [--speech packages/tts/files] [--dict packages/fonts/dict/source]
//
//   en.json  CMUdict's words that the spelling dictionary lists or builds from its own
//   zh.json  the common words with their frequency and tag, the readings of the words that do
//            not read as their characters do, and the common characters by reading
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import {
  decodePhones,
  derive,
  encodePhones,
  samePhones,
} from '../../../packages/tts/src/g2p/en/inflect.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const { values } = parseArgs({
  options: {
    speech: { type: 'string', default: join(ROOT, 'packages/tts/files') },
    dict: { type: 'string', default: join(ROOT, 'packages/fonts/dict/source') },
  },
})
const OUT = join(ROOT, 'packages/tts/src/robot/data')
const text = (path, encoding = 'utf8') => readFileSync(path, encoding).trim()
const speech = (name) => text(join(values.speech, name)).split('\n')
const licence = (name) => text(join(values.speech, name))

function write(name, data) {
  const json = JSON.stringify(data, null, 2) + '\n'
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, name), json)
  console.log(`${name}: ${json.length} characters, ${gzipSync(json).length} bytes gzipped`)
}

// ---- English
const spelled = new Set(
  text(join(values.dict, 'en_US.dic'), 'latin1')
    .split('\n')
    .map((line) => line.split('/')[0].trim().toLowerCase()),
)
/** the endings and beginnings the spelling dictionary adds to its words by rule */
const AFFIX = /^(?:re|un|dis|in|pre|de|con|pro|en|mis|a)|(?:s|e?d|ing|e?rs?|est|ly|ion)$/g
const listed = (word) =>
  spelled.has(word) ||
  [...word.matchAll(AFFIX)].some(({ index, 0: affix }) => {
    const stem = index ? word.slice(0, index) : word.slice(affix.length)
    return stem.length > 2 && (spelled.has(stem) || spelled.has(stem + 'e'))
  })
const all = new Map(speech('en/lexicon.txt').map((line) => line.split(' ')))
const few = new Map([...all].filter(([word]) => listed(word)))
/** a word's phones as the voice finds them in `from`: listed, or a regular inflection */
const read = (word, from, depth = 0) =>
  from.has(word)
    ? decodePhones(from.get(word))
    : depth > 2
      ? undefined
      : derive(word, (stem) => read(stem, from, depth + 1))
// a word that the pack reads by the inflection of a rare one (water, from "wat")
for (const word of spelled) {
  const right = read(word, all)
  if (right && !samePhones(right, read(word, few) ?? [])) few.set(word, encodePhones(right))
}
write('en.json', {
  licence: licence('en/LICENSE-cmudict.txt'),
  lexicon: [...few].map((entry) => entry.join(' ')).join('\n'),
})

// ---- Chinese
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
for (const [char, reading] of chars)
  if (used.get(char)) byReading.set(reading, (byReading.get(reading) ?? '') + char)
write('zh.json', {
  licences: [licence('zh/LICENSE-jieba.txt'), licence('zh/LICENSE-pypinyin.txt')],
  dict: speech('zh/dict.txt')
    .filter((line) => {
      const [word] = line.split(' ')
      return used.get(word) >= COMMON || kept.has(word) || (word.length === 1 && used.get(word))
    })
    .join('\n'),
  phrases: phrases.join('\n'),
  chars: [...byReading].map(([reading, all]) => `${all}\t${reading}`).join('\n'),
})
