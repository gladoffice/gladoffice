// SPDX-License-Identifier: Apache-2.0
// The Archive viewer's tab (docs/spec/viewers.md, Archive): the tree, Open and Extract.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { tick } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'

vi.mock('@gladoffice/platform/slices', async (original) => {
  const real = await original<typeof import('@gladoffice/platform/slices')>()
  return { ...real, inSlices: vi.fn(real.inSlices) }
})

// jsdom has no popovers; the File menu hides its panels on mount
HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}
// nor a ResizeObserver (the list measures its height with one)
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const file = (name: string, bytes: Uint8Array): OfficeFile => ({
  id: 'f',
  name,
  bytes,
  mimeType: 'application/zip',
  lastModified: 1,
})

function context(original: OfficeFile, overrides: Partial<EditorContext> = {}): EditorContext {
  return {
    file: original,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
    openNew: vi.fn(),
    ...overrides,
  }
}

let container: HTMLElement
afterEach(() => container?.remove())
function host() {
  container = document.createElement('div')
  document.body.append(container)
  return container
}

const zip = zipSync({ 'docs/readme.txt': strToU8('Hello'), 'b.txt': strToU8('B') })
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

test('a long archive opens without a proxy for each entry', async () => {
  const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`${i}.txt`, strToU8('')]))
  let made = 0
  vi.stubGlobal(
    'Proxy',
    new Proxy(Proxy, {
      construct(target, args: ConstructorParameters<typeof Proxy>) {
        made++
        return new target(...args)
      },
    }),
  )
  try {
    const root = host()
    const handle = await mountEditor(root, context(file('many.zip', zipSync(many))))
    await settle()
    expect(root.querySelectorAll('[role="treeitem"]').length).toBeGreaterThan(0)
    expect(made).toBeLessThan(100)
    handle.dispose()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('the tree lists entries; double click and Enter open a file as an unsaved copy', async () => {
  const ctx = context(file('pack.zip', zip))
  const root = host()
  const handle = await mountEditor(root, ctx)
  await settle()
  const labels = [...root.querySelectorAll('[role="treeitem"] .va-label')].map((e) => e.textContent)
  expect(labels).toEqual(['docs', 'readme.txt', 'b.txt'])
  const readme = root.querySelector<HTMLElement>('[data-path="docs/readme.txt"]')!
  readme.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await vi.waitFor(() => expect(ctx.openNew).toHaveBeenCalledTimes(1))
  const opened = vi.mocked(ctx.openNew!).mock.calls[0]![0]
  expect(opened.name).toBe('readme.txt')
  expect(new TextDecoder().decode(opened.bytes)).toBe('Hello')

  const list = root.querySelector<HTMLElement>('[role="tree"]')!
  list.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
  list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await vi.waitFor(() => expect(ctx.openNew).toHaveBeenCalledTimes(2))
  expect(vi.mocked(ctx.openNew!).mock.calls[1]![0].name).toBe('b.txt')
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['zip'])
  handle.dispose()
})

test('an entry still unpacking when its archive closes opens nothing', async () => {
  const { inSlices } = await import('@gladoffice/platform/slices')
  const ctx = context(file('pack.zip', zip))
  const root = host()
  const handle = await mountEditor(root, ctx)
  await settle()
  vi.mocked(inSlices).mockClear()
  root
    .querySelector<HTMLElement>('[data-path="b.txt"]')!
    .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  handle.dispose()
  await vi.mocked(inSlices).mock.results[0]!.value
  await settle()
  expect(ctx.openNew).not.toHaveBeenCalled()
})

test('the status names an entry that takes long to unpack until it opens', async () => {
  const { inSlices } = await import('@gladoffice/platform/slices')
  const real = vi.mocked(inSlices).getMockImplementation()!
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  vi.mocked(inSlices).mockImplementationOnce((async (...args: Parameters<typeof real>) => {
    await held
    return real(...args)
  }) as typeof inSlices)
  const ctx = context(file('pack.zip', zip))
  const root = host()
  const handle = await mountEditor(root, ctx)
  await settle()
  root
    .querySelector<HTMLElement>('[data-path="b.txt"]')!
    .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  const status = root.querySelector('.va-status')!
  await vi.waitFor(() => expect(status.textContent).toBe('Unpacking b.txt…'))
  release()
  await vi.waitFor(() => expect(ctx.openNew).toHaveBeenCalled())
  await settle()
  expect(status.textContent).toBe('')
  handle.dispose()
})

test('an entry the shell does not open offers only Extract', async () => {
  const ctx = context(file('pack.zip', zip))
  ctx.canOpen = vi.fn((name: string) => name !== 'readme.txt')
  const root = host()
  const handle = await mountEditor(root, ctx)
  await settle()
  const readme = root.querySelector<HTMLElement>('[data-path="docs/readme.txt"]')!
  readme.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await settle()
  expect(ctx.canOpen).toHaveBeenCalledWith('readme.txt')
  expect(ctx.openNew).not.toHaveBeenCalled()
  root
    .querySelector<HTMLElement>('[data-path="b.txt"]')!
    .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await vi.waitFor(() => expect(ctx.openNew).toHaveBeenCalled())
  expect(vi.mocked(ctx.openNew!).mock.calls[0]![0].name).toBe('b.txt')
  handle.dispose()
})

test('Extract unpacks the chosen entries in archive order, whatever the tree shows', async () => {
  // a 7z keeps only its last unpacked folder, so another order would unpack folders again
  const bytes = zipSync({ 'z.txt': strToU8('Z'), 'a.txt': strToU8('A') })
  const ctx = context(file('pack.zip', bytes))
  const root = host()
  await mountEditor(root, ctx)
  await settle()
  for (const path of ['a.txt', 'z.txt'])
    root
      .querySelector<HTMLElement>(`[data-path="${path}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
  await settle()
  ;[...root.querySelectorAll('button')].find((b) => b.textContent === 'Extract')!.click()
  await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalled())
  const saved = vi.mocked(ctx.exportFile).mock.calls[0]![0]
  expect(Object.keys(unzipSync(saved.bytes))).toEqual(['z.txt', 'a.txt'])
})

test('without a folder picker, Extract all downloads one zip', async () => {
  const ctx = context(file('pack.zip', zip))
  const root = host()
  await mountEditor(root, ctx)
  await settle()
  const button = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Extract all')!
  button.click()
  await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalled())
  const saved = vi.mocked(ctx.exportFile).mock.calls[0]![0]
  expect(saved.name).toBe('pack.zip')
  expect(Object.keys(unzipSync(saved.bytes)).sort()).toEqual(['b.txt', 'docs/readme.txt'])
})

test('a file that is not an archive reports the failure in words', async () => {
  const ctx = context(file('x.zip', strToU8('not an archive at all')))
  await expect(mountEditor(host(), ctx)).rejects.toThrow()
  expect(ctx.onOpenFailed).toHaveBeenCalledWith(
    'This file is not an archive GladOffice can read.',
    // not a browser limit (platform EditorContext.onOpenFailed)
    false,
  )
})

const mixed = () => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'mixed.7z')))

test('Save As ZIP leaves out what cannot be unpacked and says so', async () => {
  const handle = await mountEditor(host(), context(file('mixed.7z', mixed())))
  await settle()
  const saved = await handle.save({ format: 'zip' })
  expect(saved.name).toBe('mixed.zip')
  expect(Object.keys(unzipSync(saved.bytes)).filter((k) => !k.endsWith('/'))).toEqual([
    'docs/readme.txt',
  ])
  expect(saved.notices).toEqual(['1 entry could not be unpacked and was left out: docs/ppmd.txt'])
  handle.dispose()
})

test('Extract all downloads the entries it can unpack and names the others', async () => {
  const ctx = context(file('mixed.7z', mixed()))
  const root = host()
  const handle = await mountEditor(root, ctx)
  await settle()
  const button = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Extract all')!
  button.click()
  await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalled())
  const saved = vi.mocked(ctx.exportFile).mock.calls[0]![0]
  expect(saved.name).toBe('mixed.zip')
  expect(Object.keys(unzipSync(saved.bytes))).toEqual(['docs/readme.txt'])
  expect(root.textContent).toContain(
    '1 entry could not be unpacked and was left out: docs/ppmd.txt',
  )
  handle.dispose()
})
