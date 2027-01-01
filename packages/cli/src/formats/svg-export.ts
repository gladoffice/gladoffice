// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice svg export` (docs/spec/svg-editor.md, Samples, (f)): one frame of a drawing as
 * PNG or WebP, drawn in a local Chrome, Chromium or Edge, or its animation as Lottie JSON
 * or a dotLottie file through the SVG editor's own exporters, or the Optimized SVG (SVGO);
 * PDF, video, GIF and frames are in svg-media.ts.
 */
import { NO_BACKGROUND, hasBackground } from '@gladoffice/svg/model/background'
import type { Project } from '@gladoffice/svg/model/types'
import type { SvgText } from './svg-fonts'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CliError, EXIT } from '../result'
import { DiagramBrowser, findBrowser } from './diagrams'

export const SVG_EXPORT_FORMATS = [
  'png',
  'webp',
  'pdf',
  'lottie',
  'dotlottie',
  'optimized',
  'gif',
  'apng',
  'animated-webp',
  'mp4',
  'webm',
  'frames',
] as const
export type SvgExportFormat = (typeof SVG_EXPORT_FORMATS)[number]

/** the output file's extension for each format (frames: a folder, or a .zip) */
export const SVG_EXPORT_EXTENSIONS: Record<SvgExportFormat, string> = {
  png: 'png',
  webp: 'webp',
  pdf: 'pdf',
  lottie: 'json',
  dotlottie: 'lottie',
  optimized: 'svg',
  gif: 'gif',
  // an APNG may also be named .png (exportFile)
  apng: 'apng',
  'animated-webp': 'webp',
  mp4: 'mp4',
  webm: 'webm',
  frames: 'zip',
}

/** WebP quality (lossy, with alpha) */
export const WEBP_QUALITY = 0.8

/**
 * The qualities `--max-bytes` tries for a WebP, in order (docs/spec/svg-editor.md,
 * Samples, (e)): 80, 70, 60 and 50, then 1, which Chrome encodes lossless (a flat
 * pattern can be smaller so).
 */
export const WEBP_QUALITY_STEPS = [0.8, 0.7, 0.6, 0.5, 1] as const

/** How `detail.quality` names a quality: a number, or `lossless` for 1. */
export const qualityName = (quality: number): number | 'lossless' =>
  quality >= 1 ? 'lossless' : quality

/**
 * The first encoding of at most `maxBytes` (any when there is no cap), with its index;
 * null when none fits.
 */
export function firstThatFits(
  encodings: readonly Uint8Array[],
  maxBytes: number | undefined,
): { bytes: Uint8Array; index: number } | null {
  const index = encodings.findIndex((bytes) => maxBytes === undefined || bytes.length <= maxBytes)
  return index < 0 ? null : { bytes: encodings[index]!, index }
}

/** The size of a frame: `width` or `height` px with the other in proportion, else `scale` times the artboard. */
export function exportSize(
  project: Pick<Project, 'width' | 'height'>,
  size: { width?: number; height?: number; scale?: number },
): { width: number; height: number } {
  const ratio = project.width / project.height
  if (size.width)
    return { width: Math.round(size.width), height: Math.max(1, Math.round(size.width / ratio)) }
  if (size.height)
    return { width: Math.max(1, Math.round(size.height * ratio)), height: Math.round(size.height) }
  const scale = size.scale ?? 1
  return {
    width: Math.max(1, Math.round(project.width * scale)),
    height: Math.max(1, Math.round(project.height * scale)),
  }
}

/**
 * The SVG of one frame: the pose at `time` over `background` (a colour; 'none' for
 * transparent; undefined for the project's own), its text in the GladOffice fonts `fontCss` holds.
 */
export async function frameMarkup(
  project: Project,
  time: number,
  background: string | undefined,
  fontCss: string,
): Promise<string> {
  const { frameSvg } = await import('@gladoffice/svg/io/png-export')
  const ground = background === undefined ? project.background : background
  const color = ground === 'none' || !hasBackground(ground ?? NO_BACKGROUND) ? null : ground
  return frameSvg(project, time, color, false, { fontCss })
}

/**
 * Draws `svg` at `width` × `height` px in the browser page once and encodes it at each
 * of `qualities` (a PNG ignores them: one encoding); the encoded files' bytes in order.
 */
export type FrameRasterizer = (
  svg: string,
  width: number,
  height: number,
  type: 'image/png' | 'image/webp',
  qualities: readonly number[],
) => Promise<Uint8Array[]>

/** A rasterizer on a local Chrome, Chromium or Edge; null when there is none. */
export function browserFrameRasterizer(
  find: () => string | null = () => findBrowser(),
): FrameRasterizer | null {
  const executable = find()
  if (!executable) return null
  return async (svg, width, height, type, qualities) => {
    const browser = await DiagramBrowser.launch(executable, async () => '')
    const steps = type === 'image/png' ? [1] : qualities
    try {
      const data = await browser.limit(
        browser.evaluate(`(async () => {
          const image = new Image()
          image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(svg)})
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = ${width}
          canvas.height = ${height}
          canvas.getContext('2d').drawImage(image, 0, 0, ${width}, ${height})
          return ${JSON.stringify(steps)}.map((quality) => {
            const url = canvas.toDataURL(${JSON.stringify(type)}, quality)
            return url.startsWith('data:${type}') ? url.slice(url.indexOf(',') + 1) : null
          })
        })()`) as Promise<(string | null)[]>,
        60_000,
      )
      if (!data.length || data.some((one) => !one))
        throw new Error(`the browser cannot write ${type}`)
      return data.map((one) => new Uint8Array(Buffer.from(one!, 'base64')))
    } finally {
      await browser.close()
    }
  }
}

/**
 * The Optimized SVG (docs/spec/svg-editor.md, Optimized SVG) with the Export dialog's option
 * names, given as JSON or as a JSON file (`--svgo`); an unknown name is refused.
 */
export async function optimizedFile(
  project: Project,
  svgo: string | undefined,
  cwd: string,
  text?: SvgText,
) {
  const { readOptimizeOptions } = await import('@gladoffice/svg/io/svg-optimize-options')
  let given: unknown = null
  if (svgo !== undefined) {
    const path = resolve(cwd, svgo)
    const text =
      svgo.trim().startsWith('{') || !existsSync(path) ? svgo : readFileSync(path, 'utf8')
    try {
      given = JSON.parse(text)
    } catch {
      throw new CliError(EXIT.usage, '--svgo must be a JSON object or a JSON file', undefined, {
        reason: 'invalid_argument',
        suggestion: 'such as --svgo \'{"floatPrecision": 2, "plugins": {"removeTitle": true}}\'',
      })
    }
  }
  const { options, unknown } = readOptimizeOptions(given)
  if (unknown.length)
    throw new CliError(
      EXIT.usage,
      `--svgo: unknown option ${unknown.join(', ')}`,
      { unknown },
      {
        reason: 'invalid_argument',
        suggestion:
          'use floatPrecision, transformPrecision, multipass, pretty, indent and plugins, as the Export dialog names them',
      },
    )
  const { optimizedSvg, withWebAddresses } = await import('@gladoffice/svg/io/svg-optimize')
  return new TextEncoder().encode(withWebAddresses(await optimizedSvg(project, options, text)))
}
