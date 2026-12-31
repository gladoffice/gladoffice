// SPDX-License-Identifier: Apache-2.0
/**
 * SVG drawings (`.svg`, docs/spec/svg-editor.md, AI: Outside agents): the SVG editor's
 * own op catalog, outline and file format, run in Node. The catalog is DOM-free; reading
 * and writing the file go through the editor's importer and exporter, which need a DOM
 * (jsdom, `../dom`) and load with the first file.
 */
import { basename } from 'node:path'
import { SHAPE_ID_NOTE } from '@gladoffice/artboard/data/shape-id-note'
import {
  applySvgOps,
  newChecks,
  SVG_GUIDE_INTRO,
  svgChanges,
  svgGuideHowTo,
  svgOpCatalogBody,
} from '@gladoffice/svg/agent-ops'
import { describeSvgObject, UnknownIdError } from '@gladoffice/svg/agent/describe'
import { translate } from '@gladoffice/svg/i18n'
import { createBlankProject } from '@gladoffice/svg/model/factories'
import type { Project } from '@gladoffice/svg/model/types'
import { ensureDom } from '../dom'
import { realizedPath } from '../fs'
import {
  groupExamples,
  FIELD_NOTATION,
  opLines,
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type JsonSchema,
  type OpCatalog,
} from '../op-catalog'
import { NewerFormatError } from '@gladoffice/platform/newer-format'
import { CliError, EXIT, newerFormatError } from '../result'

export { applySvgOps, describeSvgObject, newChecks, svgChanges, UnknownIdError }
export type { Project as SvgProject }

/** A drawing as the editor opens it, with what the import had to leave out. */
export interface OpenedDrawing {
  project: Project
  /** true when the file carried the editor's own model (and its artwork was unchanged) */
  fromMetadata: boolean
  /** the importer's notes, in English */
  warnings: string[]
  /** the model holds all of the drawing (`readWhole`) */
  whole: boolean
  /**
   * a model of a newer minor (read with what this version does not know ignored, or not read
   * at all and opened from its markup): never written back over the file (`assertNotOverNewerDrawing`)
   */
  newer?: { schema: number; minor: number }
}

/**
 * A drawing of a newer minor is never written over its own file: what this version did not
 * read of its model would be lost (docs/spec/svg-editor.md, Model version). `--out` to
 * another path writes this version's drawing.
 */
export function assertNotOverNewerDrawing(
  drawing: OpenedDrawing,
  input: string,
  output: string,
): void {
  if (!drawing.newer || realizedPath(output) !== realizedPath(input)) return
  const { schema, minor } = drawing.newer
  throw new CliError(
    EXIT.usage,
    `${basename(input)} was made by a newer GladOffice (model ${schema}.${minor}): it is read-only here; this version does not write over it`,
    undefined,
    {
      reason: 'unsupported',
      suggestion: 'write the result to another path (--out); the file itself stays as it is',
    },
  )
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
      reason: 'invalid_file',
      suggestion: 'pass an SVG file',
    })
  await ensureDom()
  const { readSvgFile } = await import('@gladoffice/svg/io/svg-file')
  let opened: ReturnType<typeof readSvgFile>
  try {
    opened = readSvgFile(text, basename(path))
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `${basename(path)}: the SVG could not be read (${err instanceof Error ? err.message : String(err)})`,
      undefined,
      { reason: 'invalid_file', suggestion: 'pass a well-formed SVG file' },
    )
  }
  // a newer major's model is not read: the drawing alone would drop its bones and keyframes
  if (opened.newerFormat) throw newerFormatError(new NewerFormatError(opened.newerFormat))!
  const { readWhole } = await import('@gladoffice/svg/io/batch-pdf')
  return {
    project: opened.project,
    fromMetadata: opened.fromMetadata,
    whole: readWhole(text, opened),
    ...(opened.newer ? { newer: opened.newer } : {}),
    warnings: [
      ...opened.warnings,
      // the model wins over differing markup (svg-editor.md, When the markup and the model disagree)
      ...(opened.markupDiffers ? [{ key: 'io.svg.markupDiffers' as const }] : []),
    ].map((w) =>
      typeof w === 'string' ? w : translate('en', w.key, 'vars' in w ? w.vars : undefined),
    ),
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
  const body = svgOpCatalogBody()
  // `svg apply` reads a picture file into an image's href (commands/svg-run.ts)
  const href: JsonSchema = {
    type: 'string',
    description:
      'a data:image URL or a picture file (png, jpg, gif, webp, svg; absolute or relative)',
  }
  catalogCache ??= withFingerprint({
    ...body,
    ops: body.ops.map((entry) =>
      entry.schema?.properties?.href
        ? {
            ...entry,
            schema: { ...entry.schema, properties: { ...entry.schema.properties, href } },
          }
        : entry,
    ),
  })
  return catalogCache
}

const NOTATION = `${FIELD_NOTATION} \`gladoffice svg read <file>\` shows the layer, bone and IK ids.`

/**
 * `guide svg` lists the groups with each op's signature; `guide svg <group>` prints the
 * group compactly, like `guide image <group>`: one typed signature per op with its note and
 * the field notes not shown above it in the group, then the how-to lines and the examples.
 */
export function svgGuideText(group?: string): string {
  const catalog = svgOpCatalog()
  if (!group)
    return [
      ...SVG_GUIDE_INTRO,
      NOTATION,
      '',
      ...renderGroups(catalog),
      '',
      'Read a group before its first op: `gladoffice guide svg <group>` prints its fields and how to use them.',
      // docs/spec/svg-editor.md, Samples, (f): the MCP has no svg export tool of its own
      'Export: convert the .svg to pdf, png, gif, apng, mp4, webm, zip (PNG frames), lottie, or webp with animated for an animated WebP (MCP: the convert tool); the command line also has svg export, with webp, dotlottie, --time, --fps and a size.',
    ].join('\n')
  const g = catalog.groups.find((x) => x.name === group)!
  const lines = [NOTATION, '', `${group[0]!.toUpperCase()}${group.slice(1)} (${g.summary}):`]
  // a long field type (fill, stroke) or a field note shared by several ops of the group is
  // printed once; a number's note that its n(…) already shows is left out
  const shown = new Map<string, string>()
  const noted = new Set<string>()
  for (const entry of catalog.ops.filter((e) => e.group === group)) {
    const fields = Object.entries(entry.schema?.properties ?? {}) as [string, JsonSchema][]
    const properties: Record<string, JsonSchema> = {}
    for (const [key, field] of fields) {
      const type = JSON.stringify(field)
      const long = type.length > 200
      // also inside another op's field: setKeys' keys hold the easing setEasing takes
      const first = long && [...shown].find(([seen]) => seen.includes(type))?.[1]
      if (first) properties[key] = { type: `as in ${first}` }
      else {
        if (long) shown.set(type, entry.op)
        properties[key] = field
      }
    }
    const signature = signatureFromSchema({ ...entry.schema, properties })
    lines.push(...opLines({ ...entry, signature }))
    for (const [key, field] of fields) {
      const d = field.description
      const numeric = field.type === 'number' || field.type === 'integer'
      if (!d || (numeric && /^[^,;:(]{1,16}(?:, any)?$/.test(d))) continue
      if (noted.has(`${key}: ${d}`)) continue
      noted.add(`${key}: ${d}`)
      lines.push(`      ${key}: ${d}`)
    }
  }
  lines.push(...svgGuideHowTo(group, SHAPE_ID_NOTE))
  lines.push(...groupExamples(catalog, group))
  return lines.join('\n')
}
