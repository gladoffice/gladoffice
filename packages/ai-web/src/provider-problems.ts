// SPDX-License-Identifier: Apache-2.0
/**
 * Provider problems (docs/spec/ai.md, Provider problems): what went wrong with a provider
 * request, in plain words. Classified from the HTTP status and, for a 4xx, the error
 * body, which is read only to classify and never shown.
 */
import type { AiPanelKey, AiPanelStrings } from './locales/en'
import { en } from './locales/en'

export type ProviderProblem =
  | 'key'
  | 'rate-limit'
  | 'quota'
  | 'not-found'
  | 'model'
  | 'too-large'
  | 'file-too-large'
  | 'bad-request'
  | 'server'
  | 'unreachable'
  | 'offline'
  | 'connection-lost'
  | 'invalid-response'

/** One fixed English message per problem: the transport's error text. */
export const PROVIDER_PROBLEMS: Readonly<Record<ProviderProblem, string>> = Object.freeze({
  key: 'The provider rejected the API key. Check the key and its permissions.',
  'rate-limit': 'The provider rate limit or quota was reached.',
  quota: 'The account with the provider has no balance or quota left.',
  'not-found': 'The provider address answered “not found”. Check the base URL.',
  model: 'The provider does not know this model ID. Check the model ID.',
  'too-large': 'The request was too large for the model.',
  'file-too-large': 'A picture or file was too large for the provider.',
  'bad-request': 'The provider refused the request.',
  server: 'The provider had a problem on its side. Try again in a moment.',
  unreachable: 'The provider could not be reached (offline, CORS or a blocked request).',
  offline: 'Work fully offline is on, so nothing was sent to the provider.',
  'connection-lost': 'The connection to the provider was lost before the answer finished.',
  'invalid-response': 'The provider sent an answer that could not be read.',
})

/** The coarse kind each problem belongs to (`ProviderError.kind`). */
export const PROBLEM_KIND = Object.freeze({
  key: 'unauthorized',
  'rate-limit': 'rate-limit',
  quota: 'rate-limit',
  'not-found': 'endpoint',
  model: 'endpoint',
  'too-large': 'endpoint',
  'file-too-large': 'endpoint',
  'bad-request': 'endpoint',
  server: 'endpoint',
  unreachable: 'network',
  offline: 'network',
  'connection-lost': 'network',
  'invalid-response': 'endpoint',
} as const satisfies Record<ProviderProblem, string>)
export type ProviderErrorKind = (typeof PROBLEM_KIND)[ProviderProblem]

/** The problem a coarse kind stands for when nothing finer is known. */
export const KIND_PROBLEM: Readonly<Record<ProviderErrorKind, ProviderProblem>> = Object.freeze({
  unauthorized: 'key',
  'rate-limit': 'rate-limit',
  network: 'unreachable',
  endpoint: 'invalid-response',
})

/** The problem whose transport message this is, or null. */
export function providerProblemOf(message: string): ProviderProblem | null {
  for (const [problem, text] of Object.entries(PROVIDER_PROBLEMS))
    if (text === message.replace(WAIT, '')) return problem as ProviderProblem
  return null
}
const WAIT = / Try again in (\d+) seconds\.$/
/** A problem's transport message, with the time the provider asked to wait when it named one. */
export const problemMessage = (problem: ProviderProblem, wait?: number): string =>
  PROVIDER_PROBLEMS[problem] + (wait ? ` Try again in ${wait} seconds.` : '')
export const providerWaitOf = (message: string): number | undefined =>
  Number(WAIT.exec(message)?.[1]) || undefined

/**
 * Whole seconds a refused request is to wait, from its headers or its text (OpenAI, Groq
 * "try again in 1m2.5s"; Gemini `retryDelay`). A browser hides Retry-After unless the
 * provider exposes it, so the text matters.
 */
export function waitSeconds(
  headers: Headers | null,
  body: string,
  now = Date.now(),
): number | undefined {
  // a day's quota at Gemini names a delay of seconds all the same
  if (body.includes('PerDay')) return undefined
  const after = headers?.get('retry-after')
  const text =
    /"retryDelay":\s*"([\d.]+s)"/.exec(body)?.[1] ??
    /try again in ((?:[\d.]+(?:ms|h|m|s))+)/i.exec(body)?.[1]
  let seconds = Number(headers?.get('retry-after-ms') || Number.NaN) / 1000
  if (Number.isNaN(seconds) && after)
    seconds = /^[\d.]+$/.test(after) ? Number(after) : (Date.parse(after) - now) / 1000
  if (Number.isNaN(seconds) && text) {
    seconds = 0
    const units = { h: 3600, m: 60, s: 1, ms: 0.001 }
    for (const [, count, unit] of text.matchAll(/([\d.]+)(ms|h|m|s)/g))
      seconds += Number(count) * units[unit as keyof typeof units]
  }
  return Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : undefined
}

/** Less room than this for an answer means that the conversation is too large, not the limit. */
const LEAST_OUTPUT = 1024
/**
 * The output limit to ask for instead, when a refusal says that `sent` was over what the
 * model writes, or over what its context has left; undefined when it says neither.
 */
export function outputLimitIn(body: string, sent: number): number | undefined {
  const context = Number(/maximum context length (?:is|of) (\d+)/i.exec(body)?.[1])
  const asked = Number(/requested (?:about )?(\d+) tokens/i.exec(body)?.[1])
  const input = Number(/has (\d+) input tokens/i.exec(body)?.[1]) || asked - sent
  // the count is an estimate at some providers: a little stays free
  if (context && !Number.isNaN(input)) {
    const room = context - input - 128
    return room >= LEAST_OUTPUT && room < sent ? room : undefined
  }
  if (!/max_(?:completion_|output_)?tokens|(?:output|completion) tokens/i.test(body)) return
  const named =
    /(?:at most |less than or equal to |> |cannot be greater than \S*=|\[\d+, ?)`?(\d+)/i.exec(
      body,
    )?.[1]
  const limit = Number(named)
  return limit > 0 && limit < sent ? limit : undefined
}

const TOO_LARGE =
  /context|too (large|long|many tokens)|maximum (context|length|input)|range of input length|token limit|exceeds?|payload|request entity/
/** one picture or file over its own limit: a shorter conversation does not help */
const FILE_TOO_LARGE = /\b(image|picture|file|pdf)s?\b[^"]{0,60}(exceeds?|too (large|big))/
/** OpenRouter says "No endpoints found for <model>" */
const MODEL = /model|no endpoints found for/
/** an account with no balance or credit left, or at its own spend limit; Arrearage: Qwen */
const BALANCE =
  /insufficient[ _](balance|credits?|funds)|credit[ _]balance|spend_limit_(reached|exceeded)|specified api usage limits|arrearage/
/** no quota left at OpenAI and Gemini; at Qwen its limit a minute */
const QUOTA = /insufficient[ _]quota|exceeded your current quota/

/**
 * The problem of a failed response. `fixedEndpoint`: Anthropic, OpenAI or Gemini, whose
 * addresses are right, so a 404 there means the model.
 */
export function classifyStatus(
  status: number,
  body: string,
  fixedEndpoint = false,
  headers: Headers | null = null,
): ProviderProblem {
  const text = body.toLowerCase()
  if (status === 401 || status === 403) return 'key'
  // over what a minute allows by itself: waiting never helps
  if (status === 429 && text.includes('request too large')) return 'too-large'
  // OpenRouter's 402 may pass; Gemini words every limit as a quota, and says when it passes
  if (status === 402) return waitSeconds(headers, body) ? 'rate-limit' : 'quota'
  if (status === 429) {
    const empty = BALANCE.test(text) || (fixedEndpoint && QUOTA.test(text))
    return empty && !waitSeconds(null, body) ? 'quota' : 'rate-limit'
  }
  if (status === 413) return 'too-large'
  if (status >= 500) return 'server'
  // OpenRouter: the address is right, but no provider of the model takes tools or pictures
  if (status === 404 && text.includes('no endpoints found that support')) return 'bad-request'
  if (status === 404) return fixedEndpoint || MODEL.test(text) ? 'model' : 'not-found'
  if (status === 400 || status === 422) {
    if (BALANCE.test(text) || QUOTA.test(text)) return 'quota'
    if (FILE_TOO_LARGE.test(text) && !/context|tokens/.test(text)) return 'file-too-large'
    if (TOO_LARGE.test(text)) return 'too-large'
    if (MODEL.test(text)) return 'model'
  }
  return 'bad-request'
}

const MAX_ERROR_BODY = 8 * 1024
/** The status alone says most: a body that stops arriving is not worth a long wait. */
const ERROR_BODY_MS = 10_000
/** At most 8 KB of an error body, for classification only; '' when it cannot be read. */
export async function readErrorBody(response: Response): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  const cancel = () => void reader.cancel().catch(() => undefined)
  const late = setTimeout(cancel, ERROR_BODY_MS)
  try {
    while (text.length < MAX_ERROR_BODY) {
      const next = await reader.read()
      if (next.done) break
      text += decoder.decode(next.value, { stream: true })
    }
  } catch {
    /* a broken body classifies by its status alone */
  } finally {
    clearTimeout(late)
    cancel()
  }
  return text.slice(0, MAX_ERROR_BODY)
}

/** The settings dictionary key of a problem's text in the reader's language. */
export function providerProblemKey(problem: ProviderProblem, desktop = false): AiPanelKey {
  if (problem === 'unreachable' && desktop) return 'problem_unreachableDesktop'
  // its text names the files too
  if (problem === 'file-too-large') return 'problem_tooLarge'
  return `problem_${problem.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}` as AiPanelKey
}

/**
 * A problem's text in the reader's language (an @gladoffice/i18n code), for the dock and
 * Test connection; English when the language is not translated.
 */
export async function providerProblemText(
  problem: ProviderProblem,
  lang = 'en',
  desktop = false,
): Promise<string> {
  const key = providerProblemKey(problem, desktop)
  return (await aiSettingsStrings(lang))[key] ?? en[key]
}

/** What went wrong with a local agent (docs/spec/ai-acp.md, The session › Problems). */
export type AcpProblem =
  | 'no-host'
  | 'not-found'
  | 'no-connector'
  | 'off'
  | 'start'
  | 'login'
  | 'exited'
  | 'refused'
  | 'protocol'
  | 'offline'

/**
 * A local agent's problem (docs/spec/ai-acp.md, Problems) in the reader's language; `off`
 * names the desktop's Settings rather than the extension's in the app.
 */
export async function acpProblemText(
  problem: AcpProblem,
  lang = 'en',
  desktop = false,
): Promise<string> {
  const name = problem.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())
  const key = `acpProblem_${name}${problem === 'off' && desktop ? 'Desktop' : ''}` as AiPanelKey
  return (await aiSettingsStrings(lang))[key] ?? en[key]
}

/** The settings dictionary of a language; English when it is not translated. */
export async function aiSettingsStrings(lang = 'en'): Promise<AiPanelStrings> {
  if (lang === 'en' || !/^[a-z]{2}(?:-TW)?$/.test(lang)) return en
  try {
    return ((await import(`./locales/${lang}.ts`)) as { default: AiPanelStrings }).default
  } catch {
    return en
  }
}
