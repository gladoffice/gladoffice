// SPDX-License-Identifier: Apache-2.0
/**
 * The Export dialog's Lottie, dotLottie, video, animated GIF, APNG and WebP without the dialog
 * (docs/spec/conversions.md 10.7): `EditorHandle.exportAs` loads this on use. The steps are
 * the dialog's own (`dialog-export.ts`) with its defaults: the drawing's ground, its loop,
 * the fonts embedded in each frame; the size and frame rate come from the option groups.
 */
import { exportSettingsFor, type ExportSettings } from '@gladoffice/platform/export-settings'
import type { Project } from '../model/types'
import { dotLottieBytes, exportMedia, filenameStem, isAnimated, lottieText } from './dialog-export'
import { SVG_EXPORT_FORMATS } from './export-formats'
import { exportLottie } from './lottie-export'
import { prepareSvgText, SVG_TEXT_MODES, textNodes, type PreparedSvgText } from './svg-text-export'
import { AnimationTooLargeError, VideoUnsupportedError, type VideoFormat } from './video-export'
import { firstFamily } from '../utils/text-fonts'
import '../i18n/en-late'

interface HeadlessExportOptions {
  /** the tab's name, as the dialog starts its file name from it */
  name: string | undefined
  /** the editor's translations: names and messages in the user's language */
  t: (key: string, vars?: Record<string, string | number>) => string
  settings?: ExportSettings
  onProgress?: (progress: { done: number; total: number }) => void
}

interface HeadlessExport {
  name: string
  bytes: Uint8Array
  mimeType: string
  /** what the user should know, in their language (a container fallback, fonts not carried) */
  notices: string[]
  /** Lottie and dotLottie: what the Lottie subset left out (the dialog's Warnings, English) */
  warnings?: string[]
}

export async function exportSvgAs(
  project: Project,
  format: string,
  options: HeadlessExportOptions,
): Promise<HeadlessExport> {
  const entry = SVG_EXPORT_FORMATS.find((candidate) => candidate.id === format)
  if (!entry) throw new Error(`Unknown export format: ${format}`)
  const { t } = options
  const stem = filenameStem(options.name ?? '', t('export.untitledSvg'))
  const name = `${stem}.${entry.extensions[0]}`
  const notices: string[] = []

  if (format === 'optimized') {
    // named apart, so it never replaces the drawing it was made from
    const [{ optimizedSvg, withWebAddresses }, { DEFAULT_OPTIMIZE_OPTIONS }] = await Promise.all([
      import('./svg-optimize'),
      import('./svg-optimize-options'),
    ])
    // the dialog's Text; absent, font names only, as before the choice was offered here
    const mode = SVG_TEXT_MODES.find((known) => known === options.settings?.text)
    const text = mode && mode !== 'names' ? await prepareSvgText(project, mode) : undefined
    if (text?.missing.length)
      notices.push(t('export.text.notCarried', { fonts: text.missing.join(', ') }))
    const svg = await optimizedSvg(project, DEFAULT_OPTIMIZE_OPTIONS, text)
    const bytes = new TextEncoder().encode(withWebAddresses(svg))
    return { name: `${stem}-optimized.svg`, bytes, mimeType: entry.mimeType, notices }
  }

  if (format === 'lottie' || format === 'dotlottie') {
    const { lottie, warnings } = exportLottie(project)
    const bytes =
      format === 'lottie'
        ? new TextEncoder().encode(lottieText(lottie))
        : await dotLottieBytes(project, lottie, stem)
    return { name, bytes, mimeType: entry.mimeType, notices, warnings }
  }

  // the dialog offers video and animated pictures only for a drawing that moves
  if (!isAnimated(project)) throw new Error(t('export.animationNeeded'))
  const media = (format === 'animated-webp' ? 'webp' : format) as VideoFormat
  const video = media === 'mp4' || media === 'webm'
  if (video && typeof VideoEncoder === 'undefined') throw new Error(t('export.video.unsupported'))
  const chosen = exportSettingsFor(video ? 'video' : 'gif', options.settings)
  // video: the output height; GIF, APNG, WebP: the output width; the drawing's aspect is kept
  const scale = video ? chosen.resolution! / project.height : chosen.width! / project.width

  // raster frames carry the embedded fonts: an SVG drawn as an image sees no page fonts
  const text: PreparedSvgText | undefined = textNodes(project).length
    ? await prepareSvgText(project, 'embed').catch(() => ({
        // as the dialog: nothing embedded, every family named
        missing: [...new Set(textNodes(project).map((node) => firstFamily(node.fontFamily)))],
      }))
    : undefined
  if (text?.missing.length)
    notices.push(t('export.text.notCarried', { fonts: text.missing.join(', ') }))

  try {
    const result = await exportMedia(project, {
      format: media,
      scale,
      fps: chosen.fps!,
      ...(chosen.videoQuality ? { quality: chosen.videoQuality } : {}),
      background: project.background,
      onProgress: (done, total) => options.onProgress?.({ done, total }),
      ...(text ? { text } : {}),
    })
    if (result.notice) notices.push(t(result.notice))
    return {
      // an APNG is a .apng, as the conversion table names it (.png is the still frame there)
      name: `${stem}.${media === 'apng' ? 'apng' : result.extension}`,
      bytes: result.bytes,
      mimeType: result.mimeType,
      notices,
    }
  } catch (error) {
    if (error instanceof VideoUnsupportedError || error instanceof AnimationTooLargeError)
      throw new Error(t(error.key), { cause: error })
    throw error
  }
}
