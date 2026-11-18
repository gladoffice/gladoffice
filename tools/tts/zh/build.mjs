#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Builds the Chinese G2P data (docs/spec/tts.md, 3) into packages/tts/files/zh/ (git-ignored,
 * the `tts` pack) from pinned upstream files, each checked by its SHA-256 (README.md here):
 *
 *   dict.txt     the jieba dictionary trimmed to DICT_SIZE lines: every one-character word and
 *                the most frequent longer words, in jieba's own format ("word freq tag"), in
 *                the upstream order, so jieba itself can load it (golden.py)
 *   phrases.txt  pypinyin's default phrase readings: "word<TAB>syllable syllable ..."
 *   chars.txt    pypinyin's default single-character readings (first reading only, CJK
 *                Unified Ideographs U+4E00-U+9FFF): "char<TAB>syllable"
 *
 * A syllable is written "initial-final": the strict initial and the final with its tone digit
 * (5 for the neutral tone), exactly what pypinyin's Style.INITIALS and Style.FINALS_TONE3 with
 * neutral_tone_with_five give for that reading, e.g. "zh-ong1", "-an4", "d-e5".
 * Deterministic: the same sources give byte-identical files.
 *
 *   node tools/tts/zh/build.mjs
 */
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { writeFileUnshared } from '../../packs/unshared.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const OUT = join(ROOT, 'packages/tts/files/zh')

/** lines kept from the jieba dictionary (about 100,000; docs/spec/tts.md, 1) */
export const DICT_SIZE = 100_000

const JIEBA = 'https://raw.githubusercontent.com/fxsjy/jieba/v0.42.1'
const PYPINYIN = 'https://raw.githubusercontent.com/mozillazg/python-pinyin/v0.55.0'

/** the pinned sources and their licence files (README.md records the same table) */
export const SOURCES = {
  jiebaDict: {
    url: `${JIEBA}/jieba/dict.txt`,
    sha256: '7197c3211ddd98962b036cdf40324d1ea2bfaa12bd028e68faa70111a88e12a8',
  },
  jiebaLicence: {
    url: `${JIEBA}/LICENSE`,
    sha256: '18ba0984839f85853b29fadaf992f7dba8fd0ca0fbeae34de2b8735222dc7a37',
  },
  phrases: {
    url: `${PYPINYIN}/pypinyin/phrases_dict.json`,
    sha256: 'a45ff140a6b631ca9c82127b280a2f414e0aba6bb2824a0e9d1e77fff359c665',
  },
  chars: {
    url: `${PYPINYIN}/pypinyin/pinyin_dict.json`,
    sha256: '5f294c01e6c6c0a1c8e329c79335a3f8e0b27d06bf1de7a99244b765892d1e5b',
  },
  pypinyinLicence: {
    url: `${PYPINYIN}/LICENSE.txt`,
    sha256: '1e6c90014b4912815c296ee64bb6f6280af47e6d4c5d80e86232dfc5defe764c',
  },
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex')

async function download(source) {
  const response = await fetch(source.url)
  if (!response.ok) throw new Error(`${source.url}: HTTP ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  const got = sha256(data)
  if (got !== source.sha256)
    throw new Error(`${source.url}: SHA-256 ${got}, expected ${source.sha256}`)
  return data.toString('utf8')
}

// ---- pinyin syllables: pypinyin's strict initials and FINALS_TONE3 (after pypinyin, MIT) ----

const INITIALS = 'b p m f d t n l g k h j q x zh ch sh r z c s'.split(' ')
const FINALS = new Set(
  'i u ü a ia ua o uo e ie üe ai uai ei uei ao iao ou iou an ian uan üan en in uen ün ang iang uang eng ing ueng ong iong er ê'.split(
    ' ',
  ),
)
/** tone-marked letters to letter + tone digit, as pypinyin's phonetic_symbol table */
const SYMBOLS = {
  ā: 'a1',
  á: 'a2',
  ǎ: 'a3',
  à: 'a4',
  ē: 'e1',
  é: 'e2',
  ě: 'e3',
  è: 'e4',
  ō: 'o1',
  ó: 'o2',
  ǒ: 'o3',
  ò: 'o4',
  ī: 'i1',
  í: 'i2',
  ǐ: 'i3',
  ì: 'i4',
  ū: 'u1',
  ú: 'u2',
  ǔ: 'u3',
  ù: 'u4',
  ü: 'v',
  ǖ: 'v1',
  ǘ: 'v2',
  ǚ: 'v3',
  ǜ: 'v4',
  ń: 'n2',
  ň: 'n3',
  ǹ: 'n4',
  ḿ: 'm2',
  ế: 'ê2',
  ề: 'ê4',
}
const MULTI_SYMBOLS = { m̄: 'm1', m̀: 'm4', ê̄: 'ê1', ê̌: 'ê3' }

const initialOf = (pinyin, strict = true) =>
  (strict ? INITIALS : [...INITIALS, 'y', 'w']).find((i) => pinyin.startsWith(i)) ?? ''

function toNumber(pinyin) {
  let value = [...pinyin].map((c) => SYMBOLS[c] ?? c).join('')
  for (const [symbol, to] of Object.entries(MULTI_SYMBOLS)) value = value.split(symbol).join(to)
  return value
}

/** pypinyin's convert_finals: y/w spelled out, ü after j q x, iou, uei, uen */
function standardFinals(pinyin) {
  let p = pinyin
  if (pinyin.startsWith('y')) {
    const rest = pinyin.slice(1)
    if (rest[0] === 'u') p = 'ü' + pinyin.slice(2)
    else if (rest[0] === 'i') p = rest
    else p = 'i' + rest
  }
  if (pinyin.startsWith('w')) p = pinyin[1] === 'u' ? pinyin.slice(1) : 'u' + pinyin.slice(1)
  if (!FINALS.has(p)) p = pinyin
  p = p.replace(/^(j|q|x)u(.*)$/, '$1ü$2')
  p = p.replace(/^([a-z]+)iu$/, '$1iou')
  p = p.replace(/([a-z]+)ui$/, '$1uei')
  p = p.replace(/([a-z]+)un$/, '$1uen')
  return p
}

function finalOf(plain) {
  const pinyin = standardFinals(plain)
  let final = pinyin.slice(initialOf(pinyin).length)
  if (FINALS.has(final)) return final
  final = pinyin.slice(initialOf(pinyin, false).length)
  return FINALS.has(final) ? final : ''
}

/** one tone-marked reading ("zhōng") to "zh-ong1" */
export function syllable(reading) {
  const pinyin = reading.replace(/5/g, '')
  const numbered = toNumber(pinyin)
  const plain = numbered.replace(/\d/g, '').replace(/v/g, 'ü')
  const final = finalOf(plain).replace(/ü/g, 'v')
  const tone = final ? (numbered.match(/\d/)?.[0] ?? '5') : ''
  return `${initialOf(pinyin)}-${final}${tone}`
}

// ---- the three files ----

/** every one-character word and the most frequent longer words, in upstream order */
export function trimDict(text, size = DICT_SIZE) {
  const lines = text.split('\n').filter((line) => line.trim())
  const single = []
  const longer = []
  lines.forEach((line, index) => {
    const [word, freq] = line.trim().split(' ')
    ;([...word].length === 1 ? single : longer).push({ index, freq: Number(freq) })
  })
  longer.sort((a, b) => b.freq - a.freq || a.index - b.index)
  const keep = new Set([...single, ...longer.slice(0, size - single.length)].map((e) => e.index))
  return (
    lines
      .filter((_, index) => keep.has(index))
      .map((line) => line.trim())
      .join('\n') + '\n'
  )
}

export function phrasesFile(json) {
  const phrases = JSON.parse(json)
  return (
    Object.keys(phrases)
      .sort()
      .map((word) => `${word}\t${phrases[word].map((readings) => syllable(readings[0])).join(' ')}`)
      .join('\n') + '\n'
  )
}

export function charsFile(json) {
  const chars = JSON.parse(json)
  return (
    Object.keys(chars)
      .map(Number)
      .filter((code) => code >= 0x4e00 && code <= 0x9fff)
      .sort((a, b) => a - b)
      .map((code) => `${String.fromCodePoint(code)}\t${syllable(chars[code].split(',')[0])}`)
      .join('\n') + '\n'
  )
}

async function main() {
  const text = {}
  for (const [name, source] of Object.entries(SOURCES)) text[name] = await download(source)
  if (!/MIT License/.test(text.jiebaLicence) || !/MIT License/.test(text.pypinyinLicence))
    throw new Error('a licence file is no longer MIT')
  mkdirSync(OUT, { recursive: true })
  const files = {
    'dict.txt': trimDict(text.jiebaDict),
    'phrases.txt': phrasesFile(text.phrases),
    'chars.txt': charsFile(text.chars),
  }
  let raw = 0
  let gzip = 0
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content)
    writeFileUnshared(join(OUT, name), data)
    const packed = gzipSync(data, { level: 9 }).length
    raw += data.length
    gzip += packed
    console.log(`${name}: ${data.length} bytes, gzip ${packed}, sha256 ${sha256(data)}`)
  }
  // the licences travel with the data (the notices generator reads files named LICENSE*)
  writeFileUnshared(join(OUT, 'LICENSE-jieba.txt'), Buffer.from(text.jiebaLicence))
  writeFileUnshared(join(OUT, 'LICENSE-pypinyin.txt'), Buffer.from(text.pypinyinLicence))
  console.log(`total: ${raw} bytes, gzip ${gzip}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
