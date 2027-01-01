// SPDX-License-Identifier: Apache-2.0
/**
 * An SVG drawing as PDF, video, GIF, APNG, animated WebP or frame sequence (docs/spec/svg-editor.md, Samples, (f)):
 * the SVG editor's own exporters. The PDF writer needs no DOM and runs here in Node; the
 * video, GIF and frame exports run on the CLI's design page in a local Chrome, Chromium or
 * Edge (design-page-svg.ts) through the shared headless export (`runPageExport`). `svg
 * export` and `convert` (exports/svg.ts) both come here.
 */
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { NO_BACKGROUND, hasBackground } from '@gladoffice/svg/model/background'
import type { PdfExportOptions } from '@gladoffice/svg/io/pdf-export'
import type { Project } from '@gladoffice/svg/model/types'
import { writeChecked } from '../fs'
import { designPageScript } from '../resources'
import { CliError, EXIT, type Warning, unavailable, BROWSER_INSTALL_HINT } from '../result'
import { DiagramBrowser } from './diagrams'
import { runPageExport, type PageExportOptions } from './headless-export'
import { svgTextOutlines, withEmbeddedFonts } from './svg-fonts'

type SvgMediaFormat = 'gif' | 'apng' | 'webp' | 'mp4' | 'webm' | 'frames'

/**
 * The drawing at `time` ms as the editor's vector PDF; its notices as `pdf_export` warnings.
 * `exact`: the page looks as the drawing does.
 */
export async function pdfFile(
  project: Project,
  time: number,
  env: NodeJS.ProcessEnv,
  paper?: PdfExportOptions['paper'],
): Promise<{
  bytes: Uint8Array
  warnings: Warning[]
  pagePt: { width: number; height: number }
  exact: boolean
}> {
  const [{ exportPdf }, { translate }] = await Promise.all([
    import('@gladoffice/svg/io/pdf-export'),
    import('@gladoffice/svg/i18n'),
  ])
  const { bytes, notices, pagePt, exact } = await exportPdf(project, {
    timeMs: time,
    ...(paper ? { paper } : {}),
    text: await svgTextOutlines(project, env),
  })
  const warnings = notices.map(({ key, vars }) => ({
    code: 'pdf_export',
    message: translate('en', key, vars),
  }))
  return { bytes, warnings, pagePt, exact }
}

/** Video, GIF and frames need something that moves, as the Export dialog says. */
function assertAnimated(project: Project, format: string): void {
  if (project.tracks.some((track) => track.keyframes.length > 0)) return
  throw new CliError(
    EXIT.usage,
    `${format} needs an animation, and the drawing has no keys`,
    undefined,
    {
      reason: 'invalid_argument',
      suggestion:
        'add keys first (`gladoffice svg apply` with setKeys; guide svg keyframes), or export png, webp or pdf',
    },
  )
}

interface MediaOptions {
  format: SvgMediaFormat
  /** times the artboard's size */
  scale: number
  /** frames per second, 1–120 */
  fps: number
  /** a colour, `none` (transparent), or undefined for the drawing's own */
  background: string | undefined
}

/**
 * Runs the editor's video, GIF or frame export in the browser `find` names; the file, its
 * extension (`webm` when the browser could write no MP4, `zip` for frames) and its warnings.
 */
export async function mediaFile(
  project: Project,
  o: MediaOptions,
  env: NodeJS.ProcessEnv,
  find: () => string | null,
  opts: PageExportOptions = {},
): Promise<{ bytes: Uint8Array; extension: string; warnings: Warning[] }> {
  assertAnimated(project, o.format)
  const executable = find()
  if (!executable)
    throw unavailable(
      `exporting ${o.format} needs Chrome, Chromium or Edge, and none was found`,
      'browser',
      {
        suggestion:
          'install Chrome or Chromium (or set CHROME_PATH), or export pdf, lottie or dotlottie',
        install_hint: BROWSER_INSTALL_HINT,
      },
    )
  const ground = o.background === undefined ? project.background : o.background
  const background =
    ground === 'none' || !hasBackground(ground ?? NO_BACKGROUND) ? null : (ground ?? null)
  const { project: drawn, fontCss } = await withEmbeddedFonts(project, env)
  const browser = await DiagramBrowser.launch(executable, designPageScript, { secure: true }).catch(
    (err: unknown) => {
      throw new CliError(
        EXIT.conversion,
        `the browser did not start (${err instanceof Error ? err.message : String(err)})`,
        undefined,
        { reason: 'conversion_failed' },
      )
    },
  )
  try {
    await browser.evaluate(`globalThis.gladofficeSvg = ${JSON.stringify(drawn)}; 0`)
    const args = { format: o.format, scale: o.scale, fps: o.fps, background, fontCss }
    const { made, bytes } = await runPageExport<{
      bytes: number
      extension: string
      notice: string | null
    }>(browser, `gladofficeExportSvgMedia(globalThis.gladofficeSvg, ${JSON.stringify(args)})`, opts)
    const warnings: Warning[] = made.notice
      ? [
          {
            code: 'video_fallback',
            message: `this browser could not write ${o.format.toUpperCase()}, so the video is ${made.extension.toUpperCase()}`,
            suggestion: 'use Chrome or Edge with H.264 for MP4',
          },
        ]
      : []
    return { bytes, extension: made.extension, warnings }
  } finally {
    await browser.close()
  }
}

/** A frame sequence ZIP unpacked into `dir` (frame-0001.png …); the file count. */
export async function writeFrames(
  dir: string,
  zip: Uint8Array,
  force: boolean,
  wanted = /^frame-\d+\.png$/,
): Promise<number> {
  mkdirSync(dir, { recursive: true })
  if (!force && readdirSync(dir).length > 0)
    throw new CliError(EXIT.file, `output folder is not empty: ${dir} (use --force)`, undefined, {
      reason: 'output_exists',
      suggestion: 'pass --force to write into it, or choose another --out',
    })
  const { unzipSync } = await import('fflate')
  // the frames only: the ZIP's sprite sheet is the app's (svg-editor.md, Sprite sheet: the
  // CLI and MCP export of it is Beta)
  const files = Object.entries(unzipSync(zip)).filter(([name]) => wanted.test(name))
  for (const [name, data] of files) await writeChecked(join(dir, name), data)
  return files.length
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const SVG_MEDIA_WARNING_CODES = ['pdf_export', 'video_fallback'] as const
