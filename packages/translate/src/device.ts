// SPDX-License-Identifier: Apache-2.0
// The device in the provider's place in Translate document (docs/spec/translate-offline.md).
import type { Lang } from '@gladoffice/i18n'
import type { Translator } from '@gladoffice/i18n/translate-texts'
import { anchored, isUnspaced } from './anchors'
import { routeOf, type Asked, type DownloadProgress, type OfflineTranslator } from './api'
import { couldBe, detectLanguage } from './detect'
import { fromEngine, toEngine } from './marks'
import { isOnlyTokens, keepsTokens, plain } from './tokens'

const whole = (text: string, lang: string): Asked => {
  const unspaced = isUnspaced(lang) && anchored(text)
  if (unspaced) return unspaced
  const asked = toEngine(text)
  return {
    texts: [asked],
    join: ([answer]) => (asked.html ? fromEngine(text, answer!) : answer!),
  }
}

/** each format's words alone: worse sentences, but every mark is in its place */
const inPieces = (text: string): Asked => {
  // odd places are marks
  const parts = text.split(/(<\/?\d+\/?>)/)
  const spoken = parts.flatMap((part, i) => (i % 2 || isOnlyTokens(part) ? [] : [i]))
  return {
    texts: spoken.map((i) => ({ text: parts[i]!.trim(), html: false })),
    join: (answers) => {
      const out = [...parts]
      spoken.forEach((i, k) => (out[i] = parts[i]!.replace(parts[i]!.trim(), () => answers[k]!)))
      return out.join('')
    },
  }
}

const FULL: Record<string, string> = { ',': '，', ';': '；', ':': '：', '!': '！', '?': '？' }
/** The Chinese models write the marks of a sentence in half width: beside Chinese they are full. */
const punctuated = (text: string) =>
  text.replace(/([,;:!?]) ?/g, (all, mark: string, at: number) => {
    const letters = (part: string) => part.replace(/<[^>]*>|\s/g, '')
    const before = letters(text.slice(Math.max(0, at - 40), at)).slice(-1)
    const after = letters(text.slice(at + all.length, at + all.length + 40))[0] ?? ''
    return /\p{Script=Han}/u.test(before + after) ? FULL[mark]! : all
  })

/**
 * The translator from `from`. A text whose marks were refused is asked for again
 * (`translateTexts`) and then goes in pieces. One already in the wanted language stays. One left
 * out of the answer is listed as kept: in a script of neither language, or with an address,
 * a field or a code that the engine spoiled.
 */
export function deviceTranslator(
  device: Pick<OfflineTranslator, 'translate'>,
  from: Lang,
  onDownload?: DownloadProgress,
): Translator {
  const answered = new Set<string>()
  return async (texts, { lang }, signal) => {
    const route = routeOf(from, lang as Lang)
    if (!route) throw new Error(`There is no model from ${from} to ${lang}`)
    const translated = new Map<string, string>()
    const work: ({ id: string; marked: string } & Asked)[] = []
    for (const { id, text } of texts) {
      const words = plain(text)
      const found = detectLanguage(words)
      // a Japanese heading can be all Chinese characters
      const settled =
        found?.sure && found.lang === lang && !(from === 'ja' && lang.startsWith('zh'))
      const foreign = !couldBe(words, from)
      // foreign, but in the script of the wanted language: English words in a Chinese document
      if (settled || isOnlyTokens(text) || (foreign && couldBe(words, lang as Lang)))
        translated.set(id, text)
      else if (!foreign)
        work.push({
          id,
          marked: text,
          ...(answered.has(id) ? inPieces(text) : whole(text, lang)),
        })
    }
    if (!work.length) return translated
    const answers = await device.translate(
      { route, texts: work.flatMap((each) => each.texts) },
      { signal, onDownload },
    )
    let at = 0
    for (const { id, marked, texts, join } of work) {
      const answer = join(answers.slice(at, (at += texts.length)))
      const text = lang.startsWith('zh') ? punctuated(answer) : answer
      if (keepsTokens(marked, text)) translated.set(id, text)
      answered.add(id)
    }
    return translated
  }
}
