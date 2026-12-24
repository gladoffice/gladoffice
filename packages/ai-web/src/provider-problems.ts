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
  | 'not-found'
  | 'model'
  | 'too-large'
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
  'not-found': 'The provider address answered “not found”. Check the base URL.',
  model: 'The provider does not know this model ID. Check the model ID.',
  'too-large': 'The request was too large for the model.',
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
  'not-found': 'endpoint',
  model: 'endpoint',
  'too-large': 'endpoint',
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
    if (text === message) return problem as ProviderProblem
  return null
}

const TOO_LARGE =
  /context|too (large|long|many tokens)|maximum (context|length|input)|token limit|exceeds?|payload|request entity/
/** OpenRouter says "No endpoints found for <model>" */
const MODEL = /model|no endpoints found for/
/** an account with no balance, credit or quota left (DeepSeek, OpenRouter, Anthropic, OpenAI) */
const BALANCE =
  /insufficient[ _](balance|credits?|funds|quota)|credit balance|exceeded your current quota/

/**
 * The problem of a failed response. `fixedEndpoint`: Anthropic, OpenAI or Gemini, whose
 * addresses are right, so a 404 there means the model.
 */
export function classifyStatus(
  status: number,
  body: string,
  fixedEndpoint = false,
): ProviderProblem {
  const text = body.toLowerCase()
  if (status === 401 || status === 403) return 'key'
  if (status === 429 || status === 402) return 'rate-limit'
  if (status === 413) return 'too-large'
  if (status >= 500) return 'server'
  // OpenRouter: the address is right, but no provider of the model takes tools or pictures
  if (status === 404 && text.includes('no endpoints found that support')) return 'bad-request'
  if (status === 404) return fixedEndpoint || MODEL.test(text) ? 'model' : 'not-found'
  if (status === 400 || status === 422) {
    if (BALANCE.test(text)) return 'rate-limit'
    if (TOO_LARGE.test(text)) return 'too-large'
    if (MODEL.test(text)) return 'model'
  }
  return 'bad-request'
}

const MAX_ERROR_BODY = 8 * 1024
/** At most 8 KB of an error body, for classification only; '' when it cannot be read. */
export async function readErrorBody(response: Response): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  try {
    while (text.length < MAX_ERROR_BODY) {
      const next = await reader.read()
      if (next.done) break
      text += decoder.decode(next.value, { stream: true })
    }
  } catch {
    /* a broken body classifies by its status alone */
  } finally {
    void reader.cancel().catch(() => undefined)
  }
  return text.slice(0, MAX_ERROR_BODY)
}

/** The settings dictionary key of a problem's text in the reader's language. */
export function providerProblemKey(problem: ProviderProblem, desktop = false): AiPanelKey {
  if (problem === 'unreachable' && desktop) return 'problem_unreachableDesktop'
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
