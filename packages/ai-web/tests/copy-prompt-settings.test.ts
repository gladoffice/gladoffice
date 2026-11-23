// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import { buildRequest } from '../src/client'
import {
  forgetConfiguration,
  getAgentAccess,
  getConfiguration,
  noEndpoint,
  setConfiguration,
} from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(async () => null), set: vi.fn(async () => {}) }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

let dispose: (() => void) | undefined
afterEach(async () => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  await forgetConfiguration()
})

it('the copy prompt provider hides model, key and Test and saves without a key', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container)).dispose
  const root = container.firstElementChild!.shadowRoot!
  const get = <T extends HTMLElement>(id: string) => root.getElementById(id) as T
  const provider = get<HTMLSelectElement>('provider')
  const option = [...provider.options].find((o) => o.value === 'prompt')
  expect(option?.textContent).toBe(en.copyPromptProvider)
  provider.value = 'prompt'
  provider.dispatchEvent(new Event('change'))
  expect(get('model-label').hidden).toBe(true)
  expect(get('key-label').hidden).toBe(true)
  expect(get('test').hidden).toBe(true)
  expect(get('acp-status').hidden).toBe(true)
  expect(get('provider-help').textContent).toBe(en.help_prompt)
  get<HTMLFormElement>('settings').requestSubmit()
  await vi.waitFor(async () =>
    expect(await getConfiguration()).toEqual({
      provider: 'prompt',
      apiKey: '',
      model: '',
      remember: false,
    }),
  )
  // another provider puts Test back
  provider.value = 'openai'
  provider.dispatchEvent(new Event('change'))
  expect(get('test').hidden).toBe(false)
  expect(get('key-label').hidden).toBe(false)
})

it('the copy prompt provider counts as configured and has no endpoint', async () => {
  await setConfiguration({ provider: 'prompt', apiKey: 'ignored', model: 'x', remember: false })
  expect(getAgentAccess().available).toBe(true)
  const configuration = await getConfiguration()
  expect(configuration).toMatchObject({ provider: 'prompt', apiKey: '', model: '' })
  expect(noEndpoint(configuration?.provider)).toBe(true)
  expect(noEndpoint('acp')).toBe(true)
  expect(noEndpoint('openai')).toBe(false)
  expect(noEndpoint(undefined)).toBe(false)
  expect(() => buildRequest(configuration!, { system: '', messages: [] })).toThrow()
})
