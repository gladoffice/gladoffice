// SPDX-License-Identifier: Apache-2.0
/**
 * svg_apply's traceImage (docs/spec/svg-editor.md, AI, Trace and assets): Trace image › Trace
 * as an op. The trace is async (the app's worker; on the command line the same pipeline in
 * Node), so `applySvgOps` traces the picture of every traceImage op first (`traceBatch`), from
 * the drawing as the batch finds it, and the op inserts the result as the dialog does
 * (`insertTrace`).
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { DEFAULTS, type Rgb, type TraceRequest, type TraceResult } from '@gladoffice/trace-wasm'
import { parseHexColor } from '@gladoffice/ui/color'
import type { Project } from '../model/types'
import type { insertTrace } from '../trace/insert'

/** reads an image layer's picture (its href; an SVG drawn at its box's size) and traces it */
export type HrefTracer = (
  href: string,
  request: TraceRequest,
  box: { width: number; height: number },
) => Promise<TraceResult>

/** `tracer` tracing each picture once: a batch run again on a newer drawing reuses its traces */
export function reusingTracer(tracer: HrefTracer): HrefTracer {
  // an embedded picture's address is megabytes long: a key with the settings would copy it
  const pictures = new Map<string, Map<string, Promise<TraceResult>>>()
  return (href, request, box) => {
    let traces = pictures.get(href)
    if (!traces) pictures.set(href, (traces = new Map()))
    const key = JSON.stringify([request, box])
    let trace = traces.get(key)
    if (!trace) traces.set(key, (trace = tracer(href, request, box)))
    return trace
  }
}

/** a traceImage op's trace, or why there is none */
export type Traced = { result: TraceResult; insert: typeof insertTrace } | { error: string }

/** the outer group's name: Trace image's (trace.groupName in English) */
const GROUP_NAME = 'Traced image'

/** the dialog's settings an op names (already checked against its schema) */
const SETTINGS = [
  'colors',
  'mode',
  'detail',
  'smoothness',
  'corners',
  'layers',
  'ignoreBackground',
  'draw',
  'perfectShapes',
  'gradients',
  'quality',
  'decimals',
] as const

/** null when the palette is malformed: the op is not traced and its schema check rejects it */
function traceRequest(op: Record<string, unknown>): TraceRequest | null {
  const given = Object.fromEntries(SETTINGS.filter((key) => key in op).map((key) => [key, op[key]]))
  const palette = op.palette as { colors?: unknown; strict?: boolean } | undefined
  const parsed = Array.isArray(palette?.colors)
    ? palette.colors.map((color) => (typeof color === 'string' ? parseHexColor(color) : null))
    : []
  if (palette && (!parsed.length || parsed.some((rgb) => !rgb))) return null
  return {
    preset: (op.preset ?? 'auto') as TraceRequest['preset'],
    ...given,
    ...(palette
      ? {
          palette: {
            colors: parsed.map((rgb) => [rgb!.r, rgb!.g, rgb!.b] as Rgb),
            strict: palette.strict === true,
          },
        }
      : {}),
  }
}

/** the trace of each traceImage op of `ops` (canonical, not yet checked), by its index */
export async function traceBatch(
  project: Project,
  ops: unknown[],
  tracer: HrefTracer | undefined,
): Promise<Map<number, Traced>> {
  const traced = new Map<number, Traced>()
  const indexes = ops.flatMap((raw, index) =>
    (raw as { op?: unknown } | null)?.op === 'traceImage' ? [index] : [],
  )
  if (!indexes.length) return traced
  const { insertTrace: insert } = await import('../trace/insert')
  for (const index of indexes) {
    const op = ops[index] as Record<string, unknown>
    const image = String(op.image)
    const node = project.nodes[image]
    if (node?.type !== 'image') {
      traced.set(index, {
        error: `${image} is not an image layer of the drawing before this batch: add the picture in one batch and trace it in the next`,
      })
      continue
    }
    if (!tracer) {
      traced.set(index, { error: 'traceImage cannot run here' })
      continue
    }
    const request = traceRequest(op)
    if (!request) continue
    try {
      const box = { width: node.width, height: node.height }
      traced.set(index, { result: await tracer(node.href, request, box), insert })
    } catch (error) {
      traced.set(index, {
        error: `the picture of ${image} cannot be traced: ${(error as Error).message}`,
      })
    }
  }
  return traced
}

/** the op: the traced group just above the image, the image hidden unless keepOriginal */
export function traceImageOp(
  project: Project,
  op: Record<string, unknown>,
  context: { traced?: Traced; created: string[] },
): Project {
  const traced = context.traced
  if (!traced) throw new OpError('traceImage needs the async batch runner')
  if ('error' in traced) throw new OpError(traced.error)
  const image = String(op.image)
  const inserted = traced.insert(project, image, traced.result, {
    keepOriginal: op.keepOriginal === true,
    decimals: (op.decimals as number | undefined) ?? DEFAULTS.decimals,
    name: GROUP_NAME,
  })
  if (!inserted) throw new OpError(`${image} was removed earlier in this batch`, 'target_not_found')
  context.created.push(inserted.groupId)
  return inserted.project
}
