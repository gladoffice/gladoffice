// SPDX-License-Identifier: Apache-2.0
/**
 * SVG drawings (`.svg`, docs/spec/svg-editor.md, AI: Outside agents): the SVG editor's
 * own op catalog, outline and file format, run in Node. The catalog is DOM-free; reading
 * and writing the file go through the editor's importer and exporter, which need a DOM
 * (jsdom, `../dom`) and load with the first file.
 */
import { basename } from 'node:path'
import {
  applySvgOps,
  SVG_GUIDE_INTRO,
  svgChanges,
  svgGuideTopics,
  svgOpCatalogBody,
} from '@gladoffice/svg/agent-ops'
import { describeSvgObject, UnknownIdError } from '@gladoffice/svg/agent/describe'
import { translate } from '@gladoffice/svg/i18n'
import { createBlankProject } from '@gladoffice/svg/model/factories'
import type { Project } from '@gladoffice/svg/model/types'
import { ensureDom } from '../dom'
import { renderGroups, withFingerprint, type OpCatalog } from '../op-catalog'
import { CliError, EXIT } from '../result'

export { applySvgOps, describeSvgObject, svgChanges, UnknownIdError }
export type { Project as SvgProject }

/** A drawing as the editor opens it, with what the import had to leave out. */
export interface OpenedDrawing {
  project: Project
  /** true when the file carried the editor's own model (and its artwork was unchanged) */
  fromMetadata: boolean
  /** the importer's notes, in English */
  warnings: string[]
}

const decoder = new TextDecoder('utf-8', { fatal: true })

/** Opens an `.svg` the way the editor does: its model when present, else an import. */
export async function openDrawing(bytes: Uint8Array, path: string): Promise<OpenedDrawing> {
  let text: string
  try {
    text = decoder.decode(bytes)
  } catch {
    throw new CliError(EXIT.file, `${basename(path)}: not UTF-8 text`, undefined, {
      reason: 'unsupported',
      suggestion: 'save the SVG as UTF-8 and try again',
    })
  }
  if (!/<svg[\s>]/.test(text))
    throw new CliError(EXIT.file, `${basename(path)}: no <svg> element`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'pass an SVG file',
    })
  await ensureDom()
  const { readSvgFile } = await import('@gladoffice/svg/io/svg-file')
  try {
    const opened = readSvgFile(text, basename(path))
    return {
      project: opened.project,
      fromMetadata: opened.fromMetadata,
      warnings: opened.warnings.map((w) =>
        typeof w === 'string' ? w : translate('en', w.key, w.vars),
      ),
    }
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `${basename(path)}: the SVG could not be read (${err instanceof Error ? err.message : String(err)})`,
      undefined,
      { reason: 'invalid_argument', suggestion: 'pass a well-formed SVG file' },
    )
  }
}

/** The file the editor saves: the artwork (animated when it has tracks or bones) plus its model. */
export async function drawingFile(project: Project): Promise<string> {
  await ensureDom()
  const { serializeSvgFile } = await import('@gladoffice/svg/io/svg-file')
  return serializeSvgFile(project)
}

/** A blank drawing, as the editor's New SVG makes it. */
export const newDrawing: () => Project = createBlankProject

/** Counts for a one-line summary: layers (all, nested too), bones, IK and tracks. */
export function drawingSummary(project: Project) {
  return {
    name: project.name,
    width: project.width,
    height: project.height,
    background: project.background,
    duration: project.duration,
    fps: project.fps,
    layers: Object.keys(project.nodes).length,
    bones: Object.keys(project.bones ?? {}).length,
    ik: project.ik?.length ?? 0,
    tracks: project.tracks.length,
  }
}

// ── ops and guide ──────────────────────────────────────────────────────

let catalogCache: OpCatalog | undefined

/** `guide svg`: one entry per op with its JSON schema (the shared catalog, fingerprinted). */
export function svgOpCatalog(): OpCatalog {
  catalogCache ??= withFingerprint(svgOpCatalogBody())
  return catalogCache
}

/**
 * `guide svg` lists the groups with each op's signature; `guide svg <group>` is the same
 * text as the in-app `guide {topic}`: the group's ops with their fields and how-to lines.
 */
export function svgGuideText(group?: string): string {
  const catalog = svgOpCatalog()
  if (group) {
    const topic = svgGuideTopics(catalog).find((t) => t.name === group)!
    return [...SVG_GUIDE_INTRO, '', topic.text()].join('\n')
  }
  return [
    ...SVG_GUIDE_INTRO,
    'Field notation: bare = string, n = number, bool = boolean, ? = optional, a|b = one of. `gladoffice svg read <file>` shows the layer, bone and IK ids.',
    '',
    ...renderGroups(catalog),
    '',
    'Read a group before its first op: `gladoffice guide svg <group>` prints its fields and how to use them.',
    // docs/spec/svg-editor.md, Samples, (f): the MCP has no svg export tool of its own
    'Export: `gladoffice svg export <file> --format png|webp|pdf|gif|mp4|webm|frames|lottie|dotlottie` (`--time`, `--fps`, size), or `convert` the .svg to pdf, png, gif, mp4, webm, zip (PNG frames) or lottie (MCP: the convert tool).',
  ].join('\n')
}
