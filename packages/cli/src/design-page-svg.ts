// SPDX-License-Identifier: Apache-2.0
// The SVG editor's media exports on the CLI's design page (docs/spec/svg-editor.md, Samples,
// (f)): the Export dialog's own video and GIF export (`exportMedia`) and frame sequence
// (`exportFrameSequence`), run by exports/svg.ts through the headless export
// (design-page-export.ts, formats/headless-export.ts `runPageExport`).
import type { Project } from '@gladoffice/svg/model/types'
import { exportMedia } from '@gladoffice/svg/io/dialog-export'
import { exportFrameSequence } from '@gladoffice/svg/io/frames-export'
import { exportProgress, keepExport, startExport } from './design-page-export'

interface SvgMediaOptions {
  format: 'mp4' | 'webm' | 'gif' | 'apng' | 'webp' | 'frames'
  /** times the artboard's size */
  scale: number
  fps: number
  /** null: transparent frames, APNG and WebP; a white video or GIF ground */
  background: string | null
  /** GladOffice fonts as data-URL @font-face rules: a frame is an image and sees no page font */
  fontCss?: string
}

/** Exports `project`; what was written, the bytes kept. */
async function exportSvgMedia(project: Project, o: SvgMediaOptions) {
  startExport()
  const common = {
    scale: o.scale,
    fps: o.fps,
    background: o.background,
    onProgress: (done: number, total: number) => exportProgress(done, total),
    ...(o.fontCss ? { text: { fontCss: o.fontCss } } : {}),
  }
  if (o.format === 'frames') {
    const bytes = await exportFrameSequence(project, common)
    return { bytes: keepExport(bytes), extension: 'zip', notice: null }
  }
  const out = await exportMedia(project, { ...common, format: o.format })
  return { bytes: keepExport(out.bytes), extension: out.extension, notice: out.notice ?? null }
}

Object.assign(globalThis, { gladofficeExportSvgMedia: exportSvgMedia })
