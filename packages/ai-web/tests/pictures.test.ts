// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/generated-pictures.md, Providers: each API's request, answer and errors.
import { afterEach, expect, it, vi } from 'vitest'
import {
  makePicture,
  nearestRatio,
  openAiSize,
  PictureError,
  pictureMaker,
  type PictureRequest,
} from '../src/pictures'
import { forgetConfiguration, providerMakes, setConfiguration } from '../src/settings'
import type { AiConfiguration } from '../src/types'
import { answerOf, configurationOf, json, PICTURE_KEY, type Name } from './picture-provider'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

const NAMES: Name[] = ['openai', 'gemini', 'openrouter']
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()

afterEach(async () => {
  vi.unstubAllGlobals()
  fetched.mockReset()
  await forgetConfiguration()
})

async function maker(name: Name) {
  vi.stubGlobal('fetch', fetched)
  await setConfiguration(configurationOf(name) as AiConfiguration)
  return (await pictureMaker())!
}
const request = (more: Partial<PictureRequest> = {}): PictureRequest => ({
  prompt: 'a red kite',
  model: 'the-model',
  aspect: 16 / 9,
  ...more,
})
const sent = () => {
  const [url, init] = fetched.mock.calls.at(-1)!
  return { url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) }
}
const problemOf = (made: Promise<unknown>) =>
  made.then(
    () => 'made',
    (error: unknown) => (error instanceof PictureError ? error.problem : String(error)),
  )
const never = new AbortController().signal

it('only OpenAI, Gemini and OpenRouter make pictures, and OpenRouter does not fill', () => {
  const makes = (more: object) =>
    providerMakes({ apiKey: 'k', model: 'm', remember: false, verified: true, ...more } as never)
  expect(makes({ provider: 'openai' })).toBe('fill')
  expect(makes({ provider: 'gemini' })).toBe('fill')
  expect(makes({ provider: 'custom', baseUrl: 'https://openrouter.ai/api/v1' })).toBe('pictures')
  expect(makes({ provider: 'custom', baseUrl: 'https://openrouter.ai.example/v1' })).toBe('none')
  expect(makes({ provider: 'custom', baseUrl: 'http://localhost:11434/v1' })).toBe('none')
  expect(makes({ provider: 'anthropic' })).toBe('none')
  expect(makes({ provider: 'prompt' })).toBe('none')
  expect(makes({ provider: 'openai', verified: false })).toBe('none')
  expect(providerMakes(null)).toBe('none')
})

it("each provider gets its own endpoint, one picture and the frame's shape", async () => {
  for (const name of NAMES) {
    const to = await maker(name)
    fetched.mockResolvedValueOnce(answerOf(name))
    const blob = await makePicture(to, request(), never)
    expect(blob.type).toBe('image/png')
    const { url, headers, body } = sent()
    if (name === 'gemini') {
      expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
      expect(headers.get('x-goog-api-key')).toBe(PICTURE_KEY)
      expect(body).toEqual({
        model: 'the-model',
        store: false,
        input: [{ type: 'text', text: 'a red kite' }],
        response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: '16:9' },
      })
      continue
    }
    expect(headers.get('authorization')).toBe(`Bearer ${PICTURE_KEY}`)
    expect(body).toMatchObject({ model: 'the-model', prompt: 'a red kite', n: 1 })
    if (name === 'openai') {
      expect(url).toBe('https://api.openai.com/v1/images/generations')
      expect(body).toMatchObject({ size: '1680x944', output_format: 'jpeg' })
    } else {
      expect(url).toBe('https://openrouter.ai/api/v1/images')
      expect(body.aspect_ratio).toBe('16:9')
    }
  }
  expect(fetched).toHaveBeenCalledTimes(3)
})

it('an OpenAI size keeps the documented limits at any shape', () => {
  for (const aspect of [0, 0.01, 1 / 3, 0.5, 2 / 3, 1, 1.37, 16 / 9, 3, 50]) {
    const { width, height } = openAiSize(aspect)
    expect([width % 16, height % 16], String(aspect)).toEqual([0, 0])
    expect(Math.max(width, height)).toBeLessThanOrEqual(3840)
    expect(width / height).toBeGreaterThanOrEqual(1 / 3)
    expect(width / height).toBeLessThanOrEqual(3)
    expect(width * height).toBeGreaterThan(655_360)
    expect(width * height).toBeLessThan(8_294_400)
  }
  expect(nearestRatio(1.5, ['1:1', '3:2', '16:9'])).toBe('3:2')
})

it('a fill sends the picture and the mask as each provider reads it', async () => {
  const fill = {
    image: 'data:image/png;base64,PICTURE',
    transparent: 'data:image/png;base64,CLEAR',
    white: 'data:image/png;base64,WHITE',
  }
  const openai = await maker('openai')
  fetched.mockResolvedValueOnce(answerOf('openai'))
  await makePicture(openai, request({ fill }), never)
  expect(sent().url).toBe('https://api.openai.com/v1/images/edits')
  expect(sent().body).toMatchObject({
    images: [{ image_url: fill.image }],
    mask: { image_url: fill.transparent },
    output_format: 'png',
  })
  const gemini = await maker('gemini')
  fetched.mockResolvedValueOnce(answerOf('gemini'))
  await makePicture(gemini, request({ fill }), never)
  expect(sent().body.input.slice(1)).toEqual([
    { type: 'image', mime_type: 'image/png', data: 'PICTURE' },
    {
      type: 'image',
      mime_type: 'image/png',
      data: 'WHITE',
      annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
    },
  ])
  // no mask in its API: nothing is sent
  const openrouter = await maker('openrouter')
  expect(await problemOf(makePicture(openrouter, request({ fill }), never))).toBe('changed')
  expect(fetched).toHaveBeenCalledTimes(2)
})

it('a refusal, a missing picture and each HTTP error have their own message', async () => {
  const to = await maker('openai')
  const of = (answer: Response | Error) => {
    if (answer instanceof Error) fetched.mockRejectedValueOnce(answer)
    else fetched.mockResolvedValueOnce(answer)
    return problemOf(makePicture(to, request(), never))
  }
  const failed = (status: number, code = 'x') =>
    of(json({ error: { code, message: code } }, status))
  expect(await failed(400, 'moderation_blocked')).toBe('refused')
  expect(await failed(401)).toBe('key')
  expect(await failed(429)).toBe('rate-limit')
  expect(await failed(500)).toBe('server')
  expect(await of(answerOf('openai', null))).toBe('no-picture')
  expect(await of(answerOf('openai', btoa('<svg onload="x"/>')))).toBe('invalid-response')
  expect(await of(answerOf('openai', '%%%'))).toBe('invalid-response')
  expect(await of(new TypeError('Failed to fetch'))).toBe('unreachable')
  const gemini = await maker('gemini')
  fetched.mockResolvedValueOnce(answerOf('gemini', null))
  expect(await problemOf(makePicture(gemini, request(), never))).toBe('no-picture')
})

it("neither the key nor the provider's text is in an error", async () => {
  const to = await maker('openai')
  for (const status of [400, 401, 403, 429, 500]) {
    fetched.mockResolvedValueOnce(
      json({ error: { message: `bad ${PICTURE_KEY} a red kite` } }, status),
    )
    const error = await makePicture(to, request(), never).catch((e: unknown) => e as Error)
    const text = `${String(error)} ${(error as Error).stack} ${JSON.stringify(error)}`
    expect(text).not.toContain(PICTURE_KEY)
    expect(text).not.toContain('a red kite')
    expect((error as Error).cause).toBeUndefined()
  }
})

it('a picture given as an address is not fetched', async () => {
  const to = await maker('openrouter')
  fetched.mockResolvedValueOnce(json({ data: [{ url: 'https://elsewhere.example/a.png' }] }))
  expect(await problemOf(makePicture(to, request(), never))).toBe('no-picture')
  expect(fetched).toHaveBeenCalledTimes(1)
})

it('a cancelled request is a cancellation, not a failure', async () => {
  const to = await maker('openai')
  const run = new AbortController()
  fetched.mockImplementationOnce(
    (_url, init) =>
      new Promise((_, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason as Error))
      }),
  )
  const made = makePicture(to, request(), run.signal)
  await vi.waitFor(() => expect(fetched).toHaveBeenCalled())
  run.abort()
  await expect(made).rejects.toMatchObject({ name: 'AbortError' })
})

it('a settings change after the dialog opened sends nothing', async () => {
  const to = await maker('openai')
  await maker('gemini')
  expect(await problemOf(makePicture(to, request(), never))).toBe('changed')
  await forgetConfiguration()
  expect(await problemOf(makePicture(to, request(), never))).toBe('changed')
  expect(fetched).not.toHaveBeenCalled()
})
