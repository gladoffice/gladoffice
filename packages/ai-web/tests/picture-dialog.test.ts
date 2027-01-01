// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/generated-pictures.md, What the user does: the one dialog of both features.
/// <reference types="vite/client" />
import { fireEvent } from '@testing-library/dom'
import { LANGS } from '@gladoffice/i18n'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { en as aiEn } from '../src/locales/en'
import aiFr from '../src/locales/fr'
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
  document.documentElement.lang = ''
})

const $ = <T extends HTMLElement = HTMLElement>(name: string) =>
  document.querySelector<T>(`[data-picture-${name}]`)
const type = (name: string, value: string) => fireEvent.input($(name)!, { target: { value } })
const press = (name: string) => fireEvent.click($(name)!)
/** a promise in an object, so that awaiting this does not await the picture */
const opened = async (name: Name, ask: Parameters<typeof askPicture>[0] = {}) => {
  await setConfiguration(configurationOf(name) as AiConfiguration)
  const picture = askPicture(ask)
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

it('a language switch reaches the open dialog and what it says went wrong', async () => {
  const { picture } = await opened('openai')
  await type('prompt', 'something')
  fetched.mockResolvedValueOnce(json({ error: { message: 'slow down' } }, 429))
  await press('generate')
  await vi.waitFor(() => expect($('failure')!.textContent).toBe(aiEn.problem_rateLimit))
  document.documentElement.lang = 'fr'
  await vi.waitFor(() => expect($('dialog')!.textContent).toContain('Générer une image'))
  await vi.waitFor(() => expect($('failure')!.textContent).toBe(aiFr.problem_rateLimit))
  expect($<HTMLTextAreaElement>('prompt')!.value).toBe('something')
  await press('cancel')
  expect(await picture).toBeNull()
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
  const said = $('said')!
  expect([said.role, said.textContent]).toEqual(['status', ''])
  await press('generate')
  await vi.waitFor(() => expect(signal).toBeTruthy())
  expect($('working')!.textContent).toContain('may still charge you')
  expect(said.textContent!.trim()).toBe('Generating the picture…')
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

it('one picture is the default, and several come to choose from', async () => {
  const urls = { createObjectURL: vi.fn(), revokeObjectURL: vi.fn() }
  let made = 0
  urls.createObjectURL.mockImplementation(() => `blob:${++made}`)
  Object.assign(URL, urls)
  const PNG = (tail: string) => ({ b64_json: btoa(`\x89PNG\r\n\x1a\n${tail}`) })
  const { picture } = await opened('openai')
  expect(document.querySelector<HTMLInputElement>('[data-picture-count="1"]')!.checked).toBe(true)
  expect($('each')!.textContent).toBe('OpenAI charges you for each picture.')
  await type('prompt', 'a red kite')
  await fireEvent.click(document.querySelector('[data-picture-count="4"]')!)
  expect(fetched).not.toHaveBeenCalled()
  // the provider sends fewer
  fetched.mockResolvedValueOnce(json({ data: [PNG('a'), PNG('bb'), PNG('ccc')] }))
  await press('generate')
  await vi.waitFor(() => expect($('choice')).not.toBeNull())
  expect(JSON.parse(String(fetched.mock.calls[0]![1].body)).n).toBe(4)
  const offered = [...$('choice')!.querySelectorAll('button')]
  expect(offered.map((button) => button.querySelector('img')!.alt)).toEqual([
    'Picture 1',
    'Picture 2',
    'Picture 3',
  ])
  expect(document.activeElement).toBe(offered[0])
  expect($('generate')).toBeNull()
  // only Cancel drops what was paid for, and the line says so
  expect($('dialog')!.textContent).toContain('Cancel drops them all')
  expect(document.querySelector('[data-close]')).toBeNull()
  await fireEvent.keyDown(offered[0]!, { key: 'Escape' })
  const dialog = $<HTMLDialogElement>('dialog')!
  dialog.open = false
  await fireEvent(dialog, new Event('close'))
  expect(dialog.open).toBe(true)
  expect($('choice')).not.toBeNull()
  await fireEvent.click(offered[1]!)
  expect(await picture).toMatchObject({ prompt: 'a red kite', changed: false })
  expect((await picture)!.blob.size).toBe(10)
  expect(urls.revokeObjectURL.mock.calls.flat()).toEqual(['blob:1', 'blob:2', 'blob:3'])
  expect(fetched).toHaveBeenCalledTimes(1)
})

it('a provider without a number of pictures, and a fill, offer one only', async () => {
  const gemini = await opened('gemini')
  expect($('each')).toBeNull()
  await press('cancel')
  await gemini.picture
  const fill = await opened('openai', { aspect: 1, fill: async () => ({}) as never })
  expect($('each')).toBeNull()
  await press('cancel')
  await fill.picture
})

it('the picture there is read and sent only when the user asks to change it', async () => {
  const image = vi.fn(async () => 'data:image/png;base64,THERE')
  const first = await opened('openai', { aspect: 1, image })
  expect($('cost')!.textContent).not.toContain('picture that is there')
  await type('prompt', 'a red kite')
  fetched.mockResolvedValueOnce(answerOf('openai'))
  await press('generate')
  expect(await first.picture).toMatchObject({ changed: false })
  expect(image).not.toHaveBeenCalled()
  expect(String(fetched.mock.calls[0]![1].body)).not.toContain('THERE')

  const second = await opened('openai', { aspect: 1, image })
  await type('prompt', 'make it night')
  await press('change')
  expect($('cost')!.textContent).toContain('without its filters and shape, to OpenAI')
  expect(image).not.toHaveBeenCalled()
  // a picture that cannot be read sends nothing and keeps the description
  image.mockRejectedValueOnce(new Error('tainted'))
  await press('generate')
  await vi.waitFor(() => expect($('failure')!.textContent).toContain('nothing was sent'))
  expect(fetched).toHaveBeenCalledTimes(1)
  fetched.mockResolvedValueOnce(answerOf('openai'))
  await press('generate')
  expect(await second.picture).toMatchObject({ prompt: 'make it night', changed: true })
  expect(String(fetched.mock.calls[1]![1].body)).toContain('THERE')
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
