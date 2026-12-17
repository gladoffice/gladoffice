// SPDX-License-Identifier: Apache-2.0
// Shared by the catalogue generator and query loaders; no search engine or data imports.
export const CJK_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/
export const MAX_CJK_WORD = 8
// the characters folding may change: all but printable ASCII and white space
const NOT_PLAIN = /[^ -~\t\n\r]/

/** Strip Latin combining diacritics, preserving Indic and Thai vowel signs. @param {string} text */
export function foldDiacritics(text) {
  // plain ASCII has nothing to fold, and normalizing it was a tenth of building the search index
  if (!NOT_PLAIN.test(text)) return text
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
}

/** FNV-1a of the same folded term used by query expansion. @param {string} term @param {number} count */
export function lexiconBucket(term, count) {
  const key = foldDiacritics(term.toLowerCase().trim())
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
  return (hash >>> 0) % count
}

/**
 * Every dictionary lookup expandQuery can make: whitespace phrases and unspaced CJK
 * substrings. Hashing whole terms lets a growing language split beyond its alphabet.
 * @param {string} query
 * @param {number} count
 * @returns {number[]}
 */
export function lexiconQueryShards(query, count) {
  const words = foldDiacritics(query.toLowerCase()).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  if (count === 1) return [0]
  const shards = new Set()
  for (let i = 0; i < words.length; i++) {
    for (let n = 1; n <= words.length - i; n++)
      shards.add(lexiconBucket(words.slice(i, i + n).join(' '), count))
    const word = words[i]
    if (!CJK_RE.test(word)) continue
    for (let start = 0; start < word.length; start++)
      for (let n = 1; n <= Math.min(MAX_CJK_WORD, word.length - start); n++)
        shards.add(lexiconBucket(word.slice(start, start + n), count))
  }
  return [...shards].sort((a, b) => a - b)
}
