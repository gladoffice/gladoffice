// SPDX-License-Identifier: Apache-2.0
/**
 * The pure part of rendering a picture (docs/spec/scene3d.md, Rendering a picture): the
 * options, the size limits, the formats and their types. No DOM or WebGL here, so it runs in
 * Node.
 */

export type PictureFormat = 'png' | 'jpeg' | 'webp'
export type PictureBackground = 'scene' | 'transparent'

export interface RenderOptions {
  width: number
  height: number
  format: PictureFormat
  /** `'scene'` (the default) or `'transparent'` (PNG and WebP only) */
  background?: PictureBackground
  /** multisampling: 0 turns it off; the default is 4, at most what the device allows */
  samples?: number
  /** a soft shadow on an invisible ground plane at the scene's floor */
  ground?: boolean
}

export type CheckedOptions = Required<RenderOptions>

/** the smallest and largest side of a picture, in pixels */
export const MIN_SIZE = 16
export const MAX_SIZE = 8192
export const DEFAULT_SAMPLES = 4
const MAX_SAMPLES = 16

export type RenderErrorCode =
  | 'size'
  | 'transparent-jpeg'
  | 'format'
  | 'samples'
  | 'webgl'
  /** a frame sequence's frame rate or range */
  | 'range'

/** a render that cannot be made; `limit` is the largest side for a `'size'` error */
export class RenderError extends Error {
  constructor(
    readonly code: RenderErrorCode,
    message: string,
    readonly limit?: number,
  ) {
    super(message)
    this.name = 'RenderError'
  }
}

export const PICTURE_TYPES: Record<PictureFormat, { mimeType: string; extension: string }> = {
  png: { mimeType: 'image/png', extension: 'png' },
  jpeg: { mimeType: 'image/jpeg', extension: 'jpg' },
  webp: { mimeType: 'image/webp', extension: 'webp' },
}

export const isPictureFormat = (value: unknown): value is PictureFormat =>
  typeof value === 'string' && Object.hasOwn(PICTURE_TYPES, value)

/** whether a format keeps an alpha channel */
export const canBeTransparent = (format: PictureFormat): boolean => format !== 'jpeg'

/** the largest side this device can render: 8192, or less when the device's limit is lower */
export function sizeLimit(deviceMax?: number): number {
  return deviceMax && deviceMax > 0 ? Math.min(MAX_SIZE, Math.floor(deviceMax)) : MAX_SIZE
}

/** throws a `'size'` error naming the limit unless both sides are whole numbers within it */
export function checkSize(width: number, height: number, deviceMax?: number): void {
  const limit = sizeLimit(deviceMax)
  for (const side of [width, height])
    if (!Number.isInteger(side) || side < MIN_SIZE || side > limit)
      throw new RenderError(
        'size',
        `Width and height must be whole numbers from ${MIN_SIZE} to ${limit} pixels` +
          (limit < MAX_SIZE ? ' (the most this device can render)' : ''),
        limit,
      )
}

/** the options with their defaults, or a RenderError for the first problem */
export function checkRenderOptions(options: RenderOptions, deviceMax?: number): CheckedOptions {
  if (!isPictureFormat(options.format))
    throw new RenderError('format', `Unknown picture format: ${String(options.format)}`)
  checkSize(options.width, options.height, deviceMax)
  const background = options.background ?? 'scene'
  if (background === 'transparent' && !canBeTransparent(options.format))
    throw new RenderError('transparent-jpeg', 'A transparent background needs PNG or WebP')
  const samples = options.samples ?? DEFAULT_SAMPLES
  if (!Number.isInteger(samples) || samples < 0 || samples > MAX_SAMPLES)
    throw new RenderError('samples', `Samples must be a whole number from 0 to ${MAX_SAMPLES}`)
  return {
    width: options.width,
    height: options.height,
    format: options.format,
    background,
    samples,
    ground: options.ground ?? false,
  }
}
