// SPDX-License-Identifier: Apache-2.0
/**
 * The robot voice (docs/spec/tts.md, 12): a request spoken by code alone. Its pronunciation
 * data is part of the code, a module per language loaded on use, so it speaks without the
 * speech files.
 */
import type { SpeakRequest, SpeechChunk } from '../api'
import { chunkWords } from '../chunk'
import { settle } from '../engine'
import { phonemize, type G2P } from '../g2p'
import { enG2P, loadEnData } from '../g2p/en'
import { loadZhData, zhG2P } from '../g2p/zh'
import { levelled } from '../synth'
import { FRAME_SAMPLES } from '../timing'
import { speakWords } from './words'

let en: ReturnType<typeof loadEnData> | undefined
let zh: ReturnType<typeof loadZhData> | undefined

const enData = async () => (await import('@gladoffice/music-core/lexicon-en')).default
const zhData = async () => (await import('./data/zh.json')).default

/** loads the data without reading it */
export async function fetchRobot(): Promise<void> {
  await Promise.all([enData(), zhData()])
}

/** the G2P on the small data; the Chinese is read only for a text that needs it */
async function smallG2P(chinese: boolean): Promise<G2P> {
  en ??= loadEnData({ 'lexicon.txt': (await enData()).words })
  if (chinese && !zh) {
    const { dict, phrases, chars } = await zhData()
    // the characters are kept by reading: "characters, tab, reading"
    const each = chars.split('\n').flatMap((line) => {
      const [all = '', reading] = line.split('\t')
      return [...all].map((char) => `${char}\t${reading}`)
    })
    zh = loadZhData({ dict, phrases, chars: each.join('\n') })
  }
  return { en: (text) => enG2P(text, en!), zh: (text, english) => zhG2P(text, zh!, english) }
}

/** the request spoken, sentence after sentence */
export async function* speakRobot(
  request: SpeakRequest,
  signal?: AbortSignal,
): AsyncGenerator<SpeechChunk> {
  const { lang, speed } = settle(request)
  const chinese = lang === 'zh' || /[\p{Script=Han}\u3000-〿！-｠]/u.test(request.text)
  const words = phonemize(request.text, lang, await smallG2P(chinese))
  let start = 0
  for (const chunk of chunkWords(words)) {
    // lets a cancel message in between two sentences
    await new Promise((resolve) => setTimeout(resolve))
    signal?.throwIfAborted()
    const { audio, spans, lengths } = speakWords(chunk, speed)
    const spoken = levelled(
      audio,
      spans,
      lengths.map((samples) => samples / FRAME_SAMPLES),
      start,
    )
    yield spoken
    start += spoken.audio.length / spoken.sampleRate
  }
}
