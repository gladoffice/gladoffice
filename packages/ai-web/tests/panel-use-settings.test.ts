// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Use these settings runs the connection test first and saves whether it passed (docs/spec/ai.md,
// Use these settings runs the connection test).
import { afterEach, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import {
  forgetConfiguration,
  getConfiguration,
  KEY_HELD_BY_SHELL,
  setConfiguration,
} from '../src/settings'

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
async function mount(onReady?: (first: boolean) => void) {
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
  type(get<HTMLInputElement>('key'), 'sk-test')
}
/** What a browser does when the user types or pastes: beforeinput, the edit, input. */
function type(field: HTMLInputElement, value: string, at = field.value.length) {
  field.dispatchEvent(new Event('beforeinput'))
  const caret = Math.min(at, field.value.length)
  field.value = field.value.slice(0, caret) + value + field.value.slice(caret)
  field.dispatchEvent(new Event('input'))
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

it('onReady fires on every pass, first only when no usable configuration existed before', async () => {
  vi.stubGlobal('fetch', answer(200))
  const onReady = vi.fn()
  const get = await mount(onReady)
  await fill(get)
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(onReady).toHaveBeenCalledTimes(1))
  expect(onReady).toHaveBeenLastCalledWith(true)
  // usable already: a second save passes without the offer
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(onReady).toHaveBeenCalledTimes(2))
  expect(onReady).toHaveBeenLastCalledWith(false)
  // Copy prompt is usable without a test; after an unverified key it is offered again
  await setConfiguration({ provider: 'openai', apiKey: 'k', model: 'gpt-x', remember: false })
  const provider = get<HTMLSelectElement>('provider')
  provider.value = 'prompt'
  provider.dispatchEvent(new Event('change'))
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(onReady).toHaveBeenCalledTimes(3))
  expect(onReady).toHaveBeenLastCalledWith(true)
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
  // the model list on GET, the test's tiny completion on POST
  const list = { data: [{ id: 'vision-1', input_modalities: ['text', 'image'] }] }
  const reply = { choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] }
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (_url: string, init?: RequestInit) =>
        new Response(JSON.stringify(init?.method === 'POST' ? reply : list), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    ),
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

it('the form that saved a typed key holds only its placeholder afterwards', async () => {
  vi.stubGlobal('fetch', answer(200))
  const get = await mount()
  await fill(get)
  get<HTMLInputElement>('remember').checked = true
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(async () => expect((await getConfiguration())?.verified).toBe(true))
  expect(get<HTMLInputElement>('key').value).toBe(KEY_HELD_BY_SHELL)
})

it('a save that commits while a Test started still leaves only the placeholder; a newer edit stays', async () => {
  vi.stubGlobal('fetch', answer(200))
  const get = await mount()
  await fill(get)
  get<HTMLInputElement>('remember').checked = true
  // storage acknowledges the remembered key only when released
  let release!: () => void
  store.set.mockImplementationOnce(() => new Promise<void>((done) => (release = done)))
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(release).toBeDefined())
  get('test').click()
  release()
  await vi.waitFor(() => expect(get<HTMLInputElement>('key').value).toBe(KEY_HELD_BY_SHELL))
  // a replacement typed while a save is pending stays as typed
  let releaseAgain!: () => void
  store.set.mockImplementationOnce(() => new Promise<void>((done) => (releaseAgain = done)))
  await fill(get)
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(releaseAgain).toBeDefined())
  const key = get<HTMLInputElement>('key')
  key.value = ''
  type(key, 'sk-newer')
  releaseAgain()
  await new Promise((done) => setTimeout(done, 20))
  expect(get<HTMLInputElement>('key').value).toBe('sk-newer')
})

it('typing into the held key starts a new key: the placeholder goes', async () => {
  await setConfiguration({
    provider: 'openai',
    apiKey: 'sk-saved',
    model: 'gpt-x',
    remember: false,
    verified: true,
  })
  const get = await mount()
  const field = get<HTMLInputElement>('key')
  type(field, 'x')
  expect(field.value).toBe('x')
})

it('a key pasted into the middle of the held key replaces it whole', async () => {
  await setConfiguration({
    provider: 'openai',
    apiKey: 'sk-saved',
    model: 'gpt-x',
    remember: false,
    verified: true,
  })
  const get = await mount()
  const field = get<HTMLInputElement>('key')
  type(field, 'sk-pasted', KEY_HELD_BY_SHELL.length / 2)
  expect(field.value).toBe('sk-pasted')
  // an edit no beforeinput announced leaves no part of the placeholder behind
  field.value = KEY_HELD_BY_SHELL
  field.dispatchEvent(new Event('input'))
  field.value = `${KEY_HELD_BY_SHELL.slice(0, 5)}sk-x${KEY_HELD_BY_SHELL.slice(5)}`
  field.dispatchEvent(new Event('input'))
  expect(field.value).toBe('')
})

it('another provider or address empties the key field, typed or saved', async () => {
  vi.stubGlobal('fetch', answer(200))
  const get = await mount()
  await fill(get)
  const provider = get<HTMLSelectElement>('provider')
  provider.value = 'gemini'
  provider.dispatchEvent(new Event('change'))
  expect(get<HTMLInputElement>('key').value).toBe('')
  // a custom address: typing another origin empties it too
  provider.value = 'custom'
  provider.dispatchEvent(new Event('change'))
  const endpoint = get<HTMLInputElement>('endpoint')
  endpoint.value = 'http://localhost:8080/v1'
  endpoint.dispatchEvent(new Event('input'))
  type(get<HTMLInputElement>('key'), 'local-key')
  endpoint.value = 'http://localhost:8080/v1/'
  endpoint.dispatchEvent(new Event('input'))
  expect(get<HTMLInputElement>('key').value).toBe('local-key')
  endpoint.value = 'http://example.test/v1'
  endpoint.dispatchEvent(new Event('input'))
  expect(get<HTMLInputElement>('key').value).toBe('')
})

it('a key saved and then edited during the save never reaches another provider', async () => {
  const fetch = answer(200)
  vi.stubGlobal('fetch', fetch)
  const get = await mount()
  const key = get<HTMLInputElement>('key')
  await fill(get)
  type(key, ' ')
  let release!: () => void
  store.set.mockImplementationOnce(() => new Promise<void>((done) => (release = done)))
  get<HTMLInputElement>('remember').checked = true
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(release).toBeDefined())
  // the trailing space removed while the save waits: the field keeps the raw key
  key.value = 'sk-test'
  key.dispatchEvent(new Event('input'))
  release()
  await vi.waitFor(async () => expect((await getConfiguration())?.verified).toBe(true))
  const provider = get<HTMLSelectElement>('provider')
  provider.value = 'gemini'
  provider.dispatchEvent(new Event('change'))
  get<HTMLInputElement>('model').value = 'gemini-x'
  expect(key.value).toBe('')
  const before = fetch.mock.calls.length
  get('test').click()
  await vi.waitFor(() => expect(get('settings-status').textContent).not.toBe(''))
  const sent = fetch.mock.calls.slice(before).map((call) => JSON.stringify(call))
  expect(sent.join('\n')).not.toContain('sk-test')
})

it('the key field never holds a saved key, and Forget empties it', async () => {
  await setConfiguration({
    provider: 'openai',
    apiKey: 'sk-saved',
    model: 'gpt-x',
    remember: false,
    verified: true,
  })
  const get = await mount()
  expect(get<HTMLInputElement>('key').value).toBe(KEY_HELD_BY_SHELL)
  // forgotten (here, or in another window as onRevoked says): the field empties
  await forgetConfiguration()
  expect(get<HTMLInputElement>('key').value).toBe('')
})

it('Forget while a remembered save waits on storage leaves the field empty', async () => {
  vi.stubGlobal('fetch', answer(200))
  const get = await mount()
  await fill(get)
  get<HTMLInputElement>('remember').checked = true
  let release!: () => void
  store.set.mockImplementationOnce(() => new Promise<void>((done) => (release = done)))
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(release).toBeDefined())
  const forgetting = forgetConfiguration()
  release()
  await forgetting
  await new Promise((done) => setTimeout(done, 20))
  expect(get<HTMLInputElement>('key').value).toBe('')
})

it('Forget while a save reads the settings revision stops it before any request', async () => {
  const fetch = answer(200)
  vi.stubGlobal('fetch', fetch)
  const get = await mount()
  // a transactional store whose revision read the test releases
  const stored = new Map<string, unknown>()
  let releaseRead!: () => void
  store.get.mockImplementation(async (name: string, fallback: unknown) => {
    if (name === 'gladoffice.ai.revision') await new Promise<void>((done) => (releaseRead = done))
    return stored.has(name) ? stored.get(name) : fallback
  })
  Object.assign(store, {
    swap: vi.fn(async (name: string, expected: unknown, writes: Record<string, unknown>) => {
      if (!Object.is(stored.get(name), expected)) return false
      for (const [entry, value] of Object.entries(writes)) stored.set(entry, value)
      return true
    }),
  })
  await fill(get)
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(() => expect(releaseRead).toBeDefined())
  get('forget').click()
  releaseRead()
  await new Promise((done) => setTimeout(done, 20))
  expect(fetch).not.toHaveBeenCalled()
  delete (store as { swap?: unknown }).swap
})
