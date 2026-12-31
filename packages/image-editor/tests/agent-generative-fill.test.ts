// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The assistant's generative_fill (docs/spec/generated-pictures.md, Assistant, CLI and MCP). The
// provider and the canvas codecs are stand-ins.
import type { Reply } from '@gladoffice/platform'
import { setAiMakes } from '@gladoffice/platform/ai-makes'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPictureAgentSurface } from '../src/agent/surface'
import { PictureDoc } from '../src/doc'
import { at, solid, stubBrowser } from './harness'

const ai = vi.hoisted(() => ({ make: vi.fn() }))
vi.mock('@gladoffice/ai-web/pictures', async (original) => ({
  ...(await original<typeof import('@gladoffice/ai-web/pictures')>()),
  makePictures: ai.make,
  pictureMaker: async () => ({ id: 'openai', name: 'OpenAI', model: 'm-1', generation: 1 }),
}))
vi.mock('../src/convert', async (original) => ({
  ...(await original<typeof import('../src/convert')>()),
  encodeAs: async () => new Blob(['x'], { type: 'image/png' }),
}))
vi.mock('../src/codec', async (original) => ({
  ...(await original<typeof import('../src/codec')>()),
  decode: async () => ({ pixels: solid(96, 64, [255, 0, 0, 255]) }),
}))

const [W, H] = [40, 30]
const WHITE = [255, 255, 255, 255]
const blob = new Blob(['x'], { type: 'image/png' })
const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}
beforeEach(() => {
  stubBrowser()
  setAiMakes('fill')
})
afterEach(() => {
  setAiMakes('none')
  ai.make.mockReset()
  vi.restoreAllMocks()
})

function open() {
  const doc = new PictureDoc(W, H, solid(W, H, WHITE))
  const busy = vi.fn()
  const surface = createPictureAgentSurface({
    doc: () => doc,
    colors: () => ({ foreground: '#000000', background: '#ffffff' }),
    readsPictures: () => false,
    selectionChanged: () => {},
    undo: () => doc.undo(),
    busy,
  })
  const select = () => {
    const mask = new Uint8Array(W * H)
    for (let y = 10; y < 16; y++) mask.fill(255, y * W + 10, y * W + 20)
    doc.selection = mask
  }
  const call = (prompt: string) => ({ id: 'c', name: 'generative_fill', input: { prompt } })
  const begin = async (outside = false) => {
    value(await surface.inspect({ outside }))
    value(await surface.beginRun({ runId: 'r', attachmentIds: [], outside }))
  }
  return { doc, busy, surface, select, call, begin }
}

it('generative_fill is there only with a provider that fills, and the prompt says so', async () => {
  const { surface } = open()
  const manifest = async () => value(await surface.inspect({})).manifest
  const names = async () => (await manifest()).tools.map((tool) => tool.name)
  expect(await names()).toContain('generative_fill')
  expect((await manifest()).systemPrompt).not.toContain('Pictures are never generated')
  for (const makes of ['pictures', 'none'] as const) {
    setAiMakes(makes)
    expect(await names()).not.toContain('generative_fill')
    expect((await manifest()).systemPrompt).toContain('Pictures are never generated')
  }
})

it('the assistant fills the selection after the question, as one step Undo run takes back', async () => {
  const { doc, busy, surface, select, call, begin } = open()
  select()
  await begin()
  expect(value(await surface.assess!({ runId: 'r', call: call('a kite') }))).toEqual({
    kind: 'change-picture',
    name: 'a kite',
  })
  expect(ai.make).not.toHaveBeenCalled()
  ai.make.mockImplementationOnce(async () => {
    // no manual edit joins it while the provider draws
    expect(busy.mock.calls.map(([on]) => on)).toEqual([true])
    return [blob]
  })
  const done = value(await surface.execute({ runId: 'r', call: call('a kite') }))
  expect(done).toMatchObject({ mutated: true, summary: 'AI: Generative fill' })
  expect(busy.mock.calls.at(-1)).toEqual([false])
  const request = ai.make.mock.calls[0]![1]
  expect(request).toMatchObject({ prompt: 'a kite', model: 'm-1' })
  expect(Object.keys(request.fill)).toEqual(['image', 'transparent', 'white'])
  expect(doc.layers.map((layer) => layer.name)[1]).toBe('Generative fill')
  expect(doc.history.size).toBe(1)
  expect(at(doc.flatten(), 12, 12)).toEqual([255, 0, 0, 255])
  expect(at(doc.flatten(), 9, 12)).toEqual(WHITE)
  value(await surface.endRun({ runId: 'r' }))
  expect(value(await surface.undoRun({ runId: 'r' }))).toBe('undone')
  expect(doc.layers).toHaveLength(1)
})

it('without a selection nothing is asked or sent, and a failure changes nothing', async () => {
  const { doc, surface, select, call, begin } = open()
  await begin()
  expect(value(await surface.assess!({ runId: 'r', call: call('a kite') }))).toBeNull()
  const none = value(await surface.execute({ runId: 'r', call: call('a kite') }))
  expect(none).toMatchObject({ isError: true, output: expect.stringContaining('select') })
  expect(ai.make).not.toHaveBeenCalled()
  select()
  value(await surface.inspect({}))
  const { PictureError } = await import('@gladoffice/ai-web/pictures')
  ai.make.mockRejectedValueOnce(new PictureError('refused'))
  const refused = value(await surface.execute({ runId: 'r', call: call('a kite') }))
  expect(refused).toMatchObject({ isError: true, output: expect.stringContaining('refused') })
  expect(doc.layers).toHaveLength(1)
  expect(doc.history.size).toBe(0)
})

it('a stopped fill adds nothing, and an outside run never reaches the provider', async () => {
  const { doc, busy, surface, select, call, begin } = open()
  select()
  await begin()
  ai.make.mockImplementationOnce(
    (_maker: unknown, _request: unknown, signal: AbortSignal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  )
  const running = surface.execute({ runId: 'r', call: call('a kite') })
  await vi.waitFor(() => expect(ai.make).toHaveBeenCalled())
  void surface.endRun({ runId: 'r' })
  expect((await running).ok).toBe(false)
  expect(busy.mock.calls.at(-1)).toEqual([false])
  expect(doc.layers).toHaveLength(1)

  const outside = open()
  outside.select()
  await outside.begin(true)
  const refused = value(await outside.surface.execute({ runId: 'r', call: call('a kite') }))
  expect(refused.isError).toBe(true)
  expect(ai.make).toHaveBeenCalledTimes(1)
})
