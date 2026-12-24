// SPDX-License-Identifier: Apache-2.0
// One window decoded (docs/spec/stt.md, 2), after whisper/decoding.py and transcribe.py:
// greedy with the timestamp rules, temperature fallback for a window that repeats itself or
// the model doubts, and the no-speech check.
import { nextTask } from '@gladoffice/platform/yield-to-main'
import type { Cache, Encoded, WhisperModel } from './model'
import type { Tokenizer } from './tokenizer'

/** a timestamp token is 20 ms */
const TIME_STEP = 20
/** the first timestamp is at most 1 s in */
const MAX_INITIAL = 50
const TEMPERATURES = [0, 0.2, 0.4, 0.6, 0.8, 1]
const COMPRESSION_LIMIT = 2.4
const LOGPROB_LIMIT = -1
const NO_SPEECH_LIMIT = 0.6

/** a decoded segment, times in ms from the window's start */
export interface WindowSegment {
  start: number
  end: number
  tokens: number[]
  /** each text token's probability */
  probs: number[]
}

interface WindowResult {
  segments: WindowSegment[]
  /** the model found no speech */
  silent: boolean
  /** ms into the window where decoding goes on: the last segment was cut off, or the token limit hit */
  resume?: number
}

interface WindowRequest {
  language: number
  task: number
  /** prompt tokens, sent after <|startofprev|> */
  prompt?: readonly number[]
  /** the text's size over its compressed size: above 2.4 it repeats itself */
  compression: (text: string) => Promise<number>
  signal?: AbortSignal
}

const logSoftmax = (logits: Float32Array): Float32Array => {
  let max = -Infinity
  for (const v of logits) if (v > max) max = v
  let sum = 0
  for (const v of logits) sum += Math.exp(v - max)
  const log = max + Math.log(sum)
  return logits.map((v) => v - log)
}

/** the language token with the highest probability after <|startoftranscript|>, and that probability among the languages */
export function detectLanguage(logits: Float32Array, tok: Tokenizer): { token: number; p: number } {
  const { firstLanguage, languages } = tok.specials
  const scores = logSoftmax(logits.slice(firstLanguage, firstLanguage + languages))
  let best = 0
  for (let i = 1; i < scores.length; i++) if (scores[i]! > scores[best]!) best = i
  return { token: firstLanguage + best, p: Math.exp(scores[best]!) }
}

/** a seeded generator, so a fallback decoding repeats exactly */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** whisper's ApplyTimestampRules and SuppressTokens, on the logits in place */
export function applyRules(
  logits: Float32Array,
  sampled: readonly number[],
  tok: Tokenizer,
  suppressed: ReadonlySet<number>,
): void {
  const { eot, noTimestamps, timestampBegin } = tok.specials
  for (const t of suppressed) logits[t] = -Infinity
  logits[noTimestamps] = -Infinity
  const last = sampled.at(-1)
  const lastIsTime = last !== undefined && last >= timestampBegin
  const penultIsTime = sampled.length < 2 || sampled.at(-2)! >= timestampBegin
  if (lastIsTime) {
    // timestamps come in pairs, except right before the end of the text
    if (penultIsTime) logits.fill(-Infinity, timestampBegin)
    else logits.fill(-Infinity, 0, eot)
  }
  const times = sampled.filter((t) => t >= timestampBegin)
  if (times.length) {
    // time never goes back, and a closed segment's end is not the next one's start
    const floor = lastIsTime && !penultIsTime ? times.at(-1)! : times.at(-1)! + 1
    logits.fill(-Infinity, timestampBegin, floor)
  }
  if (!sampled.length) {
    logits.fill(-Infinity, 0, timestampBegin)
    logits.fill(-Infinity, timestampBegin + MAX_INITIAL + 1)
  }
  const logprobs = logSoftmax(logits)
  let timeMass = -Infinity
  for (let t = timestampBegin; t < logprobs.length; t++) {
    const v = logprobs[t]!
    if (v === -Infinity) continue
    timeMass = Math.max(timeMass, v) + Math.log1p(Math.exp(-Math.abs(timeMass - v)))
  }
  let textBest = -Infinity
  for (let t = 0; t < timestampBegin; t++) textBest = Math.max(textBest, logprobs[t]!)
  if (timeMass > textBest) logits.fill(-Infinity, 0, timestampBegin)
}

interface Sampled {
  tokens: number[]
  probs: number[]
  sumLogprob: number
}

async function sample(
  model: WhisperModel,
  encoded: Encoded,
  start: { logits: Float32Array; cache: Cache },
  tok: Tokenizer,
  suppressed: ReadonlySet<number>,
  temperature: number,
  signal?: AbortSignal,
): Promise<Sampled> {
  const { eot } = tok.specials
  const limit = model.config.n_text_ctx / 2
  const draw = random(1)
  const tokens: number[] = []
  const probs: number[] = []
  let sumLogprob = 0
  let { logits, cache } = start
  while (tokens.length < limit) {
    // Cancel is heard between tasks (vad.ts)
    await nextTask()
    signal?.throwIfAborted()
    const ruled = logits.slice()
    applyRules(ruled, tokens, tok, suppressed)
    const logprobs = logSoftmax(ruled)
    let next = 0
    if (temperature === 0) {
      for (let t = 1; t < ruled.length; t++) if (ruled[t]! > ruled[next]!) next = t
    } else {
      const weights = logSoftmax(ruled.map((v) => v / temperature)).map(Math.exp)
      let r = draw()
      next = weights.length - 1
      for (let t = 0; t < weights.length; t++)
        if ((r -= weights[t]!) <= 0) {
          next = t
          break
        }
    }
    sumLogprob += logprobs[next]!
    if (next === eot) break
    tokens.push(next)
    probs.push(Math.exp(logprobs[next]!))
    ;({ logits, cache } = await model.decode([next], cache, encoded))
  }
  return { tokens, probs, sumLogprob }
}

/**
 * the sampled tokens cut at their timestamp pairs (whisper's transcribe.py): a window that
 * does not end in a single timestamp keeps its segments up to the last pair and goes on from
 * there (transcribe.py's seek)
 */
function toSegments(
  sampled: Sampled,
  tok: Tokenizer,
  windowMs: number,
): Pick<WindowResult, 'segments' | 'resume'> {
  const { timestampBegin } = tok.specials
  const { tokens, probs } = sampled
  const isTime = (i: number) => tokens[i] !== undefined && tokens[i]! >= timestampBegin
  const time = (i: number, otherwise: number) =>
    isTime(i) ? (tokens[i]! - timestampBegin) * TIME_STEP : otherwise
  const segmentOf = (from: number, to: number, end: number): WindowSegment => {
    const start = time(from, 0)
    return {
      start,
      end: Math.max(start, time(to - 1, end)),
      tokens: tokens.slice(from, to),
      probs: probs.slice(from, to),
    }
  }
  const pairs: number[] = []
  for (let i = 1; i < tokens.length; i++) if (isTime(i) && isTime(i - 1)) pairs.push(i)
  const n = tokens.length
  const singleEnding = n >= 2 && isTime(n - 1) && !isTime(n - 2)
  const segments: WindowSegment[] = []
  let from = 0
  for (const i of pairs) {
    segments.push(segmentOf(from, i, 0))
    from = i
  }
  const hasText = (segment: WindowSegment) => segment.tokens.some((t) => t < tok.specials.eot)
  if (pairs.length && !singleEnding) {
    // what follows the last pair is cut off: decoded again from that pair's time
    return { segments: segments.filter(hasText), resume: time(pairs.at(-1)! - 1, 0) }
  }
  // a last segment without its closing time runs to the window's end
  if (from < n) segments.push(segmentOf(from, n, windowMs))
  return { segments: segments.filter(hasText) }
}

/** one window: the SOT sequence, then sampling at rising temperatures until the text holds */
export async function decodeWindow(
  model: WhisperModel,
  encoded: Encoded,
  tok: Tokenizer,
  suppressed: ReadonlySet<number>,
  request: WindowRequest,
  windowMs: number,
): Promise<WindowResult> {
  const { sot, sotPrev, noSpeech, timestampBegin } = tok.specials
  const prefix = request.prompt?.length ? [sotPrev, ...request.prompt] : []
  const first = await model.decode([...prefix, sot], null, encoded)
  const noSpeechProb = Math.exp(logSoftmax(first.logits)[noSpeech]!)
  const start = await model.decode([request.language, request.task], first.cache, encoded)
  let result: Sampled | null = null
  for (const temperature of TEMPERATURES) {
    result = await sample(model, encoded, start, tok, suppressed, temperature, request.signal)
    const count = Math.max(1, result.tokens.length + 1)
    const avgLogprob = result.sumLogprob / count
    if (noSpeechProb > NO_SPEECH_LIMIT && avgLogprob < LOGPROB_LIMIT)
      return { segments: [], silent: true }
    const text = tok.decode(result.tokens.filter((t) => t < timestampBegin))
    const repeats = text.length > 0 && (await request.compression(text)) > COMPRESSION_LIMIT
    if (!repeats && avgLogprob >= LOGPROB_LIMIT) break
  }
  return { ...toSegments(result!, tok, windowMs), silent: false }
}
