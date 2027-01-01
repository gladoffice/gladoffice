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
  requestQuality,
  requestSettings,
  type TraceRequest,
  type TraceResult,
  withTexts,
} from '@gladoffice/trace-wasm'
import { rememberedOcrLanguage } from '@gladoffice/i18n/ocr-languages'
import type { NodeId } from '../model/types'
import type { Editor } from '../store/editor.svelte'
import type { KeptText } from '../trace/keep-text'
import type { HrefTracer } from './svg-ops'
import { opSchema } from './svg-ops-catalog'
import '../i18n/en-late'

const { op: _op, ...TRACE_FIELDS } = opSchema('traceImage').properties!

/**
 * The picture traced with Automatic's settings or a preset's, the colour count fixed if asked;
 * a stopped run's signal ends the trace
 */
export type Tracer = (
  picture: Blob,
  request: TraceRequest,
  signal?: AbortSignal,
  /** hears the share of each stage of Keep text as text, which takes some seconds a line */
  progress?: (share: number) => void,
) => Promise<TraceResult>
/** Runs one change of the editor's history as a step of the current run */
export type Step = (change: () => void) => void

export const SVG_TRACE_TOOL: AgentToolCapability = {
  tool: {
    name: 'svg_trace',
    description:
      'Trace a picture into vector shapes, as Edit › Trace image does: one group per colour, just above the picture, which is hidden unless keepOriginal. image: the id of an image layer. The same as svg_apply {op: "traceImage"}; the answer gives the new group id in created. One undo step.',
    // traceImage's fields, so the two never drift apart
    inputSchema: { type: 'object', properties: TRACE_FIELDS, required: ['image'] },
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
export const workerTracer: Tracer = async (picture, request, signal, progress) => {
  const { TraceClient } = await import('@gladoffice/trace-wasm/client')
  const client = new TraceClient()
  // the step guard commits nothing after a stop; this frees the core the trace still holds
  const stop = () => client.dispose()
  signal?.addEventListener('abort', stop)
  if (signal?.aborted) stop()
  try {
    let kept: KeptText | null = null
    if (request.keepText) {
      const { keepText } = await import('../trace/trace-dialog')
      const stopped = signal ?? new AbortController().signal
      kept = await keepText(client, picture, request.language ?? 'eng', stopped, progress)
    }
    const opened = await client.open(kept?.ground ?? picture, requestQuality(request))
    const settings = requestSettings(request, () => opened.auto)
    const { result } = await client.request<'traced'>({ type: 'trace', settings })
    return kept ? withTexts(result, kept.texts, kept.width, settings) : result
  } finally {
    signal?.removeEventListener('abort', stop)
    client.dispose()
  }
}

/**
 * svg_apply's traceImage in the app: the picture read as Trace image reads it, traced by `tracer`;
 * its text in the language last chosen in Recognize text, else the interface's (`locale`)
 */
export const hrefTracer =
  (
    tracer: Tracer,
    locale: string,
    signal?: AbortSignal,
    progress?: (share: number) => void,
  ): HrefTracer =>
  async (href, request, box) => {
    const { pictureOf } = await import('../trace/trace-dialog')
    const language = request.language ?? rememberedOcrLanguage(locale)
    return tracer(
      await pictureOf(href, box),
      request.keepText ? { ...request, language } : request,
      signal,
      progress,
    )
  }

function rejected(editor: Editor, error: string): ToolExecution {
  return {
    output: JSON.stringify({ applied: false, error }),
    isError: true,
    summary: editor.t('agent.rejected'),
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
