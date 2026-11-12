// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice svg export` (docs/spec/svg-editor.md, Samples, (f)): one frame of a drawing as
 * PNG or WebP, drawn in a local Chrome, Chromium or Edge, or its animation as Lottie JSON
 * or a dotLottie file through the SVG editor's own exporters.
 */
import { NO_BACKGROUND, hasBackground } from '../../../../apps/svg/src/model/background'
import type { Project } from '../../../../apps/svg/src/model/types'
import { DiagramBrowser, findBrowser } from './diagrams'

export const SVG_EXPORT_FORMATS = ['png', 'webp', 'lottie', 'dotlottie'] as const
export type SvgExportFormat = (typeof SVG_EXPORT_FORMATS)[number]

/** the output file's extension for each format */
export const SVG_EXPORT_EXTENSIONS: Record<SvgExportFormat, string> = {
  png: 'png',
  webp: 'webp',
  lottie: 'json',
  dotlottie: 'lottie',
}

/** WebP quality (lossy, with alpha) */
const WEBP_QUALITY = 0.8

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
 * transparent; undefined for the project's own).
 */
export async function frameMarkup(
  project: Project,
  time: number,
  background: string | undefined,
): Promise<string> {
  const { frameSvg } = await import('../../../../apps/svg/src/io/png-export')
  const ground = background === undefined ? project.background : background
  const color = ground === 'none' || !hasBackground(ground ?? NO_BACKGROUND) ? null : ground
  return frameSvg(project, time, color)
}

/** Draws `svg` at `width` × `height` px in the browser page; the encoded file's bytes. */
export type FrameRasterizer = (
  svg: string,
  width: number,
  height: number,
  type: 'image/png' | 'image/webp',
) => Promise<Uint8Array>

/** A rasterizer on a local Chrome, Chromium or Edge; null when there is none. */
export function browserFrameRasterizer(
  find: () => string | null = () => findBrowser(),
): FrameRasterizer | null {
  const executable = find()
  if (!executable) return null
  return async (svg, width, height, type) => {
    const browser = await DiagramBrowser.launch(executable, async () => '')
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
          const url = canvas.toDataURL(${JSON.stringify(type)}, ${WEBP_QUALITY})
          return url.startsWith('data:${type}') ? url.slice(url.indexOf(',') + 1) : null
        })()`) as Promise<string | null>,
        60_000,
      )
      if (!data) throw new Error(`the browser cannot write ${type}`)
      return new Uint8Array(Buffer.from(data, 'base64'))
    } finally {
      await browser.close()
    }
  }
}

/** The animation as Lottie JSON or a dotLottie file, with the exporter's warnings. */
export async function animationFile(
  project: Project,
  format: 'lottie' | 'dotlottie',
): Promise<{ bytes: Uint8Array | string; warnings: string[] }> {
  const { exportLottie } = await import('../../../../apps/svg/src/io/lottie-export')
  const { lottie, warnings } = exportLottie(project)
  if (format === 'lottie') return { bytes: `${JSON.stringify(lottie)}\n`, warnings }
  const { dotLottieId, toDotLottie } = await import('../../../../apps/svg/src/dotlottie')
  return { bytes: toDotLottie([{ id: dotLottieId(project.name), json: lottie }]), warnings }
}
