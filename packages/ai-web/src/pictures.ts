// SPDX-License-Identifier: Apache-2.0
// Pictures made by the user's own provider (docs/spec/generated-pictures.md): each provider's
// request, its answer and what went wrong. Loaded with the dialog or the assistant's first use.
import { fromBase64 } from '@gladoffice/platform/base64'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { classifyStatus, readErrorBody, type ProviderProblem } from './provider-problems'
import {
  array,
  object,
  ProviderError,
  readProviderJson,
  string,
  type Json,
} from './provider-stream'
import {
  getAgentAccess,
  getConfiguration,
  isOpenRouter,
  providerFetch,
  providerMakes,
  withUsableConfiguration,
} from './settings'
import type { AiConfiguration } from './types'

type Maker = 'openai' | 'gemini' | 'openrouter'
const NAMES: Record<Maker, string> = {
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
}
const MODELS: Record<Maker, string> = {
  openai: 'gpt-image-2.6-sunburst',
  gemini: 'gemini-nano-banana-3',
  openrouter: 'openai/gpt-image-2.6-sunburst',
}
/** The shapes each API names; OpenAI takes a size in pixels instead. */
const RATIOS = {
  gemini: ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'],
  openrouter: ['1:1', '2:3', '3:2', '4:5', '9:16', '16:9', '21:9'],
} as const

/** The makers whose API takes a number of pictures; Gemini's has none. */
const SEVERAL: readonly Maker[] = ['openai', 'openrouter']
export const MOST_PICTURES = 4
/** Pictures in base64, each with the edit state OpenAI adds: one over the cap is paid for and lost. */
const MAX_ANSWER_BYTES = 64 * 1024 * 1024

export interface PictureRequest {
  prompt: string
  model: string
  /** width over height */
  aspect: number
  /** how many pictures to choose from (default 1); only with a maker of `several` */
  count?: number
  /** a picture (PNG data URL) to change as `prompt` says */
  image?: string
  /**
   * a fill: the picture (PNG) and its two masks of the same size, as each provider reads one:
   * the area transparent (OpenAI), or white on black (Gemini)
   */
  fill?: { image: string; transparent: string; white: string }
}
/** The provider a picture request goes to now, as the dialog names it. */
export interface PictureMaker {
  id: Maker
  name: string
  model: string
  /** whether one request can ask for several pictures */
  several: boolean
  /** the settings' generation: a change since sends nothing */
  generation: number
}
export type PictureProblem = ProviderProblem | 'refused' | 'no-picture' | 'changed'

/** Our own words only: a provider's text may repeat the key or the prompt. */
export class PictureError extends Error {
  constructor(readonly problem: PictureProblem) {
    super(`The picture was not made (${problem}).`)
    this.name = 'PictureError'
  }
}

const makerOf = (configuration: AiConfiguration): Maker | null =>
  providerMakes(configuration) === 'none'
    ? null
    : isOpenRouter(configuration.baseUrl) && configuration.provider === 'custom'
      ? 'openrouter'
      : (configuration.provider as Maker)

const modelKey = (id: Maker) => `gladoffice.ai.pictureModel:${id}`

export async function pictureMaker(): Promise<PictureMaker | null> {
  const configuration = await getConfiguration()
  const id = configuration && makerOf(configuration)
  if (!id) return null
  return {
    id,
    name: NAMES[id],
    model: readLocalPref(modelKey(id)) || MODELS[id],
    several: SEVERAL.includes(id),
    generation: getAgentAccess().generation,
  }
}
export function rememberPictureModel({ id }: PictureMaker, model: string): void {
  writeLocalPref(modelKey(id), model === MODELS[id] ? '' : model)
}

/** About 1.5 million pixels at `aspect`, within OpenAI's limits (multiples of 16, 1:3 to 3:1). */
export function openAiSize(aspect: number): { width: number; height: number } {
  const ratio = Math.min(2.9, Math.max(1 / 2.9, aspect || 1))
  const step = (side: number) => Math.round(side / 16) * 16
  const width = step(Math.sqrt(1536 * 1024 * ratio))
  return { width, height: step(width / ratio) }
}

/** The named shape nearest to `aspect`. */
export function nearestRatio(aspect: number, of: readonly string[]): string {
  const distance = (name: string) => {
    const [w, h] = name.split(':').map(Number) as [number, number]
    return Math.abs(Math.log(w / h / (aspect || 1)))
  }
  return of.reduce((best, name) => (distance(name) < distance(best) ? name : best))
}

const base64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1)

const geminiImage = (dataUrl: string, reference?: 'base_image' | 'mask') => ({
  type: 'image',
  mime_type: 'image/png',
  data: base64Of(dataUrl),
  ...(reference && { annotations: [{ type: 'image_metadata', reference_type: reference }] }),
})

function requestOf(
  configuration: AiConfiguration,
  maker: Maker,
  { prompt, model, aspect, fill, image = fill?.image, count = 1 }: PictureRequest,
): { url: string; headers: Record<string, string>; body: Json } {
  const bearer = { authorization: `Bearer ${configuration.apiKey}` }
  if (maker === 'gemini')
    return {
      url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
      headers: { 'x-goog-api-key': configuration.apiKey },
      body: {
        model,
        store: false,
        input: [
          { type: 'text', text: prompt },
          ...(fill
            ? [geminiImage(fill.image, 'base_image'), geminiImage(fill.white, 'mask')]
            : image
              ? [geminiImage(image)]
              : []),
        ],
        // without a ratio the answer has the shape of the picture sent
        response_format: image
          ? { type: 'image', mime_type: 'image/png' }
          : {
              type: 'image',
              mime_type: 'image/jpeg',
              aspect_ratio: nearestRatio(aspect, RATIOS.gemini),
            },
      },
    }
  if (maker === 'openrouter')
    return {
      url: 'https://openrouter.ai/api/v1/images',
      headers: bearer,
      body: {
        model,
        prompt,
        n: count,
        aspect_ratio: nearestRatio(aspect, RATIOS.openrouter),
        ...(image ? { input_references: [{ type: 'image_url', image_url: { url: image } }] } : {}),
      },
    }
  const { width, height } = openAiSize(aspect)
  return {
    url: `https://api.openai.com/v1/images/${image ? 'edits' : 'generations'}`,
    headers: bearer,
    body: {
      model,
      prompt,
      n: count,
      size: `${width}x${height}`,
      // WebP: a changed cut-out can stay transparent, and four pictures stay small
      output_format: fill ? 'png' : image ? 'webp' : 'jpeg',
      // else OpenAI keeps an edit for 30 days
      ...(image ? { images: [{ image_url: image }], store: false } : {}),
      ...(fill ? { mask: { image_url: fill.transparent } } : {}),
    },
  }
}

/** The type from the bytes themselves: only raster pictures, never SVG markup. */
function pictureType(bytes: Uint8Array): string | null {
  const starts = (at: number, text: string) =>
    [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0))
  if (starts(0, '\x89PNG')) return 'image/png'
  if (starts(0, '\xff\xd8\xff')) return 'image/jpeg'
  return starts(0, 'RIFF') && starts(8, 'WEBP') ? 'image/webp' : null
}

function pictureOf(data: string): Blob | null {
  try {
    const bytes = fromBase64(data)
    const type = pictureType(bytes)
    return type ? new Blob([bytes], { type }) : null
  } catch {
    return null
  }
}

/**
 * The last picture of a Gemini answer, else those in `data` of the two others: a provider may
 * send fewer than asked for, and one that cannot be read does not lose the others.
 */
function readPictures(maker: Maker, answer: unknown): Blob[] {
  const json = object(answer)
  const data =
    maker === 'gemini'
      ? array(json.steps)
          .map(object)
          .filter((step) => step.type === 'model_output')
          .flatMap((step) => array(step.content).map(object))
          .filter((block) => block.type === 'image')
          .map((block) => string(block.data))
          .slice(-1)
      : array(json.data).map((item) => string(object(item).b64_json))
  const sent = data.filter((item) => !!item)
  if (!sent.length) throw new PictureError('no-picture')
  const pictures = sent.map(pictureOf).filter((picture) => !!picture)
  if (!pictures.length) throw new PictureError('invalid-response')
  return pictures
}

const REFUSED = /moderation_blocked|content[ _]policy|safety/i

/**
 * `count` pictures from the user's provider, or fewer, at least one. Rejects with a
 * `PictureError`, or with an `AbortError` once `signal` aborts.
 */
export async function makePictures(
  maker: PictureMaker,
  request: PictureRequest,
  signal: AbortSignal,
): Promise<Blob[]> {
  const pictures = await withUsableConfiguration(async (configuration, changed) => {
    const access = getAgentAccess()
    if (
      !access.available ||
      access.generation !== maker.generation ||
      makerOf(configuration) !== maker.id ||
      (request.fill && providerMakes(configuration) !== 'fill')
    )
      return null
    const { url, headers, body } = requestOf(configuration, maker.id, request)
    const stop = AbortSignal.any([signal, changed])
    try {
      const response = await providerFetch()(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        mode: 'cors',
        signal: stop,
      })
      if (!response.ok) {
        const text = await readErrorBody(response)
        const refused = [400, 403, 422].includes(response.status) && REFUSED.test(text)
        throw new PictureError(
          refused ? 'refused' : classifyStatus(response.status, text, maker.id !== 'openrouter'),
        )
      }
      return readPictures(maker.id, await readProviderJson(response, stop, MAX_ANSWER_BYTES))
    } catch (error) {
      signal.throwIfAborted()
      if (changed.aborted) return null
      if (error instanceof PictureError) throw error
      if (error instanceof ProviderError) throw new PictureError(error.problem)
      const offline = error instanceof TypeError && error.message === 'offline'
      throw new PictureError(offline ? 'offline' : 'unreachable')
    }
  })
  signal.throwIfAborted()
  if (!pictures) throw new PictureError('changed')
  return pictures
}
