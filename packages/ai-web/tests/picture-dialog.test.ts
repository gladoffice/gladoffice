// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/generated-pictures.md, What the user does: the one dialog of both features.
/// <reference types="vite/client" />
import { fireEvent } from '@testing-library/dom'
import { LANGS } from '@gladoffice/i18n'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { askPicture } from '../src/picture-dialog'
import { en } from '../src/picture-locales/en'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import type { AiConfiguration } from '../src/types'
import { answerOf, configurationOf, json, type Name } from './picture-provider'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
beforeEach(() => {
  vi.stubGlobal('fetch', fetched)
  // jsdom has no modal dialogs
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
})
afterEach(async () => {
  vi.unstubAllGlobals()
  fetched.mockReset()
  localStorage.clear()
  await forgetConfiguration()
  document.body.replaceChildren()
})

const $ = <T extends HTMLElement = HTMLElement>(name: string) =>
  document.querySelector<T>(`[data-picture-${name}]`)
const type = (name: string, value: string) => fireEvent.input($(name)!, { target: { value } })
const press = (name: string) => fireEvent.click($(name)!)
/** a promise in an object, so that awaiting this does not await the picture */
const opened = async (name: Name, ask: Parameters<typeof askPicture>[0] = {}) => {
  await setConfiguration(configurationOf(name) as AiConfiguration)
  const picture = askPicture({ lang: 'en', ...ask })
  await vi.waitFor(() => expect($('dialog')).not.toBeNull())
  return { picture }
}

it('nothing is sent before Generate, and the dialog names the provider and the cost', async () => {
  const { picture } = await opened('gemini')
  expect($('cost')!.textContent).toContain('Google Gemini')
  expect($('cost')!.textContent).toContain('charges you')
  expect($<HTMLButtonElement>('generate')!.disabled).toBe(true)
  await type('prompt', ' a red kite ')
  await fireEvent.click(document.querySelector('[data-picture-shape="square"]')!)
  expect(fetched).not.toHaveBeenCalled()
  fetched.mockResolvedValueOnce(answerOf('gemini'))
  await press('generate')
  expect(await picture).toMatchObject({
    prompt: 'a red kite',
    by: 'Google Gemini',
    model: 'gemini-nano-banana-3',
  })
  expect(JSON.parse(String(fetched.mock.calls[0]![1].body)).response_format.aspect_ratio).toBe(
    '1:1',
  )
  expect($('dialog')).toBeNull()
})

it('a failure keeps the description, and the next try can succeed', async () => {
  const { picture } = await opened('openai', { aspect: 1 })
  expect(document.querySelector('[data-picture-shape]')).toBeNull()
  await type('prompt', 'something')
  fetched.mockResolvedValueOnce(json({ error: { code: 'moderation_blocked' } }, 400))
  await press('generate')
  await vi.waitFor(() => expect($('failure')!.textContent).toContain('OpenAI refused'))
  expect($<HTMLTextAreaElement>('prompt')!.value).toBe('something')
  fetched.mockResolvedValueOnce(json({ error: { message: 'secret words' } }, 429))
  await press('generate')
  await vi.waitFor(() => expect($('failure')!.textContent).not.toContain('refused'))
  await vi.waitFor(() => expect($('failure')!.textContent).not.toBe(''))
  expect($('failure')!.textContent).not.toContain('secret words')
  fetched.mockResolvedValueOnce(answerOf('openai'))
  await press('generate')
  expect(await picture).not.toBeNull()
})

it('Cancel stops the request and answers nothing', async () => {
  const { picture } = await opened('openai')
  await type('prompt', 'something')
  let signal: AbortSignal | null | undefined
  fetched.mockImplementationOnce(
    (_url, init) =>
      new Promise((_, reject) => {
        signal = init.signal
        signal!.addEventListener('abort', () => reject(signal!.reason as Error))
      }),
  )
  await press('generate')
  await vi.waitFor(() => expect(signal).toBeTruthy())
  expect($('working')!.textContent).toContain('may still charge you')
  await press('cancel')
  expect(await picture).toBeNull()
  expect(signal!.aborted).toBe(true)
  expect($('dialog')).toBeNull()
})

it('the model id is remembered for its provider', async () => {
  const first = await opened('openai')
  expect($<HTMLInputElement>('model')!.value).toBe('gpt-image-2.6-sunburst')
  await type('prompt', 'x')
  await type('model', 'gpt-image-2.6-flare')
  fetched.mockResolvedValueOnce(answerOf('openai'))
  await press('generate')
  expect(await first.picture).toMatchObject({ model: 'gpt-image-2.6-flare' })
  // a request that was cancelled or failed changes nothing
  const failed = await opened('openai')
  await type('prompt', 'x')
  await type('model', 'no-such-model')
  fetched.mockResolvedValueOnce(json({ error: { message: 'no' } }, 404))
  await press('generate')
  await vi.waitFor(() => expect($('failure')!.textContent).not.toBe(''))
  await press('cancel')
  await failed.picture
  for (const [name, model] of [
    ['openrouter', 'openai/gpt-image-2.6-sunburst'],
    ['openai', 'gpt-image-2.6-flare'],
  ] as const) {
    const next = await opened(name)
    expect($<HTMLInputElement>('model')!.value).toBe(model)
    await press('cancel')
    await next.picture
  }
})

it('without a provider that makes pictures no dialog opens', async () => {
  expect(await askPicture()).toBeNull()
  expect($('dialog')).toBeNull()
})

it('every language has every key and placeholder', async () => {
  const files = import.meta.glob<{ default: Record<string, string> }>('../src/picture-locales/*.ts')
  const marks = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort()
  for (const lang of LANGS.filter((l) => l !== 'en')) {
    const words = (await files[`../src/picture-locales/${lang}.ts`]!()).default
    expect(Object.keys(words).sort(), lang).toEqual(Object.keys(en).sort())
    for (const [key, text] of Object.entries(en))
      expect(marks(words[key]!), `${lang}:${key}`).toEqual(marks(text))
  }
})
