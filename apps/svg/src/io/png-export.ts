// SPDX-License-Identifier: Apache-2.0
import type { Project } from '../model/types'
import { browserRasterizer } from './rasterize'
import { exportStaticSvg } from './svg-export'
import { formatSvgNumber, type SvgText } from './svg-serialization'

/**
 * A PNG of the drawing at one moment. The module takes the rasterizer as an
 * argument so tests can stub the browser's SVG → canvas step.
 */

interface FrameSize {
  width: number
  height: number
}

/** Draws one SVG document into `width` × `height` pixels and returns PNG bytes. */
export type Rasterizer = (svgText: string, width: number, height: number) => Promise<Uint8Array>

/** Pixel size of one frame at the chosen scale, never smaller than 1 × 1. */
export function frameSize(project: Pick<Project, 'width' | 'height'>, scale: number): FrameSize {
  const factor = scale > 0 ? scale : 1
  return {
    width: Math.max(1, Math.round(project.width * factor)),
    height: Math.max(1, Math.round(project.height * factor)),
  }
}

/**
 * Paints a solid rectangle behind the scene. The exported root carries no
 * background of its own, and a canvas starts transparent.
 */
export function withBackground(
  svgText: string,
  size: FrameSize | Pick<Project, 'width' | 'height'>,
  color: string,
): string {
  const openTagEnd = svgText.indexOf('>')
  if (openTagEnd === -1) return svgText
  const rect = `<rect x="0" y="0" width="${formatSvgNumber(size.width)}" height="${formatSvgNumber(size.height)}" fill="${color}"/>`
  return `${svgText.slice(0, openTagEnd + 1)}${rect}${svgText.slice(openTagEnd + 1)}`
}

/**
 * The SVG document handed to the rasterizer (`setupPose`: Design mode, as `exportStaticSvg`).
 * `text` carries the embedded fonts: an SVG drawn as an image sees no page fonts.
 */
export function frameSvg(
  project: Project,
  timeMs: number,
  background: string | null,
  setupPose = false,
  text?: SvgText,
): string {
  // the frame's own ground: the project colour, another one or none (transparent)
  const svgText = exportStaticSvg(project, timeMs, { setupPose, background: false, text })
  return background === null ? svgText : withBackground(svgText, project, background)
}

/** The PNG of the project at `timeMs`, `scale` times its size, over `background` (null: transparent). */
export function exportPng(
  project: Project,
  options: {
    timeMs: number
    scale: number
    background: string | null
    setupPose?: boolean
    text?: SvgText
  },
  rasterize: Rasterizer = browserRasterizer,
): Promise<Uint8Array> {
  const { width, height } = frameSize(project, options.scale)
  return rasterize(
    frameSvg(project, options.timeMs, options.background, options.setupPose, options.text),
    width,
    height,
  )
}
