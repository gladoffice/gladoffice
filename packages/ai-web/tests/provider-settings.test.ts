// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildRequest } from '../src/client'
import { readProviderStream } from '../src/provider-stream'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import { pickProvider, providerEntries } from './provider-menu'
import {
  EDITOR_THINKS,
  forgetConfiguration,
  getConfiguration,
  modelReadsPictures,
  setConfiguration,
  visionSibling,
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

describe('DeepSeek thinking follows the editor unless the configuration says always', () => {
  const thinking = (config: AiConfiguration, editorThinks?: boolean) =>
    body(config, { ...request, ...(editorThinks === undefined ? {} : { thinking: editorThinks }) })
      .thinking
  it('Auto thinks as the editor asks, and not without an editor', () => {
    expect(thinking(deepseek)).toEqual({ type: 'disabled' })
    expect(thinking(deepseek, true)).toEqual({ type: 'enabled' })
    expect(thinking(deepseek, false)).toEqual({ type: 'disabled' })
  })
  it('Always on and Always off win over the editor', () => {
    expect(thinking({ ...deepseek, thinking: true }, false)).toEqual({ type: 'enabled' })
    expect(thinking({ ...deepseek, thinking: false }, true)).toEqual({ type: 'disabled' })
  })
  it('thinks in Sheets, Docs, PDF, Code & Text, 3D, SVG and the viewers, not in Design, Slides, Website, Music or Audio', () => {
    expect(EDITOR_THINKS).toEqual({
      sheets: true,
      docs: true,
      pdf: true,
      text: true,
      artboard: false,
      music: false,
      scene3d: true,
      svg: true,
      audio: false,
      image: false,
      viewer: true,
    })
  })
  it('sends no thinking field to other endpoints and providers', () => {
    expect(body({ ...deepseek, baseUrl: 'https://openrouter.ai/api/v1' })).not.toHaveProperty(
      'thinking',
    )
    expect(body({ ...deepseek, provider: 'openai', thinking: true })).not.toHaveProperty('thinking')
  })
  it('keeps Always on and Always off through validation; Auto stores nothing', () => {
    expect(validateConfiguration({ ...deepseek, thinking: true }).thinking).toBe(true)
    expect(validateConfiguration({ ...deepseek, thinking: false }).thinking).toBe(false)
    expect(validateConfiguration(deepseek)).not.toHaveProperty('thinking')
  })
  it('the settings dialog offers Auto, Always on and Always off and keeps the old box', async () => {
    // the earlier box stored true only when ticked (Always on), nothing by default (Auto)
    for (const [saved, shown] of [
      [true, 'on'],
      [undefined, 'auto'],
      [false, 'off'],
    ] as const) {
      await setConfiguration({ ...deepseek, ...(saved === undefined ? {} : { thinking: saved }) })
      const { get } = await mount()
      const select = get<HTMLSelectElement>('thinking')
      expect([...select.options].map((o) => o.value)).toEqual(['auto', 'on', 'off'])
      expect(select.value).toBe(shown)
      dispose?.()
      document.body.replaceChildren()
    }
    const { get } = await mount()
    choose(get<HTMLSelectElement>('thinking'), 'off')
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(async () => expect((await getConfiguration())?.thinking).toBe(false))
    choose(get<HTMLSelectElement>('thinking'), 'auto')
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(async () => expect(await getConfiguration()).not.toHaveProperty('thinking'))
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
  // a label is too long for a native list (docs/spec/shell.md, Selects are our own)
  it('the submit button keeps its accent fill over the generic button rule (both themes)', async () => {
    const { root } = await mount()
    const css = [...root.querySelectorAll('style')].map((s) => s.textContent).join('\n')
    // the generic rule has zero specificity, so button[type=submit] decides the fill and the text colour
    expect(css).toContain(':where(button:not([role=option]):not([aria-haspopup])) {')
    expect(css).not.toMatch(/(^|[\s}])button:not\(\[role=option\]\)/)
    expect(css).toMatch(/button\[type=submit\] \{[^}]*background:var\(--accent/)
  })
  it('the provider menu is the shared Select', async () => {
    const { root, get } = await mount()
    expect(root.querySelector('select#provider')).toBeNull()
    const provider = get('provider')
    expect(provider.getAttribute('role')).toBe('combobox')
    expect(provider.closest('.menu-select')).not.toBeNull()
    expect(provider.getAttribute('aria-haspopup')).toBe('listbox')
    expect(provider.getAttribute('aria-label')).toBe(en.provider)
    expect(provider.textContent?.trim()).toBe('Anthropic')
    pickProvider(provider, 'prompt')
    expect(provider.textContent?.trim()).toBe(en.copyPromptProvider)
    expect(provider.getAttribute('aria-expanded')).toBe('false')
  })

  it('presets fill the base URL and suggest model ids', async () => {
    const { root, get } = await mount()
    const provider = get('provider')
    expect(providerEntries(provider).map((o) => o.label)).toEqual([
      'Anthropic',
      'OpenAI',
      'Google Gemini',
      'DeepSeek',
      'OpenRouter',
      en.customProvider,
      en.localAgent,
      en.copyPromptProvider,
    ])
    pickProvider(provider, 'deepseek')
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
    pickProvider(provider, 'openrouter')
    expect(get<HTMLInputElement>('endpoint').value).toBe('https://openrouter.ai/api/v1')
    expect(get('thinking-label').hidden).toBe(true)
    pickProvider(provider, 'custom')
    expect(get('endpoint-label').hidden).toBe(false)
  })

  it('a text-only DeepSeek model has a vision sibling', () => {
    // docs/spec/ai.md, Review before finishing, Vision proxy
    expect(visionSibling({ ...deepseek, model: 'deepseek-v4-pro' })).toEqual({
      ...deepseek,
      model: 'deepseek-flash',
      pictures: true,
    })
    // a model that reads pictures, or one the app does not know, has none
    expect(visionSibling(deepseek)).toBeNull()
    expect(visionSibling({ ...deepseek, model: 'my-model', pictures: false })).toBeNull()
    expect(
      visionSibling({ provider: 'anthropic', apiKey: 'k', model: 'claude-x', remember: false }),
    ).toBeNull()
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
    pickProvider(get('provider'), 'openai')
    expect(get('pictures-label').hidden).toBe(true)
    pickProvider(get('provider'), 'deepseek')
    expect(get('pictures-label').hidden).toBe(false)
    const model = get<HTMLInputElement>('model')
    model.value = 'deepseek-v4-pro'
    model.dispatchEvent(new Event('input'))
    expect(box.checked).toBe(false)
    model.value = 'deepseek-flash'
    model.dispatchEvent(new Event('input'))
    expect(box.checked).toBe(true)
    pickProvider(get('provider'), 'custom')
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
  it('a preset saves its own address even when the endpoint field is empty', async () => {
    const { get } = await mount()
    pickProvider(get('provider'), 'deepseek')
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
    expect(get('provider').textContent?.trim()).toBe('DeepSeek')
    expect(get<HTMLSelectElement>('thinking').value).toBe('on')
  })

  it('changing the provider keeps the key', async () => {
    const { get } = await mount()
    get<HTMLInputElement>('key').value = 'typed-key'
    get<HTMLInputElement>('model').value = 'gpt-x'
    pickProvider(get('provider'), 'deepseek')
    expect(get<HTMLInputElement>('key').value).toBe('typed-key')
    expect(get<HTMLInputElement>('model').value).toBe('')
  })

  it('a saved key is cleared once the address points to another origin', async () => {
    await setConfiguration({
      provider: 'custom',
      apiKey: 'saved-key',
      model: 'm',
      baseUrl: 'https://llm.example/v1',
      remember: false,
    })
    const { get } = await mount()
    const key = get<HTMLInputElement>('key')
    const endpoint = get<HTMLInputElement>('endpoint')
    expect(key.value).toBe('saved-key')
    // another path on the same origin keeps it
    endpoint.value = 'https://llm.example/api/v2'
    endpoint.dispatchEvent(new Event('input'))
    expect(key.value).toBe('saved-key')
    // another host clears it, and coming back does not restore it
    endpoint.value = 'https://other.example/v1'
    endpoint.dispatchEvent(new Event('input'))
    expect(key.value).toBe('')
    endpoint.value = 'https://llm.example/v1'
    endpoint.dispatchEvent(new Event('input'))
    expect(key.value).toBe('')
    // another provider clears a saved key too
    await setConfiguration({ provider: 'openai', apiKey: 'saved-key', model: 'm', remember: false })
    dispose?.()
    const again = await mount()
    pickProvider(again.get('provider'), 'anthropic')
    expect(again.get<HTMLInputElement>('key').value).toBe('')
    await forgetConfiguration()
  })

  it('a saved key is bound to its origin whatever path the dialog took', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    const sentKeys = () =>
      fetch.mock.calls.map(([url, init]) => {
        const headers = new Headers((init as RequestInit | undefined)?.headers)
        return `${String(url)} ${headers.get('authorization') ?? ''}${headers.get('x-goog-api-key') ?? ''}${headers.get('x-api-key') ?? ''}`
      })
    // a pasted key with a trailing space: Save trims what it stores
    await setConfiguration({ provider: 'openai', apiKey: 'saved-key', model: 'm', remember: false })
    const { get } = await mount()
    const key = get<HTMLInputElement>('key')
    key.value = 'saved-key '
    key.dispatchEvent(new Event('input'))
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.savedSession))
    // Copy prompt saved in between, then another provider tested
    pickProvider(get('provider'), 'prompt')
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() =>
      expect(getConfiguration()).resolves.toMatchObject({ provider: 'prompt' }),
    )
    pickProvider(get('provider'), 'gemini')
    get<HTMLInputElement>('model').value = 'gemini-x'
    get('test').click()
    await vi.waitFor(() => expect(get('settings-status').textContent).not.toBe(en.testing))
    expect(key.value).toBe('')
    expect(sentKeys().join('\n')).not.toContain('saved-key')
  })

  it('a typed key is bound to its origin the moment Save is pressed, before storage answers', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    const { get } = await mount()
    pickProvider(get('provider'), 'openai')
    get<HTMLInputElement>('model').value = 'gpt-x'
    const key = get<HTMLInputElement>('key')
    key.value = 'typed-key'
    key.dispatchEvent(new Event('input'))
    // storage never answers: the session configuration is installed, the save still pending
    store.set.mockReturnValueOnce(new Promise(() => {}))
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    pickProvider(get('provider'), 'gemini')
    get<HTMLInputElement>('model').value = 'gemini-x'
    get('test').click()
    await vi.waitFor(() => expect(get('settings-status').textContent).not.toBe(en.testing))
    expect(key.value).toBe('')
    const sent = fetch.mock.calls.map(([, init]) =>
      JSON.stringify([...new Headers((init as RequestInit | undefined)?.headers)]),
    )
    expect(sent.join('\n')).not.toContain('typed-key')
  })

  it('an older save that fails never unbinds the key a later save bound', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    const { get } = await mount()
    pickProvider(get('provider'), 'openai')
    get<HTMLInputElement>('model').value = 'gpt-x'
    get<HTMLInputElement>('remember').checked = true
    const key = get<HTMLInputElement>('key')
    key.value = 'typed-key'
    key.dispatchEvent(new Event('input'))
    let failFirst!: (error: Error) => void
    store.set.mockReturnValueOnce(new Promise((_, reject) => (failFirst = reject)))
    store.set.mockResolvedValueOnce(undefined)
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.savedRemembered))
    failFirst(new Error('disk full'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    pickProvider(get('provider'), 'gemini')
    get<HTMLInputElement>('model').value = 'gemini-x'
    get('test').click()
    await vi.waitFor(() => expect(get('settings-status').textContent).not.toBe(en.testing))
    expect(key.value).toBe('')
    const sent = fetch.mock.calls.map(([, init]) =>
      JSON.stringify([...new Headers((init as RequestInit | undefined)?.headers)]),
    )
    expect(sent.join('\n')).not.toContain('typed-key')
  })

  it('says nothing is sent until Send when saved for the session', async () => {
    const { get } = await mount()
    pickProvider(get('provider'), 'openai')
    get<HTMLInputElement>('model').value = 'gpt-x'
    get<HTMLInputElement>('key').value = 'k'
    get('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.savedSession))
    expect(en.savedSession).not.toMatch(/network request/i)
    expect(en.help_custom).not.toMatch(/OPTIONS|preflight|CORS/)
  })
})
