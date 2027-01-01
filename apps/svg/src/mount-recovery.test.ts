// SPDX-License-Identifier: Apache-2.0
// The recovery copy made in a worker (docs/spec/svg-editor.md, Recovery copy off the page)
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { readSvgFile } from './io/svg-file'
import { mountEditor } from './index'

const PATHS = 2500
const SOURCE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80">' +
  Array.from({ length: PATHS }, (_, i) => `<path d="M${i} 0h4v4z"/>`).join('') +
  '</svg>'

type Listener = ((event: { data: unknown }) => void) | null
let workers: CopyWorker[] = []
let broken = false

/** the real worker script over a structured clone, as jsdom has no Worker */
class CopyWorker {
  onmessage: Listener = null
  onerror: ((event: { message: string }) => void) | null = null
  sizes: number[] = []
  stopped = false
  private handler: Promise<Listener>
  constructor() {
    workers.push(this)
    const scope = { onmessage: null as Listener, postMessage: (data: unknown) => this.answer(data) }
    vi.stubGlobal('self', scope)
    vi.resetModules()
    this.handler = import('./io/svg-copy-worker').then(() => scope.onmessage)
  }
  private answer(data: unknown) {
    if (!this.stopped) this.onmessage?.({ data })
  }
  postMessage(message: unknown) {
    const data = structuredClone(message)
    this.sizes.push(JSON.stringify(data).length)
    void this.handler.then((handle) => {
      if (broken) this.onerror?.({ message: 'no such file' })
      else if (!this.stopped) handle!({ data })
    })
  }
  terminate() {
    this.stopped = true
  }
}

let handle: EditorHandle
let hidden = false

beforeEach(async () => {
  workers = []
  broken = hidden = false
  vi.stubGlobal('Worker', CopyWorker)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  const bytes = new TextEncoder().encode(SOURCE)
  handle = await mountEditor(document.body.appendChild(document.createElement('div')), {
    file: { id: 'a', name: 'a.svg', bytes, mimeType: 'image/svg+xml', lastModified: 1 },
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onEdit: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
  } as EditorContext)
  setWidth('50')
})

afterEach(() => {
  handle.dispose()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function setWidth(value: string): void {
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Width"]')!
  field.focus()
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.blur()
}

const widthOf = (bytes: Uint8Array) =>
  readSvgFile(new TextDecoder().decode(bytes), 'a.svg').project.width

it('a recovery copy is made in a worker, in parts, with the bytes of a Save', async () => {
  const copy = await handle.save({ background: true })
  expect(workers).toHaveLength(1)
  const { sizes, stopped } = workers[0]!
  expect(stopped).toBe(true)
  // no one message holds most of the drawing
  expect(sizes.length).toBeGreaterThan(3)
  expect(Math.max(...sizes)).toBeLessThan(sizes.reduce((sum, size) => sum + size) / 2)
  const saved = await handle.save()
  expect(workers).toHaveLength(1)
  expect(new TextDecoder().decode(copy.bytes)).toBe(new TextDecoder().decode(saved.bytes))
  expect(copy).toMatchObject({ id: 'a', name: 'a.svg', rev: saved.rev })
})

it('an edit made during a recovery copy is not in it, and is in the next', async () => {
  const making = handle.save({ background: true })
  setWidth('60')
  const first = await making
  expect(widthOf(first.bytes)).toBe(50)
  const second = await handle.save({ background: true })
  expect(widthOf(second.bytes)).toBe(60)
  expect(second.rev).toBeGreaterThan(first.rev!)
})

it('a Save stops the recovery copy being made', async () => {
  const making = handle.save({ background: true })
  await vi.waitFor(() => expect(workers).toHaveLength(1))
  handle.stopRecoveryCopy!()
  await expect(making).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers[0]!.stopped).toBe(true)
  expect(widthOf((await handle.save()).bytes)).toBe(50)
})

it('a hidden page, and one whose worker fails, makes the recovery copy itself', async () => {
  hidden = true
  expect(widthOf((await handle.save({ background: true })).bytes)).toBe(50)
  expect(workers).toHaveLength(0)
  hidden = false
  broken = true
  expect(widthOf((await handle.save({ background: true })).bytes)).toBe(50)
  expect(workers).toHaveLength(1)
})
