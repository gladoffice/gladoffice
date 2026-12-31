// SPDX-License-Identifier: Apache-2.0
// A recording transcribed on opened models (docs/spec/stt.md, 2): VAD finds the speech,
// each ≤ 30 s window is encoded, decoded with timestamps and aligned word by word. Shared by
// the worker and the Node entry.
import type { SttSegment, TranscribeOptions, TranscribeRequest, Transcript } from './api'
import { alignmentMatrix, wordTimes } from './align'
import { decodeWindow, detectLanguage, type WindowSegment } from './decode'
import { logMel, SAMPLE_RATE } from './mel'
import type { VadModel, WhisperModel } from './model'
import { LANGUAGES, UNSPACED, type Tokenizer } from './tokenizer'
import { speechProbabilities, speechRegions, speechWindows } from './vad'
import { toScript } from './zh-script'

/** what transcribing needs, opened once and kept */
export interface OpenedStt {
  whisper: WhisperModel
  vad: VadModel
  tok: Tokenizer
  suppressed: ReadonlySet<number>
  /** Whisper runs in the desktop app's runtime: on which processor, and how to let it go */
  native?: { provider: string; close(): Promise<void> }
}

/** Whisper writes Chinese with punctuation and in simplified characters after this prompt */
const ZH_PROMPT = '以下是普通话的句子。'
/** the share of the progress the VAD pass takes */
const VAD_SHARE = 0.05
/** a rest of a window shorter than this is not decoded again (samples) */
const MIN_REST = SAMPLE_RATE / 2
/** with Auto, a window this long may say its own language (samples) */
const LONG = 10 * SAMPLE_RATE
/** and does when its language is at least this likely: short or unsure speech is misdetected */
const SURE = 0.8
/** samples per encoder frame */
const FRAME_SAMPLES = 320

/** the text's size over its deflated size (whisper's compression ratio) */
async function compressionRatio(text: string): Promise<number> {
  const bytes = new TextEncoder().encode(text)
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  return bytes.length / (await new Response(stream).arrayBuffer()).byteLength
}

const ms = (samples: number) => Math.round((samples * 1000) / SAMPLE_RATE)

export async function transcribeOpened(
  opened: OpenedStt,
  request: TranscribeRequest,
  { signal, onProgress }: TranscribeOptions = {},
): Promise<Transcript> {
  const { whisper, vad, tok, suppressed } = opened
  const { audio } = request
  const s = tok.specials
  const probs = await speechProbabilities(vad, audio, signal, (done) =>
    onProgress?.({ stage: 'transcribe', done: VAD_SHARE * done }),
  )
  const windows = speechWindows(speechRegions(probs, audio.length), probs)
  const speech = windows.reduce((n, w) => n + w.end - w.start, 0)
  let done = 0
  onProgress?.({ stage: 'transcribe', done: VAD_SHARE })
  const chosen = request.language ? tok.languageToken(request.language) : undefined
  const detect = async (encoded: unknown) =>
    detectLanguage((await whisper.decode([s.sot], null, encoded)).logits, tok)
  // Auto: the recording's language from its first long window (else its longest)
  let main = chosen
  /** the first window's encoding, when finding the language made it */
  let ahead: { encoded: unknown } | undefined
  if (main === undefined && windows.length) {
    const first =
      windows.find((w) => w.end - w.start >= LONG) ??
      windows.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a))
    const chunk = audio.subarray(first.start, first.end)
    const encoded = await whisper.encode(logMel(chunk, whisper.config.n_mels))
    main = (await detect(encoded)).token
    if (first === windows[0]) ahead = { encoded }
  }
  /** speech per language, samples: the transcript's language is the most spoken */
  const spoken = new Map<string, number>()
  const segments: SttSegment[] = []
  for (const window of windows) {
    // a window whose last segment was cut off goes on from its last timestamp (decode.ts)
    for (let from = window.start; from === window.start || window.end - from >= MIN_REST;) {
      signal?.throwIfAborted()
      const chunk = audio.subarray(from, window.end)
      const { encoded } = ahead ?? {
        encoded: await whisper.encode(logMel(chunk, whisper.config.n_mels)),
      }
      ahead = undefined
      // a recording may change language: a long window sure of another one switches
      let language = main!
      if (chosen === undefined && chunk.length >= LONG) {
        const found = await detect(encoded)
        if (found.p >= SURE) language = found.token
      }
      const code = LANGUAGES[language - s.firstLanguage] ?? 'en'
      const result = await decodeWindow(
        whisper,
        encoded,
        tok,
        suppressed,
        {
          language,
          task: s.transcribe,
          ...(code === 'zh' ? { prompt: tok.encode(ZH_PROMPT) } : {}),
          compression: compressionRatio,
          ...(signal ? { signal } : {}),
        },
        ms(chunk.length),
      )
      const used = result.resume ? Math.round((result.resume * SAMPLE_RATE) / 1000) : chunk.length
      spoken.set(code, (spoken.get(code) ?? 0) + used)
      if (!result.silent && result.segments.length) {
        const frames = Math.min(1500, Math.ceil(chunk.length / FRAME_SAMPLES))
        segments.push(
          ...(await alignWindow(opened, encoded, result.segments, language, code, frames)).map(
            (segment) => shift(segment, ms(from), code, request.traditional ?? false),
          ),
        )
      }
      // at least a second further each time: a model that keeps resuming just ahead would
      // otherwise encode one window hundreds of times
      from += Math.max(used, Math.min(SAMPLE_RATE, chunk.length))
      done = Math.min(speech, done + used)
      onProgress?.({ stage: 'transcribe', done: VAD_SHARE + ((1 - VAD_SHARE) * done) / speech })
    }
  }
  const most = [...spoken].sort((a, b) => b[1] - a[1])[0]?.[0]
  return {
    language: most ?? request.language ?? 'en',
    duration: ms(audio.length),
    segments,
  }
}

/** the window's segments with their words, ms from the window's start */
async function alignWindow(
  { whisper, tok }: OpenedStt,
  encoded: unknown,
  windowSegments: readonly WindowSegment[],
  language: number,
  code: string,
  frames: number,
): Promise<SttSegment[]> {
  const s = tok.specials
  const text = windowSegments.map((seg) => {
    const keep = seg.tokens.map((t) => t < s.eot)
    return {
      seg,
      tokens: seg.tokens.filter((_, i) => keep[i]),
      probs: seg.probs.filter((_, i) => keep[i]),
    }
  })
  const tokens = text.flatMap((t) => t.tokens)
  const sequence = [s.sot, language, s.transcribe, s.noTimestamps, ...tokens, s.eot]
  const matrix = alignmentMatrix(
    await whisper.align(sequence, encoded),
    whisper.config.alignment_heads,
    sequence.length,
    frames,
  )
  const words = wordTimes(
    matrix,
    frames,
    tokens,
    text.flatMap((t) => t.probs),
    tok,
    code,
  )
  // each word goes to the segment that holds its first token
  let consumed = 0
  let index = 0
  // a language without spaces between words keeps the spaces Whisper writes between phrases,
  // on the next word (the cues join such words as they are)
  const unspaced = UNSPACED.has(code)
  let space = ''
  const ends = text.map((t) => (consumed += t.tokens.length))
  consumed = 0
  return text.map(({ seg, tokens: own }, i) => {
    const mine = []
    while (index < words.length && consumed < ends[i]!) {
      const word = words[index++]!
      consumed += word.tokens.length
      const text = word.text.trim()
      if (unspaced && /^\s/.test(word.text) && mine.length) space = ' '
      if (!text) continue
      mine.push({
        t0: Math.round(word.start * 1000),
        t1: Math.round(word.end * 1000),
        text: space + text,
        p: word.p,
      })
      space = ''
    }
    return {
      start: mine[0]?.t0 ?? seg.start,
      end: mine.at(-1)?.t1 ?? seg.end,
      text: tok.decode(own).trim(),
      words: mine,
    }
  })
}

function shift(segment: SttSegment, by: number, code: string, traditional: boolean): SttSegment {
  const script = (text: string) => (code === 'zh' ? toScript(text, traditional) : text)
  return {
    start: segment.start + by,
    end: segment.end + by,
    text: script(segment.text),
    words: segment.words.map((w) => ({ ...w, t0: w.t0 + by, t1: w.t1 + by, text: script(w.text) })),
  }
}
