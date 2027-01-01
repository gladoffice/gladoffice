// SPDX-License-Identifier: Apache-2.0
/**
 * How many words of a pronunciation list the robot singer's spelling rules read with a wrong sound
 * (docs/spec/music/singer.md, How right the rules are). The list is not in the repository:
 * WikiPron's `data/scrape/tsv/<language>.tsv` (https://github.com/CUNY-CL/wikipron), which is
 * Wiktionary's, CC BY-SA. A second file, a word at the start of each line, keeps the words people use.
 *
 *   bun packages/music-core/tools/sing-spelling-error.ts <lang> <list.tsv> [--words file] [--top 3000] [--show 50]
 *
 * Every word is read whole on one note, and again with a note for each of its syllables. Names and
 * abbreviations are left out. `--show` prints wrong words of the first half only, so that rules are
 * never written for a word of the second.
 */
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { loadDataFromDisk } from '../src/synth/data-disk'
import { expected, heard } from '../tests/sing-spelling-measure'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    words: { type: 'string' },
    top: { type: 'string', default: '3000' },
    show: { type: 'string', default: '0' },
  },
})
const [lang, file] = positionals
if (!lang || !file) throw new Error('usage: sing-spelling-error.ts <lang> <list.tsv>')
loadDataFromDisk()

const lines = (path: string) => readFileSync(path, 'utf8').trim().split('\n')
const used = values.words
  ? new Set(
      lines(values.words)
        .slice(0, Number(values.top))
        .map((l) => l.split(/\s/)[0]),
    )
  : undefined
/** each word with all its transcriptions, as the voice would sing them */
const right = new Map<string, Set<string>>()
for (const line of lines(file)) {
  const [word = '', ipa = ''] = line.split('\t')
  if (!/^\p{Ll}[\p{Ll}\p{M}]+$/u.test(word) || (used && !used.has(word))) continue
  const sounds = right.get(word) ?? new Set()
  right.set(word, sounds.add(glideless(expected(ipa.replaceAll(' ', ''), lang))))
}
/** Whether i and u beside a vowel glide depends on the notes, which the list does not have. */
function glideless(phones: string): string {
  return phones
    .replace(/\bIY\b/g, 'Y')
    .replace(/\bUW\b/g, 'W')
    .replace(/\b(\w+)(?: \1\b)+/g, '$1')
}
const VOWEL = '[aeiouyæœåäöüëïěůıąęơưăâêôáéíóúýàèìòùîû]'
/** a last consonant, or one of two letters, before a vowel begins a syllable */
const BEGINS = new RegExp(
  `(?<=${VOWEL}\\p{L}*)(?:[csrd]z|ch|d[źż]|[tp]h|sj|ny|qu|gn|(?!${VOWEL})\\p{L})(?=${VOWEL})`,
  'gu',
)
const syllables = (word: string) => word.replace(BEGINS, '-$&')

const words = [...right.keys()].sort()
for (const [name, split] of [
  ['on one note', (word: string) => word],
  ['a note a syllable', syllables],
] as const) {
  const wrong = [[], []] as string[][]
  words.forEach((word, i) => {
    const got = glideless(heard(split(word), lang))
    if (!right.get(word)!.has(got))
      wrong[i % 2]!.push(`${split(word)}: ${got} for ${[...right.get(word)!].join(' / ')}`)
  })
  const half = [Math.ceil(words.length / 2), Math.floor(words.length / 2)]
  const rate = (i: number) =>
    `${wrong[i]!.length} of ${half[i]} (${((100 * wrong[i]!.length) / half[i]!).toFixed(1)} %)`
  console.log(`${lang}, ${name}: first half ${rate(0)}, second half ${rate(1)}`)
  const show = Number(values.show)
  const step = Math.max(1, Math.floor(wrong[0]!.length / show))
  if (show)
    console.log(
      wrong[0]!
        .filter((_, i) => i % step === 0)
        .slice(0, show)
        .join('\n'),
    )
}
