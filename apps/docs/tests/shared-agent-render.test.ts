// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Render. jsdom lays nothing out: the preview's pages
// are stand-ins and the page pictures are stubbed; the browser test draws real ones.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'

const drawn = vi.hoisted(() => [] as { pages: string[]; ratio: number }[])
vi.mock('../src/web/pdf-export/render', () => ({
  sheetPictures: async (
    sheets: HTMLElement[],
    _isCurrent: () => boolean,
    _families: string[],
    ratio: (width: number, height: number) => number,
  ) => {
    drawn.push({ pages: sheets.map((sheet) => sheet.dataset.pvPage!), ratio: ratio(816, 1056) })
    return sheets.map((sheet) => new TextEncoder().encode(`page ${sheet.dataset.pvPage}`))
  },
}))

const disposers: Array<() => void> = []
afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
  drawn.length = 0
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
async function setup(count = 3) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'A' }] }],
    },
  })
  const pages = preview(count)
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => 1,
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
  const render = (input: Record<string, unknown>): Promise<Reply<ToolExecution>> =>
    adapter.surface.execute({ runId: 'r', call: { id: 'c', name: 'render', input } })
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
})
