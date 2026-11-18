// SPDX-License-Identifier: Apache-2.0
/**
 * The English G2P golden set (docs/spec/tts.md, 4): about 300 sentences against misaki's
 * output (tools/tts/en/golden.py → fixtures/g2p-en.json). Compared word by word; a word is
 * exact, within the tolerance (phoneme edit distance at most 1, stress ignored) or outside
 * it. The shares may not fall below the recorded values, and every word outside the
 * tolerance is listed in KNOWN with its reason.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { enG2P, loadEnData } from '../src/g2p/en'
import { phonemeString } from '../src/g2p/types'
import { compareWords, type WordResult } from './g2p-en-compare'
import golden from './fixtures/g2p-en.json'

const LEXICON = fileURLToPath(new URL('../files/en/lexicon.txt', import.meta.url))
const hasData = existsSync(LEXICON)

/** recorded shares of the golden words (percent); raise them when the G2P improves */
const RECORDED = { exact: 92, withinTolerance: 98.5 }

const UNIT = 'we read unit symbols after a number as words; misaki spells them letter by letter'
const ABBR = 'we expand the abbreviation; misaki spells it or reads it as written (espeak fallback)'
const NAME =
  'a name in neither CMUdict nor our rules; misaki has it in its own dictionary or reads it with espeak'

/** expected (misaki) words outside the tolerance, each with why we differ */
const KNOWN: Record<string, string> = {
  kˌAʤˈi: UNIT,
  ˈɛm: UNIT,
  ˌɛmˈɛl: UNIT,
  kˌAˈɛm: UNIT,
  ˌɛmbˈi: UNIT,
  ʤˌibˈi: UNIT,
  sˌiˈɛm: UNIT,
  ˌAʧpˈi: UNIT,
  sˈi: 'we read °C as degrees Celsius; misaki reads "degrees C"',
  sənt: 'St. after a name is Street (misaki reads Saint everywhere)',
  pɹˈɑf: ABBR,
  ʤˌAˈɑɹ: ABBR,
  ˌɛsˈɑɹ: ABBR,
  ˌɛltˈi: ABBR,
  ʤˈɛn: ABBR,
  vˈɑl: ABBR,
  əpɹˈɑks: ABBR,
  fˈɪɡ: ABBR,
  kəlˈɑməTəɹz: "CMUdict's entry for the British spelling kilometre has the stress on -lom-",
  fˌOTəsˈɪnθəsɪs: 'CMUdict keeps the full o in photo- and an unreduced -sis',
  əlˈɪmpɪks: 'CMUdict has a full o in Olympics',
  hˈæɹɪs: 'CMUdict has the merged vowel of Harris (hˈɛɹəs)',
  ˌæntˌIənflˈæmətˌɔɹi: 'CMUdict reads anti- with i, misaki with I',
  nˈæTəɹˌæʤən: NAME,
  ʃɪvˈɔn: NAME,
  ɑkˈɔŋkwO: NAME,
  lˈɑɡOs: NAME,
  ʤˌiˈɑɹzˈɛɡɔɹz: 'misaki spells the first letters of Grzegorz; our rules read it',
  bˌAənsˈA: NAME,
  spˈɑTᵻfˌI: NAME,
}

describe.skipIf(!hasData)('English G2P golden set', () => {
  const data = hasData ? loadEnData({ 'lexicon.txt': readFileSync(LEXICON) }) : undefined
  const results: (WordResult & { text: string })[] = []
  for (const c of golden.cases) {
    const got = data ? phonemeString(enG2P(c.text, data)) : ''
    for (const r of compareWords(c.phonemes, got)) results.push({ ...r, text: c.text })
  }
  const share = (n: number) => Math.floor((n / results.length) * 1000) / 10
  const exact = share(results.filter((r) => r.verdict === 'exact').length)
  const within = share(results.filter((r) => r.verdict !== 'outside').length)
  const outside = results.filter((r) => r.verdict === 'outside')
  if (process.env.G2P_EN_REPORT) {
    console.log(`exact ${exact} %, within tolerance ${within} %, words ${results.length}`)
    for (const r of results.filter((x) => x.verdict !== 'exact'))
      console.log(`${r.expected}\t${r.got ?? '-'}\t${r.text}`)
  }

  it('reads at least the recorded share of words exactly as misaki', () => {
    expect(exact).toBeGreaterThanOrEqual(RECORDED.exact)
  })
  it('keeps at least the recorded share of words within the tolerance', () => {
    expect(within).toBeGreaterThanOrEqual(RECORDED.withinTolerance)
  })
  it('lists every word outside the tolerance with its reason', () => {
    expect(
      outside
        .filter((r) => !(r.expected in KNOWN))
        .map((r) => `${r.expected} ≠ ${r.got ?? '-'} (${r.text})`),
    ).toEqual([])
  })
})

describe.skipIf(hasData)('English G2P golden set without data', () => {
  it.skip('needs packages/tts/files/en/ (node tools/tts/en/build.mjs)', () => {})
})
