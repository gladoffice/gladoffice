// SPDX-License-Identifier: Apache-2.0
/**
 * Typed decisions in the shapes of TypeSafe's System One API (Jev), and its HTTP call
 * (docs/spec/ai.md, Decisions). No runtime imports and only erasable TypeScript, so
 * Node scripts import this file directly.
 */

/** Text or structured data; sent as given. */
export type DecisionValue = string | Record<string, unknown> | unknown[]
export interface NoulQuestion {
  type: 'noul'
  instructions: DecisionValue
  criteria?: { true?: string; false?: string }
}
export interface ChoiceQuestion<O extends string = string> {
  type: 'choice'
  instructions: DecisionValue
  /** Each option with its description, or null. */
  criteria: { readonly [K in O]: string | null }
}
export interface ScoreQuestion {
  type: 'score'
  instructions: DecisionValue
  /** The levels, lowest first. */
  criteria: readonly string[]
}
export type DecisionQuestion = NoulQuestion | ChoiceQuestion | ScoreQuestion
export type DecisionQuestions = { readonly [id: string]: DecisionQuestion }

export interface NoulAnswer {
  type: 'noul'
  /** The probability of yes, 0 to 1. */
  noul: number
}
export interface ChoiceAnswer<O extends string = string> {
  type: 'choice'
  choice: O
  probabilities: Record<O, number>
  confidence?: number
}
export interface ScoreAnswer {
  type: 'score'
  /** Probability-weighted level, counted from 0; may fall between levels. */
  score: number
  /** Level index to its description. */
  legend?: Record<string, string>
  /** Level index to its probability. */
  probabilities: Record<string, number>
  confidence?: number
}
export type AnswerOf<Q> = Q extends { type: 'noul' }
  ? NoulAnswer
  : Q extends { type: 'choice'; criteria: infer C }
    ? ChoiceAnswer<Extract<keyof C, string>>
    : ScoreAnswer
export type DecisionAnswers<Q extends DecisionQuestions> = { [K in keyof Q]: AnswerOf<Q[K]> }
export interface DecisionUsage {
  input_tokens: number
  output_tokens: number
  /** USD, reported by OpenRouter. */
  cost?: number
}
export interface DecisionResult<Q extends DecisionQuestions> {
  model: string
  answers: DecisionAnswers<Q>
  usage?: DecisionUsage
}

/** Browsers: TypeSafe's own API refuses their origins; OpenRouter allows them. */
export const JEV_OPENROUTER_URL = 'https://openrouter.ai/api/v1/systemone'
/** Node (CLI, MCP, development scripts) and the desktop app, whose requests skip CORS. */
export const JEV_TYPESAFE_URL = 'https://api.typesafe.ai/v1/systemone'
/** Both endpoints accept it; OpenRouter routes it to `~typesafe/jev-latest`. */
export const JEV_MODEL = 'jev-latest'

export type JevErrorKind =
  'unauthorized' | 'invalid' | 'rate-limit' | 'overloaded' | 'network' | 'endpoint'
const MESSAGES: Record<JevErrorKind, string> = {
  unauthorized: 'The decision service rejected the API key.',
  invalid: 'The decision request was invalid.',
  'rate-limit': 'The decision service rate limit was reached.',
  overloaded: 'The decision service is overloaded.',
  network: 'The decision service could not be reached.',
  endpoint: 'The decision service returned an invalid response.',
}
/** A failed decision call. Its message is fixed text, never response data. */
export class JevError extends Error {
  readonly kind: JevErrorKind
  readonly status: number | undefined
  constructor(kind: JevErrorKind, status?: number) {
    super(MESSAGES[kind])
    this.name = 'JevError'
    this.kind = kind
    this.status = status
  }
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const probability = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1
const probabilityMap = (value: unknown, keys: readonly string[]): value is Record<string, number> =>
  isObject(value) &&
  Object.keys(value).every((key) => keys.includes(key)) &&
  Object.values(value).every(probability)

/** Options of a choice and levels of a score, in order. */
export function optionsOf(question: DecisionQuestion): string[] {
  if (question.type === 'choice') return Object.keys(question.criteria)
  if (question.type === 'score') return question.criteria.map((_, i) => String(i))
  return []
}

/** The limits both endpoints state: 1–255 options, 2–10 levels. */
export function assertQuestions(questions: DecisionQuestions): void {
  const entries = Object.entries(questions)
  const valid =
    entries.length > 0 &&
    entries.every(([id, q]) => {
      if (!id || !isObject(q) || q.instructions === undefined) return false
      if (q.type === 'noul') return q.criteria === undefined || isObject(q.criteria)
      if (q.type === 'choice') {
        const n = isObject(q.criteria) ? Object.keys(q.criteria).length : 0
        return n >= 1 && n <= 255
      }
      if (q.type === 'score')
        return (
          Array.isArray(q.criteria) &&
          q.criteria.length >= 2 &&
          q.criteria.length <= 10 &&
          q.criteria.every((level) => typeof level === 'string')
        )
      return false
    })
  if (!valid) throw new JevError('invalid')
}

function validAnswer(question: DecisionQuestion, answer: unknown): boolean {
  if (!isObject(answer) || answer.type !== question.type) return false
  const keys = optionsOf(question)
  const confidence = answer.confidence === undefined || probability(answer.confidence)
  if (question.type === 'noul') return probability(answer.noul)
  if (question.type === 'choice')
    return (
      typeof answer.choice === 'string' &&
      keys.includes(answer.choice) &&
      probabilityMap(answer.probabilities, keys) &&
      confidence
    )
  return (
    typeof answer.score === 'number' &&
    answer.score >= 0 &&
    answer.score <= keys.length - 1 &&
    probabilityMap(answer.probabilities, keys) &&
    (answer.legend === undefined || isObject(answer.legend)) &&
    confidence
  )
}

function containsText(value: unknown, text: string): boolean {
  if (typeof value === 'string') return value.includes(text)
  if (value && typeof value === 'object')
    return Object.entries(value).some(([k, v]) => k.includes(text) || containsText(v, text))
  return false
}

export interface JevCall<Q extends DecisionQuestions> {
  url: string
  apiKey: string
  state: DecisionValue
  questions: Q
  model?: string
  fetch?: typeof fetch
  signal?: AbortSignal
  /** Retries after 429 or 529; 3 by default (four attempts in all). */
  retries?: number
  /** Waits before a retry; replaced in tests. */
  delay?: (ms: number, signal?: AbortSignal) => Promise<void>
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Request canceled.'))
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    const abort = () => {
      clearTimeout(timer)
      reject(new Error('Request canceled.'))
    }
    signal?.addEventListener('abort', abort, { once: true })
  })

/**
 * One decision request. 429 and 529 are retried with exponential backoff (0.5 s, 1 s,
 * 2 s, or the server's Retry-After up to 10 s), all within the caller's one action.
 */
export async function callJev<const Q extends DecisionQuestions>(
  call: JevCall<Q>,
): Promise<DecisionResult<Q>> {
  assertQuestions(call.questions)
  const body = JSON.stringify({
    model: call.model ?? JEV_MODEL,
    state: call.state,
    questions: call.questions,
  })
  const retries = call.retries ?? 3
  const delay = call.delay ?? wait
  for (let attempt = 0; ; attempt++) {
    let response: Response
    try {
      response = await (call.fetch ?? fetch)(call.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${call.apiKey}` },
        body,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        ...(call.signal ? { signal: call.signal } : {}),
      })
    } catch {
      if (call.signal?.aborted) throw new Error('Request canceled.')
      throw new JevError('network')
    }
    if (response.ok) {
      let data: unknown
      try {
        data = await response.json()
      } catch {
        if (call.signal?.aborted) throw new Error('Request canceled.')
        throw new JevError('endpoint', response.status)
      }
      if (!isObject(data) || !isObject(data.answers) || containsText(data, call.apiKey))
        throw new JevError('endpoint', response.status)
      const answers = data.answers
      for (const [id, question] of Object.entries(call.questions))
        if (!validAnswer(question, answers[id])) throw new JevError('endpoint', response.status)
      const usage = isObject(data.usage) ? data.usage : undefined
      return {
        model: typeof data.model === 'string' ? data.model : (call.model ?? JEV_MODEL),
        answers: Object.fromEntries(
          Object.keys(call.questions).map((id) => [id, answers[id]]),
        ) as DecisionAnswers<Q>,
        ...(usage &&
        typeof usage.input_tokens === 'number' &&
        typeof usage.output_tokens === 'number'
          ? {
              usage: {
                input_tokens: usage.input_tokens,
                output_tokens: usage.output_tokens,
                ...(typeof usage.cost === 'number' ? { cost: usage.cost } : {}),
              },
            }
          : {}),
      }
    }
    // Response bodies are never read on failure: they may echo the request.
    void response.body?.cancel().catch(() => undefined)
    const status = response.status
    if ((status === 429 || status === 529) && attempt < retries) {
      const after = Number(response.headers.get('retry-after'))
      const backoff = 500 * 2 ** attempt
      await delay(
        Number.isFinite(after) && after > 0
          ? Math.min(10_000, Math.max(backoff, after * 1000))
          : backoff,
        call.signal,
      )
      continue
    }
    throw new JevError(
      status === 401 || status === 403
        ? 'unauthorized'
        : status === 400 || status === 422
          ? 'invalid'
          : status === 429
            ? 'rate-limit'
            : status === 529
              ? 'overloaded'
              : 'endpoint',
      status,
    )
  }
}
