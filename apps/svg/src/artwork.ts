// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/svg/artwork`: the SVG editor's sampler for artwork placed in Design and
 * Video documents (docs/spec/svg-editor.md, Artwork in Design and Video). The artboard
 * loads it with `import()` only when an export or a drop needs it, so it imports no
 * Svelte component, store or artboard module. It parses with the page's DOMParser.
 */
import { importLottie } from './io/lottie-import'
import { exportStaticSvg } from './io/svg-export'
import { GLADOFFICE_SVG_NAMESPACE, readSvgFile, serializeSvgFile } from './io/svg-file'
import type { Project } from './model/types'

export interface ArtworkClock {
  /** One pass of the animation, in milliseconds. */
  duration: number
  /** The editor's saved files loop: the moment repeats every `duration`. */
  loop: true
  /** The still SVG of the drawing at `ms` on the artwork's own clock. */
  frameAt(ms: number): string
}

/**
 * The project of an SVG editor file, from its metadata. Null for an SVG without the
 * editor's metadata, or whose drawing was changed outside it.
 */
export function artworkProject(svgText: string): Project | null {
  // A string test first: other apps' SVGs are never parsed.
  if (!svgText.includes(GLADOFFICE_SVG_NAMESPACE)) return null
  const opened = readSvgFile(svgText, 'artwork.svg')
  return opened.fromMetadata ? opened.project : null
}

/**
 * The clock of an SVG editor file: its project from the metadata, sampled at any moment.
 * Null for an SVG without the editor's metadata, or whose drawing was changed outside it.
 */
export function artworkClock(svgText: string): ArtworkClock | null {
  const project = artworkProject(svgText)
  if (!project) return null
  const duration = Math.max(0, project.duration)
  return {
    duration,
    loop: true,
    frameAt: (ms) =>
      exportStaticSvg(project, duration > 0 ? ((ms % duration) + duration) % duration : 0),
  }
}

/** A Lottie animation as an SVG editor file, with what the import left out. Throws on a file that is not Lottie. */
export function lottieToSvg(json: unknown): { svg: string; warnings: string[] } {
  const imported = importLottie(json as Record<string, unknown>)
  return { svg: serializeSvgFile(imported.project), warnings: imported.warnings }
}
