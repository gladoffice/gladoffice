// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Use these settings runs the connection test first and saves whether it passed (docs/spec/ai.md,
// Use these settings runs the connection test).
import { afterEach, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import { forgetConfiguration, getConfiguration, setConfiguration } from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

let dispose: (() => void) | undefined
afterEach(async () => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  await forgetConfiguration()
})
async function mount(onReady?: () => void) {
  store.get.mockResolvedValue(null)
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container, onReady ? { onReady } : {})).dispose
  const root = container.firstElementChild!.shadowRoot!
  return <T extends HTMLElement>(id: string) => root.getElementById(id) as T
}
async function fill(get: Awaited<ReturnType<typeof mount>>, model = 'gpt-x') {
  const provider = get<HTMLSelectElement>('provider')
  provider.value = 'openai'
  provider.dispatchEvent(new Event('change'))
  get<HTMLInputElement>('model').value = model
  get<HTMLInputElement>('key').value = 'sk-test'
  get<HTMLInputElement>('key').dispatchEvent(new Event('input'))
}
const answer = (status: number, body: unknown = { id: 'gpt-x' }) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }))

it('Use these settings tests first and saves a passing key as verified', async () => {
  const fetch = answer(200)
  vi.stubGlobal('fetch', fetch)
  const get = await mount()
  await fill(get)
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(async () => expect((await getConfiguration())?.verified).toBe(true))
  // the test's request went to the provider's model, before the save
  expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(
    'https://api.openai.com/v1/models/gpt-x',
  )
  await vi.waitFor(() =>
    expect(get('settings-status').textContent).toContain(en.testOk.replace('{model}', 'gpt-x')),
  )
  expect(get('settings-status').textContent).toContain(en.savedSession)
})

it('a failing test saves the configuration unverified and names the problem', async () => {
  vi.stubGlobal('fetch', answer(401, { error: { message: 'bad key' } }))
  const get = await mount()
  await fill(get)
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(get('settings-status').textContent).toContain(en.notReady))
  const saved = await getConfiguration()
  expect(saved?.model).toBe('gpt-x')
  expect(saved?.verified).toBeUndefined()
  // the provider's own text never shows
  expect(get('settings-status').textContent).not.toContain('bad key')
})

it('onReady fires only when no usable configuration existed before', async () => {
  vi.stubGlobal('fetch', answer(200))
  const onReady = vi.fn()
  const get = await mount(onReady)
  await fill(get)
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(onReady).toHaveBeenCalledTimes(1))
  // usable already: a second save passes without the offer
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(get('settings-status').textContent).toContain(en.savedSession))
  await new Promise((done) => setTimeout(done, 20))
  expect(onReady).toHaveBeenCalledTimes(1)
  // Copy prompt is usable without a test; after an unverified key it is offered again
  await setConfiguration({ provider: 'openai', apiKey: 'k', model: 'gpt-x', remember: false })
  const provider = get<HTMLSelectElement>('provider')
  provider.value = 'prompt'
  provider.dispatchEvent(new Event('change'))
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(onReady).toHaveBeenCalledTimes(2))
})

it('a connection test still pending in an old form never saves after Forget', async () => {
  // a slow provider: the test answers only when released
  let release!: () => void
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((done) => {
          release = () => done(new Response(JSON.stringify({ id: 'gpt-x' }), { status: 200 }))
        }),
    ),
  )
  const old = await mount()
  const closeOld = dispose!
  await fill(old)
  old<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(old('settings-status').textContent).toBe(en.testing))
  // the dock closes and opens again: a new form, where the user forgets the key
  closeOld()
  const now = await mount()
  now('forget').click()
  await vi.waitFor(() => expect(now('settings-status').textContent).toBe(en.forgotten))
  release()
  await new Promise((done) => setTimeout(done, 20))
  expect(await getConfiguration()).toBeNull()
})

it('Forget during a pending test aborts it: no further request carries the key', async () => {
  // a custom endpoint whose /models answers late with 404: the test would go on to a completion
  let release!: () => void
  const fetch = vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((done, fail) => {
        init?.signal?.addEventListener('abort', () => fail(new DOMException('', 'AbortError')))
        release = () => done(new Response('', { status: 404 }))
      }),
  )
  vi.stubGlobal('fetch', fetch)
  const get = await mount()
  const provider = get<HTMLSelectElement>('provider')
  provider.value = 'custom'
  provider.dispatchEvent(new Event('change'))
  get<HTMLInputElement>('endpoint').value = 'https://llm.example/v1'
  get<HTMLInputElement>('model').value = 'm'
  get<HTMLInputElement>('key').value = 'sk-test'
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  get('forget').click()
  await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.forgotten))
  release()
  await new Promise((done) => setTimeout(done, 20))
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(await getConfiguration()).toBeNull()
})

it('a save from a test that ran while another window changed the settings is dropped', async () => {
  // the settings revision is shared storage: another window's Forget moves it
  let release!: () => void
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((done) => {
          release = () => done(new Response(JSON.stringify({ id: 'gpt-x' }), { status: 200 }))
        }),
    ),
  )
  const get = await mount()
  // a transactional store, shared with the other window
  const stored = new Map<string, unknown>()
  store.get.mockImplementation(async (key: string, fallback: unknown) =>
    stored.has(key) ? stored.get(key) : fallback,
  )
  const swap = vi.fn(async (key: string, expected: unknown, writes: Record<string, unknown>) => {
    if (!Object.is(stored.get(key), expected)) return false
    for (const [name, value] of Object.entries(writes)) stored.set(name, value)
    return true
  })
  Object.assign(store, { swap })
  await fill(get)
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.testing))
  // the other window forgets
  stored.set('gladoffice.ai.revision', 7)
  release()
  await new Promise((done) => setTimeout(done, 20))
  expect(await getConfiguration()).toBeNull()
  expect(stored.get('gladoffice.ai.configuration')).toBeUndefined()
  delete (store as { swap?: unknown }).swap
})

it('a failing test still says when the key could not be cleared from storage', async () => {
  vi.stubGlobal('fetch', answer(401))
  const get = await mount()
  await fill(get)
  // not remembered: clearing the stored key fails
  store.set.mockRejectedValueOnce(new Error('storage down'))
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(get('settings-status').textContent).toContain(en.notReady))
  expect(get('settings-status').textContent).toContain(en.sessionNotStored)
})

it('the picture support the test found is saved with the configuration', async () => {
  vi.stubGlobal(
    'fetch',
    answer(200, { data: [{ id: 'vision-1', input_modalities: ['text', 'image'] }] }),
  )
  const get = await mount()
  const provider = get<HTMLSelectElement>('provider')
  provider.value = 'custom'
  provider.dispatchEvent(new Event('change'))
  get<HTMLInputElement>('endpoint').value = 'https://llm.example/v1'
  get<HTMLInputElement>('model').value = 'vision-1'
  get<HTMLInputElement>('key').value = 'sk-test'
  get<HTMLInputElement>('pictures').checked = false
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(async () => expect((await getConfiguration())?.verified).toBe(true))
  expect((await getConfiguration())?.pictures).toBe(true)
})
