// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Render. jsdom draws nothing: the rasterizer and the
// encoder are stubbed here; the browser test draws real pixels.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import { editor } from '../store/editorStore.svelte'
import { createDocument, createPage } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'

const drawn = vi.hoisted(() => [] as { number?: number; scale?: number; width: number }[])
const fontSets = vi.hoisted(() => [] as unknown[])
vi.mock('../export/rasterize', () => ({
  pictureFonts: () => async () => false,
  rasterizePageToCanvas: async (
    _page: unknown,
    width: number,
    height: number,
    { fonts, ...opts }: { scale?: number; number?: number; fonts?: unknown },
  ) => {
    drawn.push({ width, ...opts })
    fontSets.push(fonts)
    return { width: Math.round(width * opts.scale!), height: Math.round(height * opts.scale!) }
  },
}))
vi.mock('@gladoffice/platform/agent-render', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/agent-render')>()),
  canvasImage: async (canvas: { width: number }) => ({
    base64: btoa(`w${canvas.width}`),
    mime: 'image/png',
  }),
}))

function open() {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages.push(createPage(), createPage())
  editor.loadDoc(doc)
  editor.pageIndex = 1
  return createArtboardAgentSurface()
}
const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}
async function render(input: Record<string, unknown>): Promise<Reply<ToolExecution>> {
  const agent = open()
  value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
  return agent.execute({ runId: 'r', call: { id: 'c', name: 'render', input } })
}

beforeEach(() => {
  drawn.length = 0
  fontSets.length = 0
})

describe('artboard render', () => {
  it('render draws the current slide at the default size', async () => {
    const result = value(await render({}))
    expect(drawn).toEqual([{ width: 1920, number: 2, scale: 1568 / 1920 }])
    expect(result.images).toEqual([{ base64: btoa('w1568'), mime: 'image/png' }])
    expect(result.output).toContain('page 1: 1920×1080 px drawn at 1568×882')
    expect(result.mutated).toBeUndefined()
  })

  it('render draws the listed pages at the asked scale', async () => {
    const result = value(await render({ pages: [0, 2], scale: 0.5 }))
    expect(drawn.map((d) => d.number)).toEqual([1, 3])
    expect(drawn[0]!.scale).toBeCloseTo(784 / 1920)
    expect(result.images).toHaveLength(2)
  })

  it('render draws its pages with one set of picture fonts', async () => {
    value(await render({ pages: [0, 1, 2] }))
    expect(fontSets).toHaveLength(3)
    expect(fontSets[0]).toBeTypeOf('function')
    expect(new Set(fontSets).size).toBe(1)
  })

  it('render rejects pages that do not exist and scales out of range', async () => {
    expect(await render({ pages: [3] })).toMatchObject({
      ok: false,
      code: 'invalid',
      message: 'Page 3 does not exist; pages run from 0 to 2.',
    })
    expect(await render({ pages: [0, 1, 2, 0, 1] })).toMatchObject({ ok: false, code: 'invalid' })
    expect(await render({ scale: 3 })).toMatchObject({ ok: false, code: 'invalid' })
    expect(drawn).toEqual([])
  })

  it('render stays available in Slide Master view, where edits are refused', async () => {
    const agent = open()
    editor.enterMasterView()
    try {
      const context = value(await agent.inspect({}))
      expect(context.manifest.tools.map((t) => t.name)).toContain('render')
      value(await agent.beginRun({ runId: 'm', attachmentIds: [] }))
      const result = value(
        await agent.execute({ runId: 'm', call: { id: 'c', name: 'render', input: {} } }),
      )
      // the slide the view left, from the slides as saved
      expect(drawn.map((d) => d.number)).toEqual([2])
      expect(result.images).toHaveLength(1)
    } finally {
      editor.closeMasterView()
    }
  })
})
