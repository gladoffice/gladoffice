// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'
import type { agentPanelErrorKey } from './agent-panel'

export interface ProviderAsk {
  system: string
  text: string
  image?: { base64: string; mime: string } | undefined
}

/** A request that failed, its message in the interface language. */
export class AskProviderError extends Error {}

/**
 * One request to the user's own provider, loaded only when asked. A failure is told in
 * the UI language with the AI panel's own messages; the provider's text never shows. `at`:
 * the settings' generation at the click; a change since sends nothing.
 */
export async function askProvider(
  ask: ProviderAsk | (() => ProviderAsk | Promise<ProviderAsk>),
  { lang, at, signal }: { lang: Lang; at?: number | undefined; signal?: AbortSignal | undefined },
): Promise<string> {
  const { complete, getAgentAccess, withUsableConfiguration, ProviderError } =
    await import('./index')
  let reply: string | null
  try {
    // only a usable configuration, the one of the click; a settings change aborts the request
    reply = await withUsableConfiguration(async (config, changed) => {
      if (at !== undefined && getAgentAccess().generation !== at) return null
      const request = typeof ask === 'function' ? await ask() : ask
      const { text, image } = request
      const messages = [{ role: 'user' as const, text, ...(image ? { images: [image] } : {}) }]
      // a reasoning model spends much of it thinking before the answer
      const body = { system: request.system, messages, maxTokens: 32_000 }
      const either = signal ? AbortSignal.any([changed, signal]) : changed
      return (await complete(config, body, { signal: either })).text
    })
  } catch (error) {
    signal?.throwIfAborted()
    const { agentPanelErrorKey } = await import('./agent-panel')
    throw await failure(
      lang,
      agentPanelErrorKey(error instanceof ProviderError ? error.kind : null),
    )
  }
  if (reply === null) throw await failure(lang, 'providerUnavailable')
  return reply
}

async function failure(
  lang: Lang,
  key: 'providerUnavailable' | ReturnType<typeof agentPanelErrorKey>,
) {
  const { createAgentPanelLocale } = await import('./agent-panel-locale')
  const strings = createAgentPanelLocale()
  await strings.changeLanguage(lang)
  return new AskProviderError(strings.snapshot.strings[key])
}
