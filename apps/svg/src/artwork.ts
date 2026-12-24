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
  /** The document's Loop: true repeats the moment every `duration`; false holds the last frame. */
  loop: boolean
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
  // the sampler draws only a model whose markup is its own: else the markup shows still
  return opened.fromMetadata && !opened.markupDiffers ? opened.project : null
}

/**
 * The clock of an SVG editor file: its project from the metadata, sampled at any moment.
 * Null for an SVG without the editor's metadata, or whose drawing was changed outside it.
 */
export function artworkClock(svgText: string): ArtworkClock | null {
  // a newer version's model is not read: its markup shows still
  const project = artworkProject(svgText)
  if (!project) return null
  const duration = Math.max(0, project.duration)
  const loop = project.loop !== false
  const moment = (ms: number) => {
    if (duration <= 0) return 0
    if (!loop) return Math.min(Math.max(0, ms), duration)
    return ((ms % duration) + duration) % duration
  }
  // a frame has the artboard's px: a percentage gives an image drawn on a canvas no size
  const { preserved } = project
  const frames = preserved
    ? {
        ...project,
        preserved: { ...preserved, rootAttributes: { ...preserved.rootAttributes, viewBox: '' } },
      }
    : project
  return { duration, loop, frameAt: (ms) => exportStaticSvg(frames, moment(ms)) }
}

/** A Lottie animation as an SVG editor file, with what the import left out. Throws on a file that is not Lottie. */
export function lottieToSvg(json: unknown): { svg: string; warnings: string[] } {
  const imported = importLottie(json as Record<string, unknown>)
  return { svg: serializeSvgFile(imported.project), warnings: imported.warnings }
}
