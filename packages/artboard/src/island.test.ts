// SPDX-License-Identifier: Apache-2.0
// Generate semantic code asks the user's own AI provider (docs/spec/editors.md, Website & App).
import { ProviderError } from '@gladoffice/ai-web'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLang } from './i18n'

const ai = vi.hoisted(() => ({
  config: null as object | null,
  complete: vi.fn(),
}))
vi.mock('@gladoffice/ai-web', async (original) => ({
  ...(await original<object>()),
  getConfiguration: async () => ai.config,
  complete: ai.complete,
}))

const { askAi } = await import('./island')
const request = { system: 'system', text: 'text' }

beforeEach(() => {
  ai.config = { provider: 'anthropic' }
  ai.complete.mockReset()
})
afterEach(() => setLang('en'))

it('AI failures in Generate semantic code are told in the UI language, never the provider’s text', async () => {
  ai.config = null
  await expect(askAi(request)).rejects.toThrow(
    'Configure a provider in settings to send a new request.',
  )
  ai.config = { provider: 'anthropic' }
  ai.complete.mockRejectedValue(new ProviderError('unauthorized', 'Provider returned HTTP 401.'))
  await expect(askAi(request)).rejects.toThrow(/rejected the API key/)
  await setLang('de')
  const german = await askAi(request).catch((error: Error) => error.message)
  expect(german).not.toMatch(/API key|HTTP 401/)
  expect(german.length).toBeGreaterThan(0)
  ai.complete.mockResolvedValue({ text: '<html></html>' })
  await expect(askAi(request)).resolves.toBe('<html></html>')
})
