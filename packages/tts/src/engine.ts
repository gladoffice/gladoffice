// SPDX-License-Identifier: Apache-2.0
/**
 * A request to speech, on an opened model (docs/spec/tts.md, 2 and 11): the language and voice
 * decided, the text read by the G2P, then synthesis chunk after chunk. Shared by the worker and
 * the Node entry.
 */
import type { SpeakRequest, SpeechChunk, TtsLang, TtsVoice } from './api'
import { phonemize, type G2P } from './g2p'
import { synthesize, type SpeechModel } from './synth'
import { VOICES } from './voices'

/** what speaking needs, opened once and kept */
export interface OpenedSpeech {
  model: SpeechModel
  g2p: G2P
  /** a voice's style rows, read on first use */
  voice(id: string): Promise<Float32Array>
}

/** any Han character: Chinese */
const speechLang = (text: string): TtsLang => (/\p{Script=Han}/u.test(text) ? 'zh' : 'en')

/** the request's language, voice (when it names none, the language's first) and speed (0.5 to 2) */
export function settle(request: SpeakRequest): {
  lang: TtsLang
  voice: TtsVoice
  speed: number
} {
  const lang = request.lang ?? speechLang(request.text)
  const voice = request.voice
    ? VOICES.find((v) => v.id === request.voice)
    : (VOICES.find((v) => v.lang === lang) ?? VOICES[0]!)
  if (!voice)
    throw new Error(
      `voice: no voice "${request.voice}"; one of ${VOICES.map((v) => v.id).join(', ')}`,
    )
  const speed = Math.min(2, Math.max(0.5, Number.isFinite(request.speed) ? request.speed! : 1))
  return { lang, voice, speed }
}

/** the request spoken, chunk after chunk */
export async function* speakOpened(
  opened: OpenedSpeech,
  request: SpeakRequest,
  signal?: AbortSignal,
): AsyncGenerator<SpeechChunk> {
  const { lang, voice, speed } = settle(request)
  const style = await opened.voice(voice.id)
  const words = phonemize(request.text, lang, opened.g2p)
  yield* synthesize(opened.model, words, style, { speed, signal })
}
