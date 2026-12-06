// SPDX-License-Identifier: Apache-2.0
/**
 * The SVG agent's `svg_trace`, `svg_asset_search` and `svg_asset_insert` (docs/spec/svg-editor.md,
 * AI, Trace and assets in the app). The trace is Trace image's (its worker and its insert);
 * the asset tools are the design agent's, from `@gladoffice/artboard/agent/svg-asset-tools`,
 * with the Assets button's insert. Each edit is one step of the editor's history, which
 * the surface records for the run (`step`).
 */
import type { AgentToolCapability, ToolExecution } from '@gladoffice/platform'
import {
  findSvgAsset,
  SVG_ASSET_SEARCH_TOOL,
  svgAssetInsertTool,
} from '@gladoffice/artboard/agent/svg-asset-tools'
import { searchSvgAssetHits } from './asset-tools'
import {
  DEFAULTS,
  requestSettings,
  TRACE_PRESETS as PRESETS,
  type TracePreset,
  type TraceRequest,
  type TraceResult,
} from '@gladoffice/trace-wasm'
import type { NodeId, Project } from '../model/types'
import type { Editor } from '../store/editor.svelte'
import type { HrefTracer } from './svg-ops'

/** The picture traced with Automatic's settings or a preset's, the colour count fixed if asked */
export type Tracer = (picture: Blob, request: TraceRequest) => Promise<TraceResult>
/** Runs one change of the editor's history as a step of the current run */
export type Step = (change: () => void) => void

export const SVG_TRACE_TOOL: AgentToolCapability = {
  tool: {
    name: 'svg_trace',
    description:
      'Trace a picture into vector shapes, as Edit › Trace image does: one group per colour, just above the picture, which is hidden unless keepOriginal. image: the id of an image layer. The answer gives the new group id (edit it with svg_apply) and its shape and colour counts. One undo step.',
    inputSchema: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'an image layer id' },
        preset: {
          type: 'string',
          enum: [...PRESETS],
          description: 'auto (default) picks the settings for the picture',
        },
        colors: { type: 'integer', minimum: 2, maximum: 32, description: 'a fixed colour count' },
        keepOriginal: { type: 'boolean', description: 'keep the picture visible' },
      },
      required: ['image'],
    },
  },
  effect: 'edit',
}

export const SVG_ASSET_TOOLS: AgentToolCapability[] = [
  SVG_ASSET_SEARCH_TOOL,
  svgAssetInsertTool(
    'Insert an SVG asset (an id from svg_asset_search) as one group of editable shapes, centred on the artboard, at most 80 % of it, selected; the answer gives the group id for svg_apply. One undo step.',
  ),
]

/** The trace engine in its worker, as the Trace image dialog runs it. */
export const workerTracer: Tracer = async (picture, request) => {
  const { TraceClient } = await import('@gladoffice/trace-wasm/client')
  const client = new TraceClient()
  try {
    const opened = await client.request<'opened'>({
      type: 'open',
      blob: picture,
      quality: DEFAULTS.quality,
    })
    const reply = await client.request<'traced'>({
      type: 'trace',
      settings: requestSettings(request, () => opened.auto),
    })
    return reply.result
  } finally {
    client.dispose()
  }
}

/** svg_apply's traceImage in the app: the picture read as Trace image reads it, traced by `tracer` */
export const hrefTracer =
  (tracer: Tracer): HrefTracer =>
  async (href, request) => {
    const { pictureOf } = await import('../trace/trace-dialog')
    return tracer(await pictureOf(href), request)
  }

/**
 * The picture svg_trace traces: an image layer of the drawing. `attachment:<index>` is the hook
 * for the pictures a Send carries (feat/ai-attachments-design): this agent reads no
 * attachments yet, so it is refused here; that branch places the attachment as an image layer
 * and returns it.
 */
export function traceSource(
  project: Project,
  image: unknown,
): { id: NodeId; href: string } | { error: string } {
  if (typeof image !== 'string' || !image) return { error: 'give image: an image layer id' }
  if (image.startsWith('attachment:'))
    return {
      error: `${image}: the SVG agent cannot read attachments yet; ask the user to place the picture (File › Place image), then trace that layer`,
    }
  const node = project.nodes[image]
  if (!node) return { error: `no layer ${image}: use an id from svg_read` }
  if (node.type !== 'image') return { error: `${image} is not an image layer` }
  return { id: image, href: node.href }
}

function rejected(editor: Editor, error: string): ToolExecution {
  return {
    output: JSON.stringify({ applied: false, error }),
    isError: true,
    summary: editor.t('agent.rejected'),
  }
}

export async function svgTrace(
  editor: Editor,
  input: Record<string, unknown>,
  tracer: Tracer,
  step: Step,
): Promise<ToolExecution> {
  const source = traceSource(editor.document.project, input.image)
  if ('error' in source) return rejected(editor, source.error)
  const preset = (input.preset ?? 'auto') as TracePreset
  if (!PRESETS.includes(preset)) return rejected(editor, `preset is one of ${PRESETS.join(', ')}`)
  const colors = input.colors
  if (
    colors !== undefined &&
    (typeof colors !== 'number' || !Number.isInteger(colors) || colors < 2 || colors > 32)
  )
    return rejected(editor, 'colors is a whole number from 2 to 32')
  if (input.keepOriginal !== undefined && typeof input.keepOriginal !== 'boolean')
    return rejected(editor, 'keepOriginal is true or false')
  // the dialog's own reader and insert, loaded with them
  const [{ commitTrace, pictureOf }, { loadTraceStrings }] = await Promise.all([
    import('../trace/trace-dialog'),
    import('../i18n/trace'),
  ])
  let picture: Blob
  try {
    picture = await pictureOf(source.href)
  } catch {
    return rejected(editor, `the picture of ${source.id} cannot be read`)
  }
  const result = await tracer(picture, { preset, ...(colors === undefined ? {} : { colors }) })
  const name = (await loadTraceStrings(editor.locale))['trace.groupName']
  let groupId: NodeId | null = null
  step(() => {
    groupId = commitTrace(editor, source.id, result, {
      keepOriginal: input.keepOriginal === true,
      decimals: DEFAULTS.decimals,
      name,
    })
  })
  if (groupId === null)
    return rejected(editor, `${source.id} changed while it was traced; read the drawing again`)
  const shapes = result.shapes.length
  return {
    mutated: true,
    output: JSON.stringify({
      applied: true,
      id: groupId,
      shapes,
      colors: new Set(result.shapes.map((shape) => shape.color)).size,
    }),
    summary: editor.t('agent.traced', { count: shapes }),
  }
}

export async function svgAssetSearch(
  editor: Editor,
  input: Record<string, unknown>,
): Promise<ToolExecution> {
  const found = await searchSvgAssetHits(input, editor.locale)
  if ('error' in found) return rejected(editor, found.error)
  return {
    output: JSON.stringify(found),
    summary: editor.t('agent.foundAssets', { count: found.assets.length }),
  }
}

export async function svgAssetInsert(
  editor: Editor,
  input: Record<string, unknown>,
  step: Step,
): Promise<ToolExecution> {
  const samples = await import('../samples')
  const asset = await findSvgAsset(samples, input.asset, editor.locale)
  if ('error' in asset) return rejected(editor, asset.error)
  let file: { name: string; bytes: Uint8Array }
  try {
    file = await samples.fetchSvgAsset(asset)
  } catch (error) {
    return rejected(editor, `the asset could not be loaded: ${(error as Error).message}`)
  }
  // the Assets button's insert, with the SVG reader it needs (a DOM), loaded on use
  const { insertAsset } = await import('../store/insert-asset')
  let id: NodeId | undefined
  step(() => {
    id = insertAsset(editor, file)
  })
  return {
    mutated: true,
    output: JSON.stringify({ applied: true, id, asset: asset.id }),
    summary: editor.t('agent.insertedAsset'),
  }
}
