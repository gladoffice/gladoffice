// SPDX-License-Identifier: Apache-2.0
/**
 * Builds the robot singer's dictionaries (docs/spec/music/singer.md) from the speech pack's data
 * and the spelling dictionary pack (`bun run assets:fetch`); the same sources give the same bytes.
 *
 *   bun packages/music-core/tools/sing-data.ts [--speech packages/tts/files] [--dict packages/fonts/dict/source]
 *
 *   models/sing-en.txt  "word codes" (src/sing/arpabet.ts): CMUdict's words that the spelling
 *                       dictionary lists
 *   models/sing-zh.txt  "zh-ong 中种…", every common character by its first reading, then
 *                       "=word reading reading…" for the words that read one otherwise
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { DATA_DIR } from '../src/synth/data-disk'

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
  writeFileSync(join(DATA_DIR, name), text)
  console.log(`${name}: ${all.length} lines, ${Buffer.byteLength(text)} bytes`)
}

const spelled = new Set(
  lines(join(values.dict, 'en_US.dic'), 'latin1').map((l) => l.split('/')[0]!.trim().toLowerCase()),
)
write('sing-en.txt', [
  ...licence(
    'Words and sounds from the CMU Pronouncing Dictionary, a selection by GladOffice.',
    'en/LICENSE-cmudict.txt',
  ),
  ...lines(join(values.speech, 'en/lexicon.txt')).filter((line) => {
    const word = line.split(' ')[0]!
    return word.length > 1 && spelled.has(word)
  }),
  'a N',
  'i X',
  'o j',
])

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
