// SPDX-License-Identifier: Apache-2.0
/**
 * Builds the robot singer's dictionaries (docs/spec/music/singer.md), the English one also the
 * robot voice's (docs/spec/tts.md, 12), from the speech pack's data
 * and the spelling dictionary pack (`bun run assets:fetch`); the same sources give the same bytes.
 *
 *   bun packages/music-core/tools/sing-data.ts [--speech packages/tts/files] [--dict packages/fonts/dict/source]
 *
 *   src/sing/lexicon-en.json  "word codes" (src/sing/arpabet.ts): CMUdict's words that the
 *                       spelling dictionary lists or builds, and those the rules would read otherwise
 *   models/sing-zh.txt  "zh-ong" and the characters read so, every common character by its first reading, then
 *                       "=word reading reading…" for the words that read one otherwise
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { decodePhones, derive, encodePhones, samePhones } from '../src/sing/arpabet'

const ROOT = join(import.meta.dirname, '../../..')
const { values } = parseArgs({
  options: {
    speech: { type: 'string', default: join(ROOT, 'packages/tts/files') },
    dict: { type: 'string', default: join(ROOT, 'packages/fonts/dict/source') },
  },
})
const lines = (path: string, encoding: BufferEncoding = 'utf8') =>
  readFileSync(path, encoding).trim().split('\n')
const licence = (title: string, file: string) =>
  [title, '', ...lines(join(values.speech, file))].map((l) => `# ${l}`.trimEnd())
const write = (name: string, all: string[]) => {
  const text = all.join('\n') + '\n'
  writeFileSync(join(import.meta.dirname, '../models', name), text)
  console.log(`${name}: ${all.length} lines, ${Buffer.byteLength(text)} bytes`)
}

const spelled = new Set(
  ['en_US.dic', 'en_GB.dic']
    .flatMap((name) => lines(join(values.dict, name), 'latin1'))
    .map((l) => l.split('/')[0]!.trim().toLowerCase()),
)
// common words the spelling dictionary keeps only as forms of others
for (const word of ['is', 'has', 'his', 'into']) spelled.add(word)
const spoken = new Map(
  lines(join(values.speech, 'en/lexicon.txt')).map((line) => line.split(' ') as [string, string]),
)
/** the endings and beginnings the spelling dictionary adds to its words by rule */
const AFFIX = /^(?:re|un|dis|in|pre|de|con|pro|en|mis|a)|(?:s|e?d|ing|e?rs?|est|ly|ion|able)$/g
const listed = (word: string) =>
  spelled.has(word) ||
  [...word.matchAll(AFFIX)].some(({ index, 0: affix }) => {
    const stem = index ? word.slice(0, index) : word.slice(affix.length)
    // two letters are enough: only is "on" with an ending
    return stem.length > 1 && (spelled.has(stem) || spelled.has(stem + 'e'))
  })
/** `derive` leaves out -est, and stems that lose an e, double a letter or turn y to i before -er */
const inflected = (word: string) => {
  if (derive(word, (stem) => (spelled.has(stem) ? [''] : undefined))) return true
  const ending = /(?:est|ers?)$/.exec(word)?.[0]
  if (!ending) return false
  const stem = word.slice(0, -ending.length)
  const shorter = stem.slice(0, -1)
  return [stem, `${stem}e`, shorter, `${shorter}y`].some((s) => spelled.has(s))
}
const chosen = new Map([...spoken].filter(([word]) => listed(word)))
/** a word's phones as the voices find them in `from`: listed, or a regular inflection */
const read = (word: string, from: Map<string, string>, depth = 0): string[] | undefined =>
  from.has(word)
    ? decodePhones(from.get(word)!)
    : depth > 2
      ? undefined
      : derive(word, (stem) => read(stem, from, depth + 1))
// also the words that the chosen ones lack or lead to otherwise (water, from "wat"), whatever the
// letter rules make of them: their inflections need them too (letters)
for (const word of new Set([...spelled, ...[...spoken.keys()].filter(inflected)])) {
  const right = read(word, spoken)
  if (right && !samePhones(right, read(word, chosen) ?? [])) chosen.set(word, encodePhones(right))
}
// letters that are words, or sung as one
for (const [word, codes] of ['a N', 'i X', 'o j'].map((line) => line.split(' ')))
  chosen.set(word!, codes!)
const LEXICON = join(import.meta.dirname, '../src/sing/lexicon-en.json')
const english = {
  licence: lines(join(values.speech, 'en/LICENSE-cmudict.txt')).join('\n'),
  words: [...chosen].map((entry) => entry.join(' ')).join('\n'),
}
writeFileSync(LEXICON, JSON.stringify(english, null, 2) + '\n')
console.log(`lexicon-en.json: ${chosen.size} words, ${english.words.length} characters`)

/** readings a song wants first: who, long */
const SUNG: Record<string, string> = { 谁: 'sh-ei', 長: 'ch-ang', 长: 'ch-ang' }
/** how often a word is used (jieba) to be listed */
const COMMON = 10
const toneless = (syllable: string) => syllable.replace(/\d$/, '')
const used = new Map(
  lines(join(values.speech, 'zh/dict.txt')).map((l) => {
    const [word, count] = l.split(' ')
    return [word!, Number(count)]
  }),
)
const readings = new Map(
  lines(join(values.speech, 'zh/chars.txt')).map((l) => {
    const [char, reading] = l.split('\t') as [string, string]
    return [char, SUNG[char] ?? toneless(reading)]
  }),
)
const byReading = new Map<string, string>()
for (const [char, reading] of readings)
  if (used.get(char)) byReading.set(reading, (byReading.get(reading) ?? '') + char)
write('sing-zh.txt', [
  ...licence(
    'Readings from pypinyin (https://github.com/mozillazg/python-pinyin), a selection by GladOffice.',
    'zh/LICENSE-pypinyin.txt',
  ),
  ...[...byReading].sort(([a], [b]) => (a < b ? -1 : 1)).map(([r, chars]) => `${r} ${chars}`),
  ...lines(join(values.speech, 'zh/phrases.txt')).flatMap((l) => {
    const [word, tones] = l.split('\t') as [string, string]
    const own = tones.split(' ').map(toneless)
    const chars = [...word]
    return chars.length > 1 &&
      chars.length <= 4 &&
      chars.length === own.length &&
      (used.get(word) ?? 0) >= COMMON &&
      chars.some((c, i) => readings.get(c) !== own[i])
      ? [`=${word} ${own.join(' ')}`]
      : []
  }),
])
