// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Render. jsdom lays nothing out: the preview's pages
// are stand-ins and the page pictures are stubbed; the browser test draws real ones.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { AgentProgress, Reply, ToolExecution } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { editorEdits } from './helpers/editor-edits'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'

const drawn = vi.hoisted(() => [] as { pages: string[]; ratio: number }[])
vi.mock('../src/web/pdf-export/render', () => ({
  sheetPictures: async (
    sheets: HTMLElement[],
    _isCurrent: () => boolean,
    _families: string[],
    ratio: (width: number, height: number) => number,
    onPage?: (done: number, total: number) => void,
  ) => {
    drawn.push({ pages: sheets.map((sheet) => sheet.dataset.pvPage!), ratio: ratio(816, 1056) })
    sheets.forEach((_, i) => onPage?.(i + 1, sheets.length))
    return sheets.map((sheet) => new TextEncoder().encode(`page ${sheet.dataset.pvPage}`))
  },
}))

/** Pages whose picture has no ink, by their 0-based preview index. */
const blank = vi.hoisted(() => new Set<string>())
vi.mock('../src/renderer/ai/blank-picture', () => ({
  isBlankPicture: async (bytes: Uint8Array) =>
    blank.has(new TextDecoder().decode(bytes).replace('page ', '')),
}))

const ruled = vi.hoisted(() => [] as unknown[][])
vi.mock('@gladoffice/platform/agent-render', async (original) => ({
  ...(await original<object>()),
  ruledCanvas: (_canvas: unknown, ...rest: unknown[]) => void ruled.push(rest),
  canvasImage: async () => ({ base64: btoa('ruled!'), mime: 'image/png' }),
}))

const disposers: Array<() => void> = []
afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
  drawn.length = 0
  ruled.length = 0
  vi.unstubAllGlobals()
  blank.clear()
  document.body.replaceChildren()
})
const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}
/** A page preview that mounts `count` pages when shown. */
function preview(count: number) {
  const state = { shown: false, opened: 0 }
  return {
    state,
    port: {
      get shown() {
        return state.shown
      },
      show(shown: boolean) {
        state.shown = shown
        document.querySelector('.pagination-preview')?.remove()
        if (!shown) return
        state.opened++
        const root = document.createElement('div')
        root.className = 'pagination-preview'
        for (let i = 0; i < count; i++) {
          const page = document.createElement('div')
          page.className = 'pv-page'
          page.dataset.pvPage = String(i)
          root.append(page)
        }
        document.body.append(root)
      },
    },
  }
}
async function setup(count = 3, text = 'A') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: text ? [{ type: 'text', text }] : [] }],
    },
  })
  const pages = preview(count)
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => 1,
    edits: editorEdits(editor),
    editable: () => false,
    getNumIds: () => ({ bullet: null, ordered: null }),
    pagePreview: pages.port,
  })
  disposers.push(
    () => editor.destroy(),
    () => adapter.dispose(),
  )
  const context = value(await adapter.surface.inspect({}))
  // a read tool: offered on a read-only document
  expect(context.manifest.tools.map((tool) => tool.name)).toContain('render')
  value(await adapter.surface.beginRun({ runId: 'r', attachmentIds: [] }))
  const render = (
    input: Record<string, unknown>,
    onProgress?: (progress: AgentProgress) => void,
  ): Promise<Reply<ToolExecution>> =>
    adapter.surface.execute(
      { runId: 'r', call: { id: 'c', name: 'render', input } },
      { onProgress },
    )
  return { pages, render }
}

describe('Docs render', () => {
  it('Docs render opens the page preview for the pages and closes it again', async () => {
    const { pages, render } = await setup()
    const result = value(await render({ pages: [2, 3] }))
    expect(drawn).toEqual([{ pages: ['1', '2'], ratio: 1568 / 1056 }])
    expect(result.images).toEqual([
      { base64: btoa('page 1'), mime: 'image/jpeg' },
      { base64: btoa('page 2'), mime: 'image/jpeg' },
    ])
    expect(result.output).toBe('Rendered pages 2, 3 of 3.')
    expect(pages.state).toEqual({ shown: false, opened: 1 })
  })

  it('Docs render draws rulers in points on request', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 8, height: 8, close() {} }))
    const { render } = await setup()
    const result = value(await render({ pages: [1], rulers: true }))
    // a Letter page: 612 x 792 pt, drawn smaller by the ruler bands
    expect(ruled).toEqual([[612, 792, { grid: false }]])
    expect(drawn[0]!.ratio).toBeLessThan(1568 / 1056)
    expect(result.images).toEqual([{ base64: btoa('ruled!'), mime: 'image/png' }])
  })

  it('Docs render leaves an open preview open and refuses pages it does not have', async () => {
    const { pages, render } = await setup(2)
    pages.port.show(true)
    expect(await render({ pages: [5] })).toMatchObject({
      ok: false,
      code: 'invalid',
      message: 'Page 5 does not exist; pages run from 1 to 2.',
    })
    value(await render({ scale: 0.5 }))
    expect(drawn[0]!.ratio).toBeCloseTo(784 / 1056)
    expect(pages.state.shown).toBe(true)
  })

  it('a render of a blank page says the page is blank', async () => {
    const { render } = await setup(3)
    blank.add('1')
    const result = value(await render({ pages: [1, 2] }))
    expect(result.output).toBe('Rendered pages 1, 2 of 3. Page 2 is blank.')
    expect(result.images).toHaveLength(2)
    const empty = await setup(1, '')
    blank.add('0')
    expect(value(await empty.render({})).output).toBe(
      'Rendered page 1 of 1. The document is empty, so the page is blank.',
    )
  })

  it('a render whose only page is blank while the document has content fails', async () => {
    const { render } = await setup(1)
    blank.add('0')
    expect(await render({})).toMatchObject({ ok: false, code: 'stale' })
    // the render tried again before it gave up
    expect(drawn).toHaveLength(2)
  })

  it('Docs render reports each page it draws, which keeps a slow render alive', async () => {
    const { render } = await setup(3)
    const reports: AgentProgress[] = []
    value(await render({ pages: [1, 3] }, (progress) => reports.push(progress)))
    expect(reports).toEqual([
      { done: 0, total: 2 },
      { done: 1, total: 2 },
      { done: 2, total: 2 },
    ])
  })
})
