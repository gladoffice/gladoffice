#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Builds the English G2P lexicon (docs/spec/tts.md, 4) from the pinned CMUdict into
// packages/tts/files/en/: lexicon.txt (one "word code" line per word, sorted; the code is
// one character per ARPAbet phone, see packages/music-core/src/sing/arpabet.ts) and CMUdict's
// licence. Only the first pronunciation of each word is kept, and every word whose regular
// inflection of a shorter entry (`derive`) already reads the same is dropped. Deterministic.
//
//   node tools/tts/en/build.mjs [--cache <dir>]
//
// The download is checked against the SHA-256 below (tools/tts/en/README.md).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { derive, encodePhones, samePhones } from '../../../packages/music-core/src/sing/arpabet.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const COMMIT = '74790861f652b15e4ac49015a90074ad62a27690'
const BASE = `https://raw.githubusercontent.com/cmusphinx/cmudict/${COMMIT}/`
const FILES = {
  'cmudict.dict': '81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22',
  LICENSE: 'bd4ce8e44170a5f9f481310ca85c51de3c4f851a65e679b40e603b143bd3542a',
}
const OUT = join(ROOT, 'packages/tts/files/en')

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

async function fetchPinned(cache) {
  const got = {}
  for (const [name, sum] of Object.entries(FILES)) {
    const path = cache && join(cache, name)
    let buf = path && existsSync(path) ? readFileSync(path) : undefined
    if (!buf) {
      const res = await fetch(BASE + name)
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
      buf = Buffer.from(await res.arrayBuffer())
      if (path) {
        mkdirSync(cache, { recursive: true })
        writeFileSync(path, buf)
      }
    }
    if (sha256(buf) !== sum) throw new Error(`${name}: SHA-256 ${sha256(buf)}, expected ${sum}`)
    got[name] = buf
  }
  return got
}

/**
 * Words whose first CMUdict pronunciation is the rarer or casual one: the alternative to
 * take instead (2 = the "(2)" line).
 */
const PREFER = { government: 2, perfect: 2, asap: 2, sql: 2 }

/** first pronunciation of each plain word (or the PREFER one): Map<word, phones[]> */
export function parseCmudict(text) {
  const words = new Map()
  const preferred = new Map()
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const [head, ...phones] = line.split(/\s+/)
    const alt = /^(.*)\((\d+)\)$/.exec(head)
    if (alt && PREFER[alt[1]] === Number(alt[2])) preferred.set(alt[1], phones)
    if (alt || !/^[a-z][a-z'.-]*$/.test(head) || words.has(head)) continue
    words.set(head, phones)
  }
  for (const [w, phones] of preferred) words.set(w, phones)
  return words
}

/** the entries `derive` cannot rebuild, shortest first so every stem is final when used */
export function prune(words) {
  const kept = new Map()
  const lookup = (w, depth = 0) =>
    kept.get(w) ?? (depth < 2 ? derive(w, (s) => lookup(s, depth + 1)) : undefined)
  const order = [...words.keys()].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
  for (const w of order) {
    const phones = words.get(w)
    const derived = derive(w, (s) => lookup(s, 1))
    if (!derived || !samePhones(derived, phones)) kept.set(w, phones)
  }
  return kept
}

async function main() {
  const i = process.argv.indexOf('--cache')
  const cache = i > 0 ? resolve(process.argv[i + 1]) : undefined
  const files = await fetchPinned(cache)
  const words = parseCmudict(files['cmudict.dict'].toString('utf8'))
  const kept = prune(words)
  const lines = [...kept.keys()].sort().map((w) => `${w} ${encodePhones(kept.get(w))}`)
  const lexicon = Buffer.from(lines.join('\n') + '\n')
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, 'lexicon.txt'), lexicon)
  writeFileSync(join(OUT, 'LICENSE-cmudict.txt'), files.LICENSE)
  const kb = (n) => `${(n / 1024).toFixed(0)} KiB`
  console.log(
    `${words.size} words, ${kept.size} kept; lexicon.txt ${kb(lexicon.length)}, gzip ${kb(gzipSync(lexicon, { level: 9 }).length)}`,
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
