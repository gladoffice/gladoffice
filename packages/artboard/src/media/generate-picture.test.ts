// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/generated-pictures.md: where the picture goes, and the assistant's tool.
import { fireEvent, render } from '@testing-library/svelte'
import type { Reply } from '@gladoffice/platform'
import { setAiMakes } from '@gladoffice/platform/ai-makes'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import GeneratePictureButton from '../components/toolbar/GeneratePictureButton.svelte'
import { createArtboardAgentSurface } from '../agent/surface'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { editor, findElement } from '../store/editorStore.svelte'
import type { ImageElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import { fillWithSvgPicture } from '../agent/svg-asset-tools'
import { generatePicture } from '../components/generate-picture'
import { drawForAgent } from './generate-picture'

const SRC = 'data:image/png;base64,iVBORw0KGgo='
const ai = vi.hoisted(() => ({ ask: vi.fn(), make: vi.fn() }))
vi.mock('@gladoffice/ai-web/picture-dialog', () => ({ askPicture: ai.ask }))
vi.mock('@gladoffice/ai-web/pictures', async (original) => ({
  ...(await original<typeof import('@gladoffice/ai-web/pictures')>()),
  makePicture: ai.make,
  pictureMaker: async () => ({ id: 'openai', name: 'OpenAI', model: 'm-1', generation: 1 }),
}))
vi.mock('../components/config', async (original) => ({
  ...(await original<typeof import('../components/config')>()),
  getEditorConfig: () => ({}),
}))
vi.mock('../export/images', async (original) => ({
  ...(await original<typeof import('../export/images')>()),
  importImageFile: async () => ({ src: SRC, aspect: 1.5 }),
}))

const MARK = { 'com.gladoffice.generated': { by: 'OpenAI', model: 'm-1' } }
const blob = new Blob(['x'], { type: 'image/png' })
const made = (prompt: string) => ({ blob, prompt, by: 'OpenAI', model: 'm-1' })
const frame = () => findElement(editor.page, 'frame') as ImageElement

beforeEach(() => {
  const doc = createDocument({ name: 'Poster', width: 1000, height: 1000 })
  const el = createImage({ src: '', width: 400, height: 200 })
  el.id = 'frame'
  el.extensions = { 'com.example.planner': 1 }
  doc.pages[0]!.elements = [el]
  editor.loadDoc(doc)
  setAiMakes('pictures')
})
afterEach(() => {
  setAiMakes('none')
  ai.ask.mockReset()
  ai.make.mockReset()
  document.body.replaceChildren()
})

it('a generated picture fills its frame in one undo step, with alt text and the mark', async () => {
  ai.ask.mockResolvedValueOnce(made('a  red kite\nover the sea'))
  await generatePicture('frame')
  expect(ai.ask.mock.calls[0]![0]).toMatchObject({ aspect: 2 })
  expect(frame()).toMatchObject({
    src: SRC,
    naturalAspect: 1.5,
    alt: 'a red kite over the sea',
    extensions: { 'com.example.planner': 1, ...MARK },
    width: 400,
    height: 200,
  })
  // the file keeps the mark
  const saved = parseGladOfficeFile(await serializeDoc(editor.doc))
  expect(JSON.stringify(saved)).toContain('com.gladoffice.generated')
  editor.undo()
  expect(frame().src).toBe('')
  expect(frame().alt).toBeUndefined()
  expect(frame().extensions).toEqual({ 'com.example.planner': 1 })
  expect(editor.canUndo).toBe(false)
})

it('alt text is cut at a whole character', async () => {
  ai.ask.mockResolvedValueOnce(made('🪁'.repeat(200)))
  await generatePicture('frame')
  expect(frame().alt).toBe('🪁'.repeat(125))
})

it('without a frame it is a new picture', async () => {
  ai.ask.mockResolvedValueOnce(made('a kite'))
  await generatePicture()
  expect(ai.ask.mock.calls[0]![0]).not.toHaveProperty('aspect')
  expect(editor.page.elements).toHaveLength(2)
  expect(editor.page.elements[1]).toMatchObject({ src: SRC, alt: 'a kite', extensions: MARK })
  editor.undo()
  expect(editor.page.elements).toHaveLength(1)
  // the frame went while the provider drew
  ai.ask.mockImplementationOnce(async () => {
    editor.deleteElements(['frame'])
    return made('a kite')
  })
  await generatePicture('frame')
  expect(editor.page.elements).toHaveLength(1)
  expect(editor.page.elements[0]).toMatchObject({ src: SRC, extensions: MARK })
})

it('a cancelled dialog changes nothing', async () => {
  ai.ask.mockResolvedValueOnce(null)
  const before = editor.doc
  await generatePicture('frame')
  expect(editor.doc).toBe(before)
})

it('another picture in its place drops the mark', async () => {
  ai.ask.mockResolvedValueOnce(made('a kite'))
  await generatePicture('frame')
  editor.setImageSource(['frame'], 'data:image/png;base64,AAAA', 1)
  expect(frame().extensions).toEqual({ 'com.example.planner': 1 })
  ai.ask.mockResolvedValueOnce(made('a kite'))
  await generatePicture('frame')
  editor.updateElements(['frame'], (el) => {
    if (el.type === 'image') fillWithSvgPicture(el, { src: SRC, aspect: 1 })
  })
  expect(frame().extensions).toEqual({ 'com.example.planner': 1 })
})

it('the Elements panel offers a new one', async () => {
  const { default: ElementsPanel } = await import('../components/panels/ElementsPanel.svelte')
  const { container } = render(ElementsPanel)
  expect(
    container.querySelector('[data-command="panel.elements.Generate a picture"]'),
  ).not.toBeNull()
})

it('the control asks for the class that hides it without a picture provider', async () => {
  const { container } = render(GeneratePictureButton, { id: 'frame', command: 'x', look: 'y' })
  const button = container.querySelector('button')!
  expect([...button.classList]).toEqual(
    expect.arrayContaining(['gladoffice-ai', 'gladoffice-ai-pictures']),
  )
  ai.ask.mockResolvedValueOnce(null)
  await fireEvent.click(button)
  await vi.waitFor(() => expect(ai.ask).toHaveBeenCalled())
})

it('the assistant has the tool only with a picture provider, asks first, and refuses an outside run', async () => {
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  const agent = createArtboardAgentSurface()
  const names = async () => value(await agent.inspect({})).manifest.tools.map((entry) => entry.name)
  expect(await names()).toContain('generate_picture')
  setAiMakes('none')
  expect(await names()).not.toContain('generate_picture')
  setAiMakes('fill')

  ai.make.mockResolvedValue(blob)
  let op = 0
  const run = async (runId: string, input: object, outside = false) => {
    value(await agent.inspect({ outside }))
    value(await agent.beginRun({ runId, attachmentIds: [], outside }))
    const call = { id: `c${++op}`, name: 'generate_picture', input: { ...input } }
    // the dock asks with this before it runs the call
    expect(value(await agent.assess!({ runId, call }))).toEqual({
      kind: 'generate-picture',
      name: 'a kite',
    })
    const done = await agent.execute({ runId, call })
    value(await agent.endRun({ runId }))
    return value(done)
  }
  await run('r1', { prompt: 'a kite', id: 'frame' })
  expect(ai.make.mock.calls[0]![1]).toMatchObject({ prompt: 'a kite', aspect: 2, model: 'm-1' })
  expect(frame()).toMatchObject({ src: SRC, alt: 'a kite', extensions: MARK })
  editor.undo()
  expect(frame().src).toBe('')

  await run('r2', { prompt: 'a kite', shape: 'square' })
  expect(ai.make.mock.calls[1]![1]).toMatchObject({ aspect: 1 })
  expect(editor.page.elements).toHaveLength(2)

  // an equation keeps its own source
  editor.updateElements(['frame'], (el) => {
    if (el.type === 'image') el.equation = 'x^2'
  })
  const wrong = await run('r4', { prompt: 'a kite', id: 'frame' })
  expect(wrong.isError).toBe(true)
  expect(ai.make).toHaveBeenCalledTimes(2)

  const refused = await run('r3', { prompt: 'a kite' }, true)
  expect(refused.isError).toBe(true)
  expect(ai.make).toHaveBeenCalledTimes(2)
})

it('a picture the user paid for is used by the next call when an edit refused the first', async () => {
  const progress = vi.fn()
  vi.useFakeTimers()
  try {
    ai.make.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve(blob), 60_000)),
    )
    const run = { signal: new AbortController().signal, progress }
    const input = { prompt: 'a boat', id: 'frame' }
    const first = drawForAgent(editor, input, run)
    await vi.advanceTimersByTimeAsync(60_000)
    // the call stays alive past the RPC's 30 seconds
    expect(progress.mock.calls.length).toBeGreaterThanOrEqual(5)
    expect(await first).toMatchObject({ id: 'frame' })
    // the first was never placed
    const second = await drawForAgent(editor, input, run)
    if ('error' in second) throw new Error(second.error)
    expect(ai.make).toHaveBeenCalledTimes(1)
    editor.mapDocument((doc) => second.put(doc))
    expect(frame()).toMatchObject({ src: SRC, alt: 'a boat' })
    // placed: the same description draws a new one
    ai.make.mockResolvedValueOnce(blob)
    await drawForAgent(editor, input, run)
    expect(ai.make).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
