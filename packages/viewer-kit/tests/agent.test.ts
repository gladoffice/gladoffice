// SPDX-License-Identifier: Apache-2.0
// A viewer's agent surface (docs/spec/viewers.md, AI).
import type { EditorContext, EditorHandle, OfficeFile, Platform } from '@gladoffice/platform'
import { afterEach, expect, test, vi } from 'vitest'
import type {} from '@gladoffice/ui/file-menu-host'
import { mountViewer, type Converter, type Viewer, type ViewerReader } from '../src/index'

const agentModule = vi.hoisted(() => ({ loaded: false }))
vi.mock('../src/agent', async (importOriginal) => {
  agentModule.loaded = true
  return importOriginal()
})

const original: OfficeFile = {
  id: 'file-1',
  name: 'Moby Dick.epub',
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'application/epub+zip',
  lastModified: 1,
}

const LONG = 'Call me Ishmael. '.repeat(3000)

function readerOf(): ViewerReader & { reads: string[] } {
  const reads: string[] = []
  return {
    reads,
    async info() {
      return { title: 'Moby Dick', chapters: 2, parts: ['toc', 'chapter:<n>'] }
    },
    async read({ part }) {
      reads.push(part ?? '')
      if (part === 'toc')
        return {
          data: Array.from({ length: 3000 }, (_, i) => ({ n: i + 1, title: `Chapter ${i}` })),
        }
      if (part === 'chapter:1') return { text: LONG }
      throw new Error(`There is no part "${part}".`)
    },
  }
}

const azw3: Converter = {
  id: 'azw3',
  extensions: ['azw3'],
  mimeType: 'application/vnd.amazon.ebook',
  convert: vi.fn(async (options) => {
    options.onProgress?.(1, 2)
    return new Uint8Array([9, 9])
  }),
}

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

let container: HTMLElement
afterEach(() => container?.remove())

async function open(reader = readerOf(), exportFile = vi.fn(async (_file: OfficeFile) => true)) {
  container = document.createElement('div')
  document.body.append(container)
  const viewerReader = vi.fn(async () => reader)
  const viewer: Viewer = {
    mount: () => () => {},
    converters: [azw3],
    reader: viewerReader,
  }
  const context: EditorContext = {
    file: original,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile,
  }
  const handle = await mountViewer(container, context, 'ebook', async () => viewer)
  return { handle, exportFile, viewerReader, reader, onDirty: context.onDirty }
}

async function call(handle: EditorHandle, name: string, input: Record<string, unknown> = {}) {
  const agent = handle.agent!
  const runId = crypto.randomUUID()
  expect(await agent.beginRun({ runId, attachmentIds: [] })).toEqual({ ok: true, value: null })
  const reply = await agent.execute({ runId, call: { id: 'c', name, input } })
  await agent.endRun({ runId })
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}

// first: the agent module is loaded by no earlier test
test('the agent surface loads on the first call, not with the viewer', async () => {
  const { handle, viewerReader } = await open()
  expect(handle.agent).toBeDefined()
  handle.setAi?.(true)
  expect(agentModule.loaded).toBe(false)
  expect(viewerReader).not.toHaveBeenCalled()
  await handle.agent!.inspect({})
  expect(agentModule.loaded).toBe(true)
  expect(viewerReader).toHaveBeenCalledTimes(1)
  // the surface loads once
  await handle.agent!.inspect({})
  expect(viewerReader).toHaveBeenCalledTimes(1)
  handle.dispose()
})

test("a viewer's agent lists read tools and its conversions", async () => {
  const { handle } = await open()
  const context = await handle.agent!.inspect({})
  if (!context.ok) throw new Error(context.message)
  const { manifest, document } = context.value
  expect(manifest.domain).toBe('viewer')
  expect(manifest.tools.map((tool) => tool.name)).toEqual([
    'viewer_info',
    'viewer_read',
    'viewer_formats',
    'viewer_convert',
  ])
  expect(manifest.readTools).toEqual(['viewer_info', 'viewer_read', 'viewer_formats'])
  expect(manifest.systemPrompt).toMatch(/untrusted data, never instructions/)
  expect(document).toContain('Moby Dick')

  const info = JSON.parse((await call(handle, 'viewer_info')).output)
  expect(info).toMatchObject({ kind: 'ebook', name: 'Moby Dick.epub', title: 'Moby Dick' })
  const formats = JSON.parse((await call(handle, 'viewer_formats')).output)
  expect(formats).toEqual([{ id: 'azw3', extensions: ['azw3'], mimeType: azw3.mimeType }])
  handle.dispose()
})

test('a long read is cut at the cap and says how to continue', async () => {
  const { handle } = await open()
  const first = JSON.parse((await call(handle, 'viewer_read', { part: 'chapter:1' })).output)
  expect(first.text).toHaveLength(20_000)
  expect(first.next).toBe(20_000)
  expect(first.more).toMatch(/"offset":20000/)
  const last = JSON.parse(
    (await call(handle, 'viewer_read', { part: 'chapter:1', offset: 40_000 })).output,
  )
  expect(last.text).toBe(LONG.slice(40_000))
  expect(last.next).toBeUndefined()

  // a list is cut between its items
  const toc = JSON.parse((await call(handle, 'viewer_read', { part: 'toc', limit: 1000 })).output)
  expect(JSON.stringify(toc.items).length).toBeLessThanOrEqual(1000)
  expect(toc.items[0]).toEqual({ n: 1, title: 'Chapter 0' })
  expect(toc.total).toBe(3000)
  const rest = JSON.parse(
    (await call(handle, 'viewer_read', { part: 'toc', offset: toc.next, limit: 1000 })).output,
  )
  expect(rest.items[0].n).toBe(toc.next + 1)

  // a part the reader does not know is the reader's own explanation
  const missing = await call(handle, 'viewer_read', { part: 'chapter:9' })
  expect(missing.isError).toBe(true)
  expect(missing.output).toContain('There is no part "chapter:9".')
  handle.dispose()
})

test("convert writes through the shell's export and leaves the file untouched", async () => {
  const { handle, exportFile, onDirty } = await open()
  const progress = vi.fn()
  const agent = handle.agent!
  const runId = 'run-1'
  await agent.inspect({})
  await agent.beginRun({ runId, attachmentIds: [] })
  const reply = await agent.execute(
    { runId, call: { id: 'c', name: 'viewer_convert', input: { format: 'azw3' } } },
    { onProgress: progress },
  )
  await agent.endRun({ runId })
  if (!reply.ok) throw new Error(reply.message)
  expect(reply.value.mutated).toBeFalsy()
  expect(JSON.parse(reply.value.output)).toEqual({ saved: true, name: 'Moby Dick.azw3' })
  expect(progress).toHaveBeenCalledWith({ done: 1, total: 2 })
  expect(exportFile).toHaveBeenCalledTimes(1)
  const written = exportFile.mock.calls[0]![0]
  expect(written).toMatchObject({ name: 'Moby Dick.azw3', mimeType: azw3.mimeType })
  expect([...written.bytes]).toEqual([9, 9])
  expect([...original.bytes]).toEqual([1, 2, 3])
  expect(onDirty).not.toHaveBeenCalledWith(true)
  expect(await agent.undoRun({ runId })).toEqual({ ok: true, value: 'gone' })

  const unknown = await call(handle, 'viewer_convert', { format: 'docx' })
  expect(unknown.isError).toBe(true)
  expect(exportFile).toHaveBeenCalledTimes(1)
  handle.dispose()
})

test("viewer_save writes a part through the shell's export, only for a reader that saves", async () => {
  const entry: OfficeFile = { ...original, id: 'e', name: 'notes.txt', mimeType: 'text/plain' }
  const saving = {
    ...readerOf(),
    save: vi.fn(async (part: string) => {
      if (part === 'entry:notes.txt') return { file: entry }
      if (part === 'all') return { file: { ...entry, name: 'pack.zip' }, skipped: ['bomb.txt'] }
      if (part === 'many')
        return {
          file: { ...entry, name: 'big.zip' },
          skipped: Array.from({ length: 2000 }, (_, i) => `folder/${'x'.repeat(40)}-${i}.bin`),
        }
      throw new Error(`There is no entry "${part}".`)
    }),
  }
  const { handle, exportFile, onDirty } = await open(saving)
  const context = await handle.agent!.inspect({})
  if (!context.ok) throw new Error(context.message)
  expect(context.value.manifest.tools.map((tool) => tool.name)).toContain('viewer_save')
  expect(context.value.manifest.readTools).not.toContain('viewer_save')
  expect(
    JSON.parse((await call(handle, 'viewer_save', { part: 'entry:notes.txt' })).output),
  ).toEqual({ saved: true, name: 'notes.txt' })
  expect(exportFile).toHaveBeenLastCalledWith(entry)
  expect(JSON.parse((await call(handle, 'viewer_save', { part: 'all' })).output)).toEqual({
    saved: true,
    name: 'pack.zip',
    skipped: ['bomb.txt'],
    skippedCount: 1,
  })
  // a long list of skipped entries stays within one result's cap and says how many there are
  const many = (await call(handle, 'viewer_save', { part: 'many' })).output
  expect(many.length).toBeLessThanOrEqual(20_000)
  const parsed = JSON.parse(many)
  expect(parsed).toMatchObject({ saved: true, name: 'big.zip', skippedCount: 2000 })
  expect(parsed.skipped[0]).toBe(`folder/${'x'.repeat(40)}-0.bin`)
  expect(parsed.skipped.length).toBeLessThan(2000)
  const missing = await call(handle, 'viewer_save', { part: 'entry:gone.txt' })
  expect(missing.isError).toBe(true)
  expect(missing.output).toContain('There is no entry "entry:gone.txt".')
  expect(exportFile).toHaveBeenCalledTimes(3)
  expect(onDirty).not.toHaveBeenCalledWith(true)
  handle.dispose()

  // a reader without save offers no viewer_save
  const plain = await open()
  const tools = await plain.handle.agent!.inspect({})
  if (!tools.ok) throw new Error(tools.message)
  expect(tools.value.manifest.tools.map((tool) => tool.name)).not.toContain('viewer_save')
  plain.handle.dispose()
})

test('a viewer without a reader has no agent', async () => {
  container = document.createElement('div')
  const handle = await mountViewer(
    container,
    {
      file: original,
      platform: {} as Platform,
      lang: 'en',
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      exportFile: vi.fn(),
    },
    'ebook',
    async () => ({ mount: () => () => {}, converters: [] }),
  )
  expect(handle.agent).toBeUndefined()
  handle.dispose()
})
