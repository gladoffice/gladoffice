// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildRequest } from '../src/client'
import { readProviderStream } from '../src/provider-stream'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import {
  forgetConfiguration,
  getConfiguration,
  modelReadsPictures,
  setConfiguration,
  validateConfiguration,
} from '../src/settings'
import type { AiConfiguration, CompletionRequest } from '../src/types'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

const deepseek: AiConfiguration = {
  provider: 'custom',
  apiKey: 'private-test-value',
  model: 'deepseek-flash',
  baseUrl: 'https://api.deepseek.com',
  remember: false,
}
const request: CompletionRequest = { system: 's', messages: [{ role: 'user', text: 'hi' }] }
const body = (config: AiConfiguration, r = request) =>
  buildRequest(config, r).body as Record<string, unknown>

let dispose: (() => void) | undefined
afterEach(async () => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  await forgetConfiguration()
})
async function mount() {
  store.get.mockResolvedValue(null)
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container)).dispose
  const root = container.firstElementChild!.shadowRoot!
  return {
    root,
    get: <T extends HTMLElement>(id: string) => root.getElementById(id) as T,
  }
}
const choose = (select: HTMLSelectElement, value: string) => {
  select.value = value
  select.dispatchEvent(new Event('change'))
}

describe('DeepSeek thinking is off unless the configuration turns it on', () => {
  it('sends thinking disabled to DeepSeek by default and enabled when ticked', () => {
    expect(body(deepseek).thinking).toEqual({ type: 'disabled' })
    expect(body({ ...deepseek, thinking: true }).thinking).toEqual({ type: 'enabled' })
  })
  it('sends no thinking field to other endpoints and providers', () => {
    expect(body({ ...deepseek, baseUrl: 'https://openrouter.ai/api/v1' })).not.toHaveProperty(
      'thinking',
    )
    expect(body({ ...deepseek, provider: 'openai', thinking: true })).not.toHaveProperty('thinking')
  })
  it('keeps the setting through validation', () => {
    expect(validateConfiguration({ ...deepseek, thinking: true }).thinking).toBe(true)
    expect(validateConfiguration(deepseek)).not.toHaveProperty('thinking')
  })
  it('echoes reasoning_content on DeepSeek assistant turns and reads it from the stream', async () => {
    const withReasoning: CompletionRequest = {
      system: 's',
      messages: [
        { role: 'user', text: 'hi' },
        {
          role: 'assistant',
          text: '',
          reasoning: 'plan',
          toolCalls: [{ id: 'c1', name: 't', input: {} }],
        },
        { role: 'tool', results: [{ id: 'c1', name: 't', output: 'ok' }] },
      ],
    }
    const messages = body({ ...deepseek, thinking: true }, withReasoning).messages as Record<
      string,
      unknown
    >[]
    expect(messages[2]!.reasoning_content).toBe('plan')
    const other = body({ ...deepseek, baseUrl: 'https://example.com/v1' }, withReasoning)
      .messages as Record<string, unknown>[]
    expect(other[2]).not.toHaveProperty('reasoning_content')
    const sse = [
      { choices: [{ index: 0, delta: { reasoning_content: 'thin' } }] },
      { choices: [{ index: 0, delta: { reasoning_content: 'king' } }] },
      { choices: [{ index: 0, delta: { content: 'Hi' }, finish_reason: 'stop' }] },
    ]
      .map((e) => `data: ${JSON.stringify(e)}\n\n`)
      .join('')
    const completion = await readProviderStream(
      deepseek,
      new Response(`${sse}data: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } }),
      () => undefined,
    )
    expect(completion.text).toBe('Hi')
    expect(completion.reasoning).toBe('thinking')
  })
})

describe('a pasted chat/completions suffix is stripped', () => {
  it.each([
    'https://api.deepseek.com/chat/completions',
    'https://api.deepseek.com/chat/completions/',
    ' https://api.deepseek.com/ ',
  ])('%s', (baseUrl) => {
    expect(validateConfiguration({ ...deepseek, baseUrl }).baseUrl).toBe('https://api.deepseek.com')
  })
})

describe('AI settings dialog', () => {
  it('presets fill the base URL and suggest model ids', async () => {
    const { root, get } = await mount()
    const provider = get<HTMLSelectElement>('provider')
    expect([...provider.options].map((o) => o.textContent)).toEqual([
      'Anthropic',
      'OpenAI',
      'Google Gemini',
      'DeepSeek',
      'OpenRouter',
      en.customProvider,
    ])
    choose(provider, 'deepseek')
    expect(get<HTMLInputElement>('endpoint').value).toBe('https://api.deepseek.com')
    expect(get('endpoint-label').hidden).toBe(true)
    expect(get('thinking-label').hidden).toBe(false)
    const ids = [...root.querySelectorAll('#models option')].map((o) => o.getAttribute('value'))
    expect(ids).toEqual(['deepseek-flash', 'deepseek-v4-pro'])
    expect(root.querySelector('#models option')!.getAttribute('label')).toContain(
      en.modelReadsPictures,
    )
    get<HTMLInputElement>('model').value = 'deepseek-flash'
    get<HTMLInputElement>('key').value = 'private-test-value'
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(async () =>
      expect(await getConfiguration()).toMatchObject({
        provider: 'custom',
        baseUrl: 'https://api.deepseek.com',
      }),
    )
    choose(provider, 'openrouter')
    expect(get<HTMLInputElement>('endpoint').value).toBe('https://openrouter.ai/api/v1')
    expect(get('thinking-label').hidden).toBe(true)
    choose(provider, 'custom')
    expect(get('endpoint-label').hidden).toBe(false)
  })

  it('the configuration says whether the model reads pictures', async () => {
    expect(modelReadsPictures(deepseek)).toBe(true)
    expect(modelReadsPictures({ ...deepseek, model: 'deepseek-v4-pro' })).toBe(false)
    expect(modelReadsPictures({ ...deepseek, model: 'my-model' })).toBeUndefined()
    expect(modelReadsPictures({ ...deepseek, model: 'my-model', pictures: false })).toBe(false)
    expect(modelReadsPictures({ ...deepseek, model: 'my-model', pictures: true })).toBe(true)
    expect(modelReadsPictures({ provider: 'anthropic', model: 'claude-x' })).toBe(true)
    const { get } = await mount()
    const box = get<HTMLInputElement>('pictures')
    choose(get<HTMLSelectElement>('provider'), 'openai')
    expect(get('pictures-label').hidden).toBe(true)
    choose(get<HTMLSelectElement>('provider'), 'deepseek')
    expect(get('pictures-label').hidden).toBe(false)
    const model = get<HTMLInputElement>('model')
    model.value = 'deepseek-v4-pro'
    model.dispatchEvent(new Event('input'))
    expect(box.checked).toBe(false)
    model.value = 'deepseek-flash'
    model.dispatchEvent(new Event('input'))
    expect(box.checked).toBe(true)
    choose(get<HTMLSelectElement>('provider'), 'custom')
    get<HTMLInputElement>('endpoint').value = 'https://example.com/v1'
    model.value = 'local-vision'
    box.checked = true
    get<HTMLInputElement>('key').value = 'private-test-value'
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(async () =>
      expect(await getConfiguration()).toMatchObject({ model: 'local-vision', pictures: true }),
    )
  })

  // shell re-test 2026-11-05: the preset picked before the settings loaded left the hidden
  // address empty and Save said "Enter the service's full base URL"
  it("a preset saves its own address even when the endpoint field is empty", async () => {
    const { get } = await mount()
    const provider = get<HTMLSelectElement>('provider')
    provider.value = 'deepseek'
    get<HTMLInputElement>('endpoint').value = ''
    get<HTMLInputElement>('model').value = 'deepseek-flash'
    get<HTMLInputElement>('key').value = 'private-test-value'
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(async () =>
      expect(await getConfiguration()).toMatchObject({ baseUrl: 'https://api.deepseek.com' }),
    )
  })

  it('shows a saved DeepSeek configuration as the DeepSeek preset', async () => {
    await setConfiguration({ ...deepseek, thinking: true })
    const { get } = await mount()
    expect(get<HTMLSelectElement>('provider').value).toBe('deepseek')
    expect(get<HTMLInputElement>('thinking').checked).toBe(true)
  })

  it('changing the provider keeps the key', async () => {
    const { get } = await mount()
    get<HTMLInputElement>('key').value = 'typed-key'
    get<HTMLInputElement>('model').value = 'gpt-x'
    choose(get<HTMLSelectElement>('provider'), 'deepseek')
    expect(get<HTMLInputElement>('key').value).toBe('typed-key')
    expect(get<HTMLInputElement>('model').value).toBe('')
  })

  it('says nothing is sent until Send when saved for the session', async () => {
    const { get } = await mount()
    choose(get<HTMLSelectElement>('provider'), 'openai')
    get<HTMLInputElement>('model').value = 'gpt-x'
    get<HTMLInputElement>('key').value = 'k'
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.savedSession))
    expect(en.savedSession).not.toMatch(/network request/i)
    expect(en.help_custom).not.toMatch(/OPTIONS|preflight|CORS/)
  })
})
