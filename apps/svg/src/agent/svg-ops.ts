// SPDX-License-Identifier: Apache-2.0
/**
 * The SVG op catalog (docs/spec/svg-editor.md, AI; docs/spec/ai.md, Operation catalogs):
 * shared by the in-app agent (`svg_apply`) and the CLI and MCP server. No DOM, no Svelte,
 * no Node APIs. Every op has a JSON schema, a short note and a guide group, is checked
 * against its schema and is a pure `project → project` step built on the editor's own
 * edits (factories, align, structure, path, track and bone commands). A batch applies
 * whole or not at all; a rejected op names its index, reason and usage.
 */
import {
  didYouMean,
  normalizeOps,
  opAliasIndex,
  OpError,
  type OpFailure,
  rejectedOp,
  signatureOf,
} from '@gladoffice/platform/op-catalog'
import { NestedTooDeepError, nestsTooDeep } from '../model/levels'
import type { Project } from '../model/types'
import { loadClipper, type Clipper } from './boolean'
import { SVG_GUIDE_INTRO, svgGuideHowTo, svgGuideTopics } from './guide'
import { schemaError } from './schema'
import { SVG_INFO_OP, svgInfoError } from './info-op'
import { OPS, type SvgOpName, SVG_OP_NAMES, opSchema, svgOpCatalogBody } from './svg-ops-catalog'
import { type Apply, type Context, type Op, defined, APPLY } from './svg-ops-apply'
import { BONE_APPLY } from './svg-ops-bones'
import { importShapeKit, needsShapeKit, type ShapeKit } from './shape-ops'
import { traceBatch, type HrefTracer, type Traced } from './trace-op'
import { lottieBatch, type Imported } from './lottie-op'
import { markupReader, type MarkupReader } from './markup-op'
import { recordBatch } from './record-op'
import { vectorBatch, type VectorReader } from './vector-op'
import type { ScriptRunner } from '../record/record'
export type { HrefTracer } from './trace-op'
export type { VectorReader } from './vector-op'
export type { ScriptRunner } from '../record/record'
export { SVG_OP_NAMES, svgOpCatalogBody, svgGuide } from './svg-ops-catalog'
export type { SvgOpGroup, SvgOpName } from './svg-ops-catalog'

export { describeSvg, type DescribeOptions } from './describe'
export { newChecks } from './animation-check'
export { SVG_GUIDE_INTRO, svgGuideHowTo, svgGuideTopics }

// ── running a batch ────────────────────────────────────────────────────

// a missing op is a type error here
const ALL_APPLY: Record<SvgOpName, Apply> = { ...APPLY, ...BONE_APPLY }

/** What one op made, for the result: the ids it created. */
export interface SvgOpRecord {
  op: string
  created?: string[]
  warnings?: { code: string; message: string }[]
}

export type SvgOpsResult = { project: Project; records: SvgOpRecord[] } | { failure: OpFailure }

function parseOp(raw: unknown): Op {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OPS)) {
    const guess = typeof name === 'string' ? didYouMean(name, SVG_OP_NAMES) : undefined
    throw new OpError(
      `unknown op "${String(name)}". Supported ops: [${SVG_OP_NAMES.join(', ')}]`,
      'unknown_op',
      { supported: [...SVG_OP_NAMES], ...(guess ? { did_you_mean: guess } : {}) },
    )
  }
  // the shared Info op has the shared check, with its hints (info-op.ts)
  const error =
    name === SVG_INFO_OP ? svgInfoError(raw) : schemaError(opSchema(name as SvgOpName), raw)
  if (error) throw rejectedOp(`${name}: ${error}`, { usage: usage(name as SvgOpName) })
  return raw as Op
}

function usage(name: SvgOpName): string {
  return `Usage: ${name} ${signatureOf(opSchema(name))} (fields: guide ${OPS[name].group})`
}

/**
 * Another casing or an alias read as the canonical op, and null for a fill or stroke as
 * "none", as the other editors clear them (docs/spec/agent-editors.md, Op aliases).
 */
export const canonicalSvgOps = (ops: unknown[]) =>
  normalizeOps(opAliasIndex(svgOpCatalogBody().ops), ops).map(noneForNull)

function noneForNull(raw: unknown): unknown {
  const op = raw as Record<string, unknown> | null
  if (!op || typeof op !== 'object' || !(String(op.op) in OPS)) return raw
  const fields = opSchema(op.op as SvgOpName).properties ?? {}
  const cleared = (['fill', 'stroke'] as const).filter((k) => op[k] === null && k in fields)
  return cleared.length ? { ...op, ...Object.fromEntries(cleared.map((k) => [k, 'none'])) } : raw
}

/** The ops that need `polygon-clipping` (boolean, offsetPath), which loads only when a batch has one. */
const needsClipper = (ops: unknown[]) =>
  ops.some((raw) => {
    const name = (raw as { op?: unknown } | null)?.op
    return name === 'boolean' || name === 'offsetPath'
  })

/**
 * Applies a batch to a copy of `project`: all of it, or nothing and the first failure.
 * Async because a boolean op loads its clipper on first use and traceImage traces its
 * picture with `tracer` (the app's worker, or the pipeline in Node) before the batch runs;
 * importVector reads its file with `readVector`, and recordScript runs the drawing's script
 * with `runScript`, likewise.
 */
export async function applySvgOps(
  project: Project,
  given: unknown[],
  tracer?: HrefTracer,
  readVector?: VectorReader,
  runScript?: ScriptRunner,
): Promise<SvgOpsResult> {
  const ops = canonicalSvgOps(given)
  let clip: Clipper | undefined
  if (needsClipper(ops)) clip = await loadClipper()
  const shapes = needsShapeKit(project, ops) ? await importShapeKit() : undefined
  const traced = await traceBatch(project, ops, tracer)
  const imported = new Map([
    ...(await lottieBatch(ops)),
    ...(await vectorBatch(ops, readVector)),
    ...(await recordBatch(project, ops, runScript)),
  ])
  return applySvgOpsWith(project, ops, clip, shapes, traced, imported, await markupReader(ops))
}

/**
 * The same, synchronous, with the clipper (for a boolean op), the shape gallery (for a
 * shape op), the traces (for a traceImage op, by index) and the imports (for an importLottie,
 * importVector or recordScript op, by index) already loaded.
 */
export function applySvgOpsWith(
  project: Project,
  given: unknown[],
  clip?: Clipper,
  shapes?: ShapeKit,
  traced?: Map<number, Traced>,
  imports?: Map<number, Imported>,
  markup?: MarkupReader,
): SvgOpsResult {
  const ops = canonicalSvgOps(given)
  let next = project
  const records: SvgOpRecord[] = []
  for (let index = 0; index < ops.length; index++) {
    const name = String((ops[index] as { op?: unknown } | null)?.op ?? '?')
    try {
      const op = parseOp(ops[index])
      const context: Context = {
        ...(clip ? { clip } : {}),
        ...(shapes ? { shapes } : {}),
        ...(traced?.has(index) ? { traced: traced.get(index)! } : {}),
        ...(imports?.has(index) ? { imported: imports.get(index)! } : {}),
        ...(markup ? { markup } : {}),
        created: [],
        warnings: [],
      }
      const changed = ALL_APPLY[op.op](next, op as never, context)
      if (nestsTooDeep(changed, next)) throw new OpError(new NestedTooDeepError().message)
      next = changed
      records.push({
        op: op.op,
        ...(context.created.length ? { created: context.created } : {}),
        ...(context.warnings.length ? { warnings: context.warnings } : {}),
      })
    } catch (error) {
      if (!(error instanceof OpError)) throw error
      return {
        failure: { index, op: name, error: error.message, reason: error.reason, ...error.extra },
      }
    }
  }
  return { project: next, records }
}

// ── what a batch changed ───────────────────────────────────────────────

/** The ids a batch added, removed or changed, for the result the model reads. */
export interface SvgChanges {
  added?: string[]
  removed?: string[]
  changed?: string[]
  bones?: { added?: string[]; removed?: string[]; changed?: string[] }
  tracks?: number
  artboard?: true
}

function diffRecords<T>(
  before: Record<string, T> | undefined,
  after: Record<string, T> | undefined,
) {
  const was = before ?? {}
  const now = after ?? {}
  const added = Object.keys(now).filter((id) => !(id in was))
  const removed = Object.keys(was).filter((id) => !(id in now))
  const changed = Object.keys(now).filter((id) => id in was && was[id] !== now[id])
  return defined({
    added: added.length ? added : undefined,
    removed: removed.length ? removed : undefined,
    changed: changed.length ? changed : undefined,
  })
}

export function svgChanges(before: Project, after: Project): SvgChanges {
  const nodes = diffRecords(before.nodes, after.nodes)
  const bones = diffRecords(before.bones, after.bones)
  const tracksChanged =
    after.tracks.length !== before.tracks.length ||
    after.tracks.some((track, i) => track !== before.tracks[i])
  const out: SvgChanges = { ...nodes }
  if (Object.keys(bones).length || before.ik !== after.ik) out.bones = bones
  if (tracksChanged) out.tracks = after.tracks.length
  if (
    before.width !== after.width ||
    before.height !== after.height ||
    before.background !== after.background ||
    before.fps !== after.fps ||
    before.duration !== after.duration ||
    before.loop !== after.loop
  )
    out.artboard = true
  return out
}
