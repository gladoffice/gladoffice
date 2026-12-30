// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Render. jsdom draws nothing: the canvas, the DOM capture
// and the encoder are stubbed; the browser test draws real pixels.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentSurface, EditorContext, OfficeFile, Reply } from '@gladoffice/platform'
import { mountEditor } from '../src/index'

const captured = vi.hoisted(() => [] as { kind: string; width: number; height: number }[])
const captureOptions = vi.hoisted(() => [] as { font?: unknown }[])
vi.mock('modern-screenshot', () => ({
  domToForeignObjectSvg: async (_node: unknown, options: { font?: unknown }) => {
    captureOptions.push(options)
    return {}
  },
}))
// the faces the preview draws, as pictureFonts finds them for the node it is given
vi.mock('@gladoffice/fonts/picture', () => ({
  pictureFonts: () => async (node: Element) => ({ cssText: `/* ${node.nodeName} */` }),
}))
vi.mock('@gladoffice/platform/agent-render', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/agent-render')>()),
  svgCanvas: async (_svg: unknown, width: number, height: number, ratio: number) => {
    captured.push({ kind: 'frame', width: width * ratio, height: height * ratio })
    return { width: Math.round(width * ratio), height: Math.round(height * ratio) }
  },
  canvasImage: async (canvas: { width: number; height: number }) => {
    captured.push({ kind: 'encode', width: canvas.width, height: canvas.height })
    return { base64: 'QUJD', mime: 'image/png' }
  },
}))

afterEach(() => {
  document.body.replaceChildren()
  captured.length = 0
  captureOptions.length = 0
  vi.restoreAllMocks()
})
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect ??= () => new DOMRect()

async function open(name: string, text: string) {
  const file: OfficeFile = {
    id: 'f1',
    name,
    bytes: new TextEncoder().encode(text),
    mimeType: 'text/plain',
    lastModified: 1,
  }
  const context: EditorContext = {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    agentSessionId: 'code-render',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  const host = document.body.appendChild(document.createElement('div'))
  const agent = (await mountEditor(host, context)).agent as AgentSurface
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  const tools = value(await agent.inspect({})).manifest.tools.map((tool) => tool.name)
  value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
  const render = (input: Record<string, unknown> = {}) =>
    agent.execute({ runId: 'r', call: { id: 'c', name: 'render', input } })
  return { host, tools, render }
}

describe('Code & Text render', () => {
  it('text render is offered only for a file type with a preview', async () => {
    const text = [
      'text_read',
      'text_apply',
      'text_diff',
      'text_list',
      'text_project_read',
      'text_project_write',
    ]
    expect((await open('main.ts', 'let a = 1\n')).tools).toEqual(text)
    expect((await open('notes.md', '# Hi\n')).tools).toEqual([...text, 'render'])
  })

  it('text render draws the preview frame in view', async () => {
    const { host, render } = await open('notes.md', '# Hi\n')
    const frame = host.querySelector<HTMLIFrameElement>('.code-preview iframe')!
    Object.defineProperty(frame, 'clientWidth', { value: 600 })
    Object.defineProperty(frame, 'clientHeight', { value: 400 })
    const reply = await render()
    expect(reply).toMatchObject({
      ok: true,
      value: { images: [{ base64: 'QUJD', mime: 'image/png' }], summary: 'Rendered the preview' },
    })
    // the long side reaches the default 1568 px
    expect(captured[0]).toEqual({ kind: 'frame', width: 1568, height: (400 * 1568) / 600 })
  })

  it('text render inlines only the font slices the preview draws', async () => {
    const { host, render } = await open('notes.md', '# Hi\n')
    const frame = host.querySelector<HTMLIFrameElement>('.code-preview iframe')!
    Object.defineProperty(frame, 'clientWidth', { value: 600 })
    Object.defineProperty(frame, 'clientHeight', { value: 400 })
    expect((await render()).ok).toBe(true)
    // pictureFonts' choice for the frame's document, not modern-screenshot's default
    expect(captureOptions[0]!.font).toEqual({ cssText: '/* HTML */' })
  })

  it('text render draws an SVG preview at its own size', async () => {
    // jsdom has no image decoding
    HTMLImageElement.prototype.decode = async () => undefined
    const context = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '' }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    )
    const { render } = await open(
      'logo.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"></svg>',
    )
    const reply = await render({ scale: 0.5 })
    expect(reply.ok).toBe(true)
    expect(context.drawImage).toHaveBeenCalled()
    expect(captured.at(-1)!.kind).toBe('encode')
  })
})
