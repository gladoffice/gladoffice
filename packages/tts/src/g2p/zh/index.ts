// SPDX-License-Identifier: Apache-2.0
/**
 * Chinese text to Kokoro v1.1 phonemes (docs/spec/tts.md, 3), as misaki's ZHG2P(version="1.1")
 * writes them (algorithm after misaki, Apache-2.0): numbers read out (our own rules),
 * full-width marks mapped, Latin-script runs handed to the English G2P, the rest through the
 * Chinese frontend; the runs are joined by spaces.
 */
import { type EnglishG2P, type PhonemeWord } from '../types'
import type { ZhData } from './data'
import { UNK, zhFrontend } from './frontend'
import { normalize } from './normalize'
import { simplify } from './traditional'

export { loadZhData } from './data'

/** misaki's split of the text into English runs and the rest */
const RUNS = /([A-Za-z '-]*[A-Za-z][A-Za-z '-]*)|([^A-Za-z]+)/g

export function zhG2P(text: string, data: ZhData, en: EnglishG2P): PhonemeWord[] {
  const simple = simplify(text, data)
  const norm = normalize(simple.text)
  // a span of the normalised text back to the input
  const span = (start: number, end: number) => {
    const from = norm.from[start] ?? 0
    const to = norm.to[end - 1] ?? from
    return { start: from, end: to }
  }
  const segments: PhonemeWord[][] = []
  for (const m of norm.text.matchAll(RUNS)) {
    const content = m[0].trim()
    if (!content) continue
    const base = (m.index ?? 0) + m[0].length - m[0].trimStart().length
    const words: PhonemeWord[] = []
    if (m[1] !== undefined) {
      for (const w of en(content)) words.push({ ...w, ...span(base + w.start, base + w.end) })
    } else {
      const settled = (at: number) => simple.readings.get(norm.from[base + at] ?? -1)
      for (const tk of zhFrontend(content, data, settled)) {
        const ws = tk.whitespace
        words.push({
          text: '',
          ...span(base + tk.start, base + tk.end),
          phonemes: tk.phonemes ?? UNK,
          join: ws === '/' ? '/' : ws ? ' ' : '',
          ...(tk.phonemes !== null && tk.tag === 'x' ? { punct: true } : {}),
        })
      }
    }
    if (words.length) segments.push(words)
  }
  const out: PhonemeWord[] = []
  segments.forEach((words, i) => {
    const last = words[words.length - 1]
    if (last && i < segments.length - 1) last.join = ' '
    for (const word of words) {
      const prev = out[out.length - 1]
      // words read from one number share its text: they become one word
      if (prev && word.start < prev.end) {
        prev.phonemes += prev.join + word.phonemes
        prev.join = word.join
        prev.end = Math.max(prev.end, word.end)
        if (!word.punct) delete prev.punct
      } else out.push({ ...word })
    }
  })
  for (const word of out) word.text = text.slice(word.start, word.end)
  return out
}
