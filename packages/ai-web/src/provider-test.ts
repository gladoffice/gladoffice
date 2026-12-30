// SPDX-License-Identifier: Apache-2.0
/**
 * Test connection (docs/spec/ai.md, Settings): one cheap request, only on the user's
 * click, that says whether the key, the address and the model work.
 */
import { complete, ProviderError } from './client'
import { classifyStatus, readErrorBody, type ProviderProblem } from './provider-problems'
import { object, array, string } from './provider-stream'
import { keyedFetch, secretOf, validateConfiguration } from './settings'
import type { AiConfiguration } from './types'
import { platform } from '@gladoffice/platform'

export type ConnectionTest =
  | {
      ok: true
      /** The provider lists the model (always true where only that model was asked for). */
      listed: boolean
      /** Whether the model takes pictures, when the provider says. */
      pictures?: boolean
      /** The model ids the provider lists (custom endpoints). */
      models?: string[]
    }
  | { ok: false; problem: ProviderProblem }

/** Whether a model entry says it takes pictures; undefined when it does not say. */
function picturesOf(entry: Record<string, unknown>): boolean | undefined {
  const modalities = array(entry.input_modalities ?? object(entry.architecture).input_modalities)
  return modalities.length ? modalities.includes('image') : undefined
}

/** A connection test's request: it may carry a held key that has not passed a test yet. */
const testFetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  keyedFetch(input, init, 'test')) as typeof fetch

async function get(url: string, headers: Record<string, string>, signal?: AbortSignal) {
  try {
    return await testFetch(url, {
      headers,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
      ...(signal ? { signal } : {}),
    })
  } catch {
    return null
  }
}

/** Long enough for a local server that first loads its model into memory. */
const TEST_LIMIT_MS = 60_000

/** Throws `AiConfigurationError` for invalid settings, before any request. */
export async function testConnection(
  input: AiConfiguration,
  caller?: AbortSignal,
): Promise<ConnectionTest> {
  const config = validateConfiguration(input)
  // a provider that never answers counts as not reached
  const limit = AbortSignal.timeout(TEST_LIMIT_MS)
  const signal = caller ? AbortSignal.any([caller, limit]) : limit
  // the desktop and mobile apps' transport sends only POST (docs/spec/desktop-network.md):
  // there the test is one tiny completion
  if (platform.network) return completionTest(config, signal)
  const model = encodeURIComponent(config.model.replace(/^models\//, ''))
  const [url, headers]: [string, Record<string, string>] =
    config.provider === 'anthropic'
      ? [
          `https://api.anthropic.com/v1/models/${model}`,
          {
            'x-api-key': config.apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
        ]
      : config.provider === 'gemini'
        ? [
            `https://generativelanguage.googleapis.com/v1beta/models/${model}`,
            { 'x-goog-api-key': config.apiKey },
          ]
        : config.provider === 'openai'
          ? [
              `https://api.openai.com/v1/models/${model}`,
              { authorization: `Bearer ${config.apiKey}` },
            ]
          : [`${config.baseUrl}/models`, { authorization: `Bearer ${config.apiKey}` }]
  const response = await get(url, headers, signal)
  if (!response?.ok) {
    // a model lookup that was denied or could not be read (a key with chat rights only, no
    // CORS headers on that route), or a custom endpoint's missing route: one tiny completion
    // decides; a fixed provider's 404 is the model. An aborted test sends nothing more.
    const denied = !response || response.status === 401 || response.status === 403
    if ((denied || config.provider === 'custom') && !signal?.aborted) {
      await response?.body?.cancel().catch(() => undefined)
      return completionTest(config, signal)
    }
    if (!response) return { ok: false, problem: 'unreachable' }
    return {
      ok: false,
      problem: classifyStatus(response.status, await readErrorBody(response), true),
    }
  }
  if (config.provider !== 'custom') {
    // the answer itself is not needed: let it go, so the desktop app closes the request
    await response.body?.cancel().catch(() => undefined)
    return { ok: true, listed: true }
  }
  let entries: Record<string, unknown>[]
  try {
    const list = object(await response.json()).data
    if (!Array.isArray(list)) throw new TypeError('no model list')
    entries = array(list).map(object)
  } catch {
    // not a model list (an ordinary web page answers 200 too): one tiny completion decides
    return completionTest(config, signal)
  }
  // an id that repeats the key is never offered as a suggestion (it would show the key)
  const secret = secretOf(config)
  const models = entries
    .map((entry) => string(entry.id))
    .filter((id) => id && !(secret && id.includes(secret)))
  // a list naming no model is no model list either
  if (!models.length) return completionTest(config, signal)
  // a model list can be public: only a completion shows that the key itself works
  const answered = await completionTest(config, signal)
  if (!answered.ok) return answered
  const entry = entries.find((e) => e.id === config.model)
  const pictures = entry && picturesOf(entry)
  return {
    ok: true,
    listed: !!entry,
    ...(pictures === undefined ? {} : { pictures }),
    models,
  }
}

async function completionTest(
  config: AiConfiguration,
  signal?: AbortSignal,
): Promise<ConnectionTest> {
  try {
    await complete(
      config,
      { system: 'Answer with one word.', messages: [{ role: 'user', text: 'Hi' }], maxTokens: 16 },
      { fetch: testFetch, ...(signal ? { signal } : {}) },
    )
    return { ok: true, listed: true }
  } catch (error) {
    return { ok: false, problem: error instanceof ProviderError ? error.problem : 'unreachable' }
  }
}
