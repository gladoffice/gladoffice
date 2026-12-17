// SPDX-License-Identifier: Apache-2.0
// The SVG agent's trace and asset tools (docs/spec/svg-editor.md, AI, Trace and assets in the
// app): each is one step of the editor's history, undone with the run.
import type { ToolExecution } from '@gladoffice/platform'
import type { TraceResult } from '@gladoffice/trace-wasm'
import { svgAssetHits } from '@gladoffice/artboard/agent/svg-asset-tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeProject } from '../bones/testing'
import { createImage, createRect } from '../model/factories'
import type { GroupNode, ImageNode } from '../model/types'
import { Editor } from '../store/editor.svelte'
import * as samples from '../samples'
import { createSvgAgentSurface, type SvgSurfaceOptions } from './surface'

/** a 100 × 50 trace: a white background and a red square */
const RESULT: TraceResult = {
  width: 100,
  height: 50,
  palette: [
    [255, 255, 255],
    [255, 0, 0],
  ],
  background: 0,
  shapes: [
    {
      color: 0,
      subpaths: [
        [
          { type: 'M', x: 0, y: 0 },
          { type: 'L', x: 100, y: 0 },
          { type: 'L', x: 100, y: 50 },
          { type: 'Z' },
        ],
      ],
    },
    {
      color: 1,
      subpaths: [
        [
          { type: 'M', x: 10, y: 10 },
          { type: 'L', x: 20, y: 10 },
          { type: 'L', x: 20, y: 20 },
          { type: 'Z' },
        ],
      ],
    },
  ],
}

function setup(options: Partial<SvgSurfaceOptions> = {}) {
  const editor = new Editor()
  const image = createImage({
    id: 'photo',
    width: 200,
    height: 100,
    href: 'data:image/png;base64,iVBORw0KGgo=',
  })
  editor.document.replaceProject(
    {
      ...makeProject({ bones: [] }),
      nodes: { photo: image, box: createRect({ id: 'box' }) },
      rootIds: ['photo', 'box'],
    },
    true,
  )
  const traced: { preset: string; colors?: number }[] = []
  const surface = createSvgAgentSurface({
    editor,
    trace: async (_picture, request) => {
      traced.push(request)
      return RESULT
    },
    ...options,
  })
  let calls = 0
  const begin = async (runId: string) => {
    expect((await surface.beginRun({ runId, attachmentIds: [] })).ok).toBe(true)
  }
  const call = async (runId: string, name: string, input: Record<string, unknown>) => {
    const reply = await surface.execute({ runId, call: { id: `c${++calls}`, name, input } })
    if (!reply.ok) throw new Error(reply.message)
    return reply.value as ToolExecution
  }
  return { editor, surface, begin, call, traced }
}
const out = (result: ToolExecution) => JSON.parse(result.output) as Record<string, any>

afterEach(() => vi.restoreAllMocks())

describe('svg_trace', () => {
  it('svg_trace traces an image layer into one group per colour as one undo step', async () => {
    const { editor, surface, begin, call, traced } = setup()
    const tools = await surface.inspect({})
    expect(tools.ok && tools.value.manifest.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(['svg_trace', 'svg_asset_search', 'svg_asset_insert']),
    )
    const before = editor.document.project
    await begin('r')
    const result = await call('r', 'svg_trace', { image: 'photo', preset: 'flat', colors: 4 })
    expect(result.isError).not.toBe(true)
    expect(result.mutated).toBe(true)
    expect(traced).toEqual([{ preset: 'flat', colors: 4 }])
    // svg_apply's traceImage under its own name: the group id in created
    const answer = out(result)
    expect(answer).toMatchObject({ applied: true, created: [expect.any(String)] })
    const id = answer.created[0]
    const project = editor.document.project
    const group = project.nodes[id] as GroupNode
    expect(group.type).toBe('group')
    // just above the picture, one group per colour, the picture hidden
    expect(project.rootIds).toEqual(['photo', id, 'box'])
    expect(group.children).toHaveLength(2)
    expect((project.nodes.photo as ImageNode).visible).toBe(false)
    expect(await surface.endRun({ runId: 'r' })).toMatchObject({ ok: true })
    expect(await surface.undoRun({ runId: 'r' })).toEqual({ ok: true, value: 'undone' })
    expect(editor.document.project).toEqual(before)
  })

  it('a stopped run stops its trace: the tracer gets the run signal and ends its worker', async () => {
    const signals: (AbortSignal | undefined)[] = []
    const s = setup({
      trace: async (_picture, _request, signal) => {
        signals.push(signal)
        s.surface.abortRun()
        return RESULT
      },
    })
    await s.begin('r')
    await s.call('r', 'svg_trace', { image: 'photo' }).catch(() => undefined)
    expect(signals).toHaveLength(1)
    expect(signals[0]?.aborted).toBe(true)
    // the worker's tracer: a stop disposes its client, which ends the worker at once
    const disposed = vi.fn()
    const asked = vi.fn()
    vi.doMock('@gladoffice/trace-wasm/client', () => ({
      TraceClient: class {
        #reject?: (error: Error) => void
        request = () => {
          asked()
          return new Promise((_, reject) => (this.#reject = reject))
        }
        open = () => this.request()
        dispose = () => {
          disposed()
          this.#reject?.(new DOMException('Cancelled', 'AbortError'))
        }
      },
    }))
    const { workerTracer } = await import('./trace-assets')
    const stop = new AbortController()
    const traced = workerTracer(new Blob(), { preset: 'auto' }, stop.signal)
    await vi.waitFor(() => expect(asked).toHaveBeenCalled())
    expect(disposed).not.toHaveBeenCalled()
    stop.abort()
    await vi.waitFor(() => expect(disposed).toHaveBeenCalled())
    await expect(traced).rejects.toMatchObject({ name: 'AbortError' })
    vi.doUnmock('@gladoffice/trace-wasm/client')
  })

  it('a trace run again after an edit meanwhile traces its picture once', async () => {
    let traces = 0
    const s = setup({
      trace: async () => {
        traces += 1
        // the user edits while the picture traces, so the batch runs again on the new drawing
        if (traces === 1) s.editor.document.replaceProject({ ...s.editor.document.project }, false)
        return RESULT
      },
    })
    await s.begin('r')
    expect(out(await s.call('r', 'svg_trace', { image: 'photo' }))).toMatchObject({
      applied: true,
    })
    expect(traces).toBe(1)
  })

  it('svg_trace refuses a layer that is not an image and an attachment for now', async () => {
    const { editor, begin, call, traced } = setup()
    const before = editor.document.project
    await begin('r')
    const rect = await call('r', 'svg_trace', { image: 'box' })
    expect(rect.isError).toBe(true)
    expect(rect.output).toContain('box is not an image layer')
    const missing = await call('r', 'svg_trace', { image: 'nope' })
    expect(missing.isError).toBe(true)
    const attached = await call('r', 'svg_trace', { image: 'attachment:0' })
    expect(attached.isError).toBe(true)
    expect(attached.output).toContain('attachment')
    const preset = await call('r', 'svg_trace', { image: 'photo', preset: 'sketch' })
    expect(preset.isError).toBe(true)
    // a batch traces its pictures before it checks the ops (traceBatch): only the image was traced
    expect(traced).toEqual([{ preset: 'sketch' }])
    expect(editor.document.project).toBe(before)
  })
})

describe('svg_asset_search and svg_asset_insert', () => {
  it('svg_asset_search finds the same assets as the design agent', async () => {
    const { begin, call } = setup()
    await begin('r')
    const found = out(await call('r', 'svg_asset_search', { query: 'bouncing ball', limit: 3 }))
    expect(found.assets[0]).toMatchObject({ id: 'svg-bouncing-ball', animated: true })
    // the one shared search of @gladoffice/artboard, as the design agent calls it
    expect(found).toEqual(await svgAssetHits(samples, { query: 'bouncing ball', limit: 3 }, 'en'))
    // the picker's filters
    const other = { query: 'bouncing ball', category: 'people' }
    expect(out(await call('r', 'svg_asset_search', other)).assets).toEqual([])
    expect((await call('r', 'svg_asset_search', {})).isError).toBe(true)
  })

  it('svg_asset_insert inserts an asset as one group, undone with the run', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50">' +
      '<rect x="0" y="0" width="40" height="50" fill="#ff0000"/>' +
      '<circle cx="75" cy="25" r="25" fill="#00ff00"/></svg>'
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(svg))
    const { editor, surface, begin, call } = setup()
    const before = editor.document.project
    await begin('r')
    const result = await call('r', 'svg_asset_insert', { asset: 'svg-bouncing-ball' })
    expect(result.isError).not.toBe(true)
    expect(result.mutated).toBe(true)
    const { id } = out(result)
    const project = editor.document.project
    expect(project.rootIds).toEqual(['photo', 'box', id])
    expect((project.nodes[id] as GroupNode).children).toHaveLength(2)
    expect(editor.selection.selectedIds).toEqual([id])
    const unknown = await call('r', 'svg_asset_insert', { asset: 'no-such-asset' })
    expect(unknown.isError).toBe(true)
    expect(unknown.output).toContain('svg_asset_search')
    expect(await surface.endRun({ runId: 'r' })).toMatchObject({ ok: true })
    expect(await surface.undoRun({ runId: 'r' })).toEqual({ ok: true, value: 'undone' })
    expect(editor.document.project).toEqual(before)
  })
})
