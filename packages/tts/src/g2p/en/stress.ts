// SPDX-License-Identifier: Apache-2.0
/**
 * Stress in misaki's phoneme strings, after misaki's `apply_stress` and `resolve_tokens`
 * (Apache-2.0): raising or lowering a word's stress, and joining the parts of a compound
 * (GladOffice, one-way) into one word with a single primary stress where misaki has one.
 */

const PRIMARY = 'ˈ'
const SECONDARY = 'ˌ'
export const VOWELS = new Set('AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ')
const DIPHTHONGS = new Set('AIOQWYʤʧ')

/** a mark put at the start, moved to right before the first vowel */
const restress = (mark: string, ps: string): string => {
  const i = [...ps].findIndex((c) => VOWELS.has(c))
  if (i < 0) return ps
  const chars = [...ps]
  chars.splice(i, 0, mark)
  return chars.join('')
}

const hasVowel = (ps: string): boolean => [...ps].some((c) => VOWELS.has(c))

/**
 * misaki's stress levels: below -1 removes all marks; -1 (and 0 or -0.5 on a stressed
 * word) lowers primary to secondary; 0.5 gives an unmarked word a secondary stress; 2 gives
 * it a primary one, or raises its secondary.
 */
export function applyStress(ps: string, stress: number | undefined): string {
  if (stress === undefined) return ps
  const marked = ps.includes(PRIMARY) || ps.includes(SECONDARY)
  if (stress < -1) return ps.replaceAll(PRIMARY, '').replaceAll(SECONDARY, '')
  if (stress === -1 || ((stress === 0 || stress === -0.5) && ps.includes(PRIMARY)))
    return ps.replaceAll(SECONDARY, '').replaceAll(PRIMARY, SECONDARY)
  if ((stress === 0 || stress === 0.5 || stress === 1) && !marked)
    return hasVowel(ps) ? restress(SECONDARY, ps) : ps
  if (stress >= 1 && !ps.includes(PRIMARY) && ps.includes(SECONDARY))
    return ps.replaceAll(SECONDARY, PRIMARY)
  if (stress > 1 && !marked) return hasVowel(ps) ? restress(PRIMARY, ps) : ps
  return ps
}

const weight = (ps: string): number => [...ps].reduce((n, c) => n + (DIPHTHONGS.has(c) ? 2 : 1), 0)

/**
 * The parts of one written word joined with no space; when more than half carry a primary
 * stress, the lightest half are lowered to secondary (misaki's rule). A one-letter first
 * part (e-book) lowers the second part instead.
 */
export function joinParts(parts: readonly string[], firstIsLetter = false): string {
  const ps = [...parts]
  const idx = ps.flatMap((p, i) => (p ? [{ primary: p.includes(PRIMARY), w: weight(p), i }] : []))
  if (idx.length === 2 && firstIsLetter) {
    const j = idx[1]?.i ?? 0
    ps[j] = applyStress(ps[j] ?? '', -0.5)
  } else if (
    idx.length >= 2 &&
    idx.filter((x) => x.primary).length > Math.floor((idx.length + 1) / 2)
  ) {
    const lower = [...idx]
      .sort((a, b) => Number(a.primary) - Number(b.primary) || a.w - b.w || a.i - b.i)
      .slice(0, Math.floor(idx.length / 2))
    for (const { i } of lower) ps[i] = applyStress(ps[i] ?? '', -0.5)
  }
  return ps.join('')
}

/** spelled letters as one word: every stress secondary but the last (FBI → ˌɛfbˌiˈI) */
export function spelled(letters: readonly string[]): string {
  const ps = applyStress(letters.join(''), 0)
  const k = ps.lastIndexOf(SECONDARY)
  return k < 0 ? ps : ps.slice(0, k) + PRIMARY + ps.slice(k + 1)
}

/** the -s ending on a phoneme string (numbers: 1990s), after misaki's `_s` */
export function suffixS(ps: string): string {
  const last = ps[ps.length - 1] ?? ''
  if ('ptkfθ'.includes(last)) return ps + 's'
  if ('szʃʒʧʤ'.includes(last)) return ps + 'ᵻz'
  return ps + 'z'
}
