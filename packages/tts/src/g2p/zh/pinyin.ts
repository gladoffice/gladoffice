// SPDX-License-Identifier: Apache-2.0
/**
 * Pinyin of a word, as pypinyin's lazy_pinyin(word, Style.INITIALS / Style.FINALS_TONE3,
 * neutral_tone_with_five=True) with its default data (algorithm after pypinyin, MIT): the
 * word is cut by forward maximum matching over the phrase list; a phrase takes its phrase
 * reading, any other character its first reading.
 */
import type { Syllable, ZhData } from './data'

/** characters pypinyin has readings for (RE_HANS) */
const HANS = /^[〇-礼㐀-䶿一-鿿豈-﫿\u{20000}-\u{3134a}]$/u

/** pypinyin's mmseg with no_non_phrases=True: phrases, else single characters */
function* phraseCut(text: string, data: ZhData): Generator<string> {
  let remain = text
  while (remain) {
    let valid = ''
    let whole = true
    for (let i = 0; i < remain.length; i++) {
      const word = remain.slice(0, i + 1)
      if (data.phrasePrefixes.has(word)) {
        if (data.phrases.has(word)) valid = word
        continue
      }
      whole = false
      break
    }
    if (valid) {
      yield valid
      remain = remain.slice(valid.length)
    } else if (!whole || !data.phrases.has(remain)) {
      if (whole) {
        yield* remain
        return
      }
      yield remain[0] ?? ''
      remain = remain.slice(1)
    } else {
      yield remain
      return
    }
  }
}

interface Pinyin {
  initials: string[]
  finals: string[]
}

/** runs of characters with and without readings (pypinyin's simple_seg) */
function runs(word: string): { text: string; hans: boolean }[] {
  const out: { text: string; hans: boolean }[] = []
  for (const ch of word) {
    const hans = HANS.test(ch)
    const last = out[out.length - 1]
    if (last && last.hans === hans) last.text += ch
    else out.push({ text: ch, hans })
  }
  return out
}

/** `own`: our readings (polyphones.ts) by offset in the text in which the word begins at `start` */
export function lazyPinyin(
  word: string,
  data: ZhData,
  own: ReadonlyMap<number, Syllable>,
  start: number,
): Pinyin {
  const initials: string[] = []
  const finals: string[] = []
  const push = (usual: Syllable) => {
    const syllable = own.get(start + finals.length) ?? usual
    const dash = syllable.indexOf('-')
    initials.push(syllable.slice(0, dash))
    finals.push(syllable.slice(dash + 1))
  }
  for (const run of runs(word)) {
    if (!run.hans) {
      // no reading: pypinyin keeps the text as it is, one item for the whole run
      initials.push(run.text)
      finals.push(run.text)
      continue
    }
    for (const chunk of phraseCut(run.text, data)) {
      const phrase = data.phrases.get(chunk)
      if (phrase) phrase.forEach(push)
      else for (const ch of chunk) push(data.chars.get(ch) ?? '-')
    }
  }
  return { initials, finals }
}
