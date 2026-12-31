// SPDX-License-Identifier: Apache-2.0
// The transcription loop on stub models (docs/spec/stt.md, 2): windows, resuming after a cut
// segment, and the language rule.
import { describe, expect, it } from 'vitest'
import type { Cache, Encoded, VadModel, WhisperModel } from '../src/model'
import { specials, tokenizer } from '../src/tokenizer'
import { transcribeOpened } from '../src/transcribe'

const VOCAB = 51865
const s = specials(VOCAB)
const tok = tokenizer(
  Array.from({ length: 256 }, (_, b) => Uint8Array.of(b)),
  VOCAB,
)
const t = (ms: number) => s.timestampBegin + ms / 20
const A = 'a'.charCodeAt(0)
const B = 'b'.charCodeAt(0)

const vad: VadModel = { run: async (_input, state) => ({ p: 0.9, state }) }

/** a VAD that hears speech in the given [from, to] seconds */
function heard(spans: [number, number][]): VadModel {
  let frame = 0
  return {
    run: async (_input, state) => {
      const at = (frame++ * 512) / 16000
      return { p: spans.some(([a, b]) => at >= a && at < b) ? 0.9 : 0, state }
    },
  }
}

/**
 * A Whisper that says `scripts[n]` on its n-th encoded window, detects `languages[n]` with
 * probability `confidence[n]` (default certain English)
 */
function whisper(
  scripts: number[][],
  { languages = [] as string[], confidence = [] as number[] } = {},
): WhisperModel & { encoded: number; languages: number[] } {
  let count = 0
  const model = {
    encoded: 0,
    languages: [] as number[],
    config: {
      n_mels: 80,
      n_vocab: VOCAB,
      n_text_ctx: 448,
      n_text_layer: 1,
      n_text_state: 4,
      alignment_heads: 1,
    },
    encode: async () => {
      model.encoded++
      return { window: count++ } as Encoded
    },
    async decode(tokens: number[], cache: Cache | null, encoded: Encoded) {
      const window = (encoded as { window: number }).window
      const logits = new Float32Array(VOCAB).fill(-5)
      if (cache === null && tokens.length === 1) {
        const language = tok.languageToken(languages[window] ?? 'en')!
        const p = confidence[window] ?? 1
        // the language's probability among the languages is about p
        logits.fill(-30, s.firstLanguage, s.firstLanguage + s.languages)
        logits[language] = p >= 1 ? 10 : Math.log(p / (1 - p)) + Math.log(s.languages - 1) - 30
        logits[s.noSpeech] = -10
        return { logits, cache: -1 }
      }
      if (tokens.length === 2 && tokens[1] === s.transcribe) model.languages.push(tokens[0]!)
      const step = (cache as number) + 1
      logits[scripts[window]![step] ?? s.eot] = 10
      return { logits, cache: step }
    },
    align: async (tokens: readonly number[]) => new Float32Array(tokens.length * 1500),
  }
  return model
}

const seconds = (n: number) => new Float32Array(n * 16000).fill(0.1)

describe('transcribe', () => {
  it('resumes a window from its last timestamp when the last segment was cut off', async () => {
    // the first decode closes "a" at 4 s and starts a segment it does not finish
    const model = whisper([
      [t(0), A, t(4000), t(4000), B, B],
      [t(0), B, t(1000)],
    ])
    const result = await transcribeOpened(
      { whisper: model, vad, tok, suppressed: new Set() },
      { audio: seconds(10), language: 'en' },
    )
    expect(result.segments.map((x) => x.text)).toEqual(['a', 'b'])
    // the second decode starts where the first one's last whole segment ended
    expect(result.segments[1]!.start).toBeGreaterThanOrEqual(4000)
    expect(model.encoded).toBe(2)
  })

  it('a space Whisper writes between Thai phrases stays in its words', async () => {
    const bytes = (text: string) => [...new TextEncoder().encode(text)]
    const model = whisper([[t(0), ...bytes('สวัสดี ครับ'), t(1000)]])
    const result = await transcribeOpened(
      { whisper: model, vad, tok, suppressed: new Set() },
      { audio: seconds(3), language: 'th' },
    )
    // the cues join these words verbatim (platform subtitles: no space added next to Thai)
    expect(result.segments[0]!.words.map((w) => w.text).join('')).toBe('สวัสดี ครับ')
  })

  it('a window resumes at least a second further each time', async () => {
    const model = whisper(Array.from({ length: 40 }, () => [t(0), A, t(20), t(20)]))
    await transcribeOpened(
      { whisper: model, vad, tok, suppressed: new Set() },
      { audio: seconds(10), language: 'en' },
    )
    expect(model.encoded).toBeLessThanOrEqual(11)
  })

  it('Auto takes the language of the first long window; another long window switches only when sure', async () => {
    const say = [t(0), A, t(1000)]
    const audio = seconds(34)
    const spans: [number, number][] = [
      [0, 12],
      [16, 18],
      [22, 34],
    ]
    const run = async (last: number) => {
      const model = whisper([say, say, say], {
        languages: ['en', 'de', 'zh'],
        confidence: [1, 1, last],
      })
      const result = await transcribeOpened(
        { whisper: model, vad: heard(spans), tok, suppressed: new Set() },
        { audio },
      )
      return { used: model.languages, language: result.language }
    }
    const code = (c: string) => tok.languageToken(c)!
    // the short window's sure "de" is not trusted; a sure long window is
    expect(await run(0.95)).toEqual({ used: [code('en'), code('en'), code('zh')], language: 'en' })
    expect((await run(0.5)).used).toEqual([code('en'), code('en'), code('en')])
  })

  it('Auto encodes a phrase once, and a window it only listened to twice', async () => {
    const say = [t(0), A, t(1000)]
    const encodes = async (length: number, spans: [number, number][]) => {
      const model = whisper([say, say, say])
      const opened = { whisper: model, vad: heard(spans), tok, suppressed: new Set<number>() }
      const { segments } = await transcribeOpened(opened, { audio: seconds(length) })
      return [model.encoded, segments.length]
    }
    expect(await encodes(4, [[0, 4]])).toEqual([1, 1])
    // the language comes from the second window, the first long one
    const later: [number, number][] = [
      [0, 3],
      [8, 20],
    ]
    expect(await encodes(20, later)).toEqual([3, 2])
  })
})
