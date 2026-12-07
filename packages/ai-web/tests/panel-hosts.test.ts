// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The hosts the page may connect to, in the AI settings (docs/spec/architecture.md,
// Connections narrowed at startup).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import { forgetConfiguration } from '../src/settings'
import { pickProvider } from './provider-menu'
import { ADDED_HOSTS_KEY, APPLIED_SOURCES_KEY, CONNECT_LOOPBACK } from '../src/connect-hosts'

const store = vi.hoisted(() => ({ get: vi.fn(async () => null), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
type Host = typeof globalThis & { [APPLIED_SOURCES_KEY]?: string[] }

let dispose: (() => void) | undefined
afterEach(async () => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  delete (globalThis as Host)[APPLIED_SOURCES_KEY]
  localStorage.clear()
  vi.restoreAllMocks()
  await forgetConfiguration()
})

async function mount(applied?: string[]) {
  if (applied) (globalThis as Host)[APPLIED_SOURCES_KEY] = applied
  const container = document.body.appendChild(document.createElement('div'))
  dispose = (await mountAiPanel(container)).dispose
  return container.firstElementChild!.shadowRoot!
}
const APPLIED = ["'self'", 'blob:', 'https://api.anthropic.com', ...CONNECT_LOOPBACK]

function fillCustom(root: ShadowRoot, url: string) {
  const set = (id: string, value: string) => {
    const input = root.getElementById(id) as HTMLInputElement
    input.value = value
    input.dispatchEvent(new Event('input'))
  }
  pickProvider(root.getElementById('provider')!, 'custom')
  set('endpoint', url)
  set('model', 'some-model')
  set('key', 'k')
}

describe('hosts in the AI settings', () => {
  it('a custom endpoint on a host the page does not allow says to add it and reload', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
    const root = await mount(APPLIED)
    fillCustom(root, 'https://api.groq.com/openai/v1')
    const status = root.getElementById('settings-status')!
    const expected = en.hostNotAllowed.replace('{host}', 'https://api.groq.com')
    ;(root.getElementById('test') as HTMLButtonElement).click()
    await vi.waitFor(() => expect(status.textContent).toBe(expected))
    expect(fetch).not.toHaveBeenCalled()
    root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(status.textContent).toContain(expected))
    // a local server is allowed (Use these settings tests it first)
    fetch.mockImplementation(provider)
    fillCustom(root, 'http://127.0.0.1:1234/v1')
    root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(status.textContent).toContain(en.savedSession))
  })

  it('the hosts field saves valid hosts in this browser and says they need a reload', async () => {
    localStorage.setItem(ADDED_HOSTS_KEY, JSON.stringify(['https://old.example']))
    const root = await mount(APPLIED)
    const field = root.getElementById('hosts') as HTMLTextAreaElement
    expect(field.closest('[hidden]')).toBeNull()
    expect(field.value).toBe('https://old.example')
    expect(root.textContent).toContain(en.hostsNote)
    field.value = 'api.groq.com\nhttp://evil.example'
    field.dispatchEvent(new Event('change'))
    expect(JSON.parse(localStorage.getItem(ADDED_HOSTS_KEY)!)).toEqual(['https://api.groq.com'])
    expect(field.value).toBe('https://api.groq.com')
  })

  it('has no hosts field where the page is not narrowed (the desktop app)', async () => {
    const root = await mount()
    expect(root.getElementById('hosts')!.closest('[hidden]')).not.toBeNull()
    vi.spyOn(globalThis, 'fetch').mockImplementation(provider)
    fillCustom(root, 'https://api.groq.com/openai/v1')
    root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
    const status = root.getElementById('settings-status')!
    await vi.waitFor(() => expect(status.textContent).toContain(en.savedSession))
  })
})
/** A model list naming the model the form asks for. */
function models() {
  return new Response(JSON.stringify({ data: [{ id: 'some-model' }] }), { status: 200 })
}
/** The test's tiny completion, which shows the key works (the list may be public). */
function answer() {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )
}
/** A provider: its model list on GET, its completion on POST. */
const provider = async (_url: unknown, init?: RequestInit) =>
  init?.method === 'POST' ? answer() : models()

describe('Test connection', () => {
  it('says the key and model work with a stub provider, and why not when they do not', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
    fetch
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [{ id: 'some-model', input_modalities: ['text', 'image'] }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(answer())
    const root = await mount()
    fillCustom(root, 'http://127.0.0.1:1234/v1')
    const status = root.getElementById('settings-status')!
    const test = root.getElementById('test') as HTMLButtonElement
    test.click()
    await vi.waitFor(() =>
      expect(status.textContent).toBe(
        `${en.testOk.replace('{model}', 'some-model')} ${en.testPictures}`,
      ),
    )
    // the endpoint's model list, then one tiny completion that shows the key works
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(String(fetch.mock.calls[0]![0])).toBe('http://127.0.0.1:1234/v1/models')
    expect(String(fetch.mock.calls[1]![0])).toBe('http://127.0.0.1:1234/v1/chat/completions')
    expect((root.getElementById('pictures') as HTMLInputElement).checked).toBe(true)
    expect(test.disabled).toBe(false)
    // a refused key says so (the model list, then the completion that decides)
    const refused = () => new Response('{"error":"bad key"}', { status: 401 })
    fetch.mockResolvedValueOnce(refused()).mockResolvedValueOnce(refused())
    test.click()
    await vi.waitFor(() => expect(status.textContent).toBe(en.problem_key))
    // a model the provider does not list says so
    fetch
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ id: 'other' }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(answer())
    test.click()
    await vi.waitFor(() =>
      expect(status.textContent).toBe(en.testModelMissing.replace('{model}', 'some-model')),
    )
  })
})
