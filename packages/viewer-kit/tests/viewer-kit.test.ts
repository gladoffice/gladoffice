// SPDX-License-Identifier: Apache-2.0
// The viewer frame (docs/spec/viewers.md, The viewer frame).
import { runInNewContext } from 'node:vm'
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { BrowserLimitError } from '@gladoffice/platform'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'
import type {} from '@gladoffice/ui/file-menu-host'
import { baseName, mountViewer, renameTo, type Converter, type Viewer } from '../src/index'

const original: OfficeFile = {
  id: 'file-1',
  name: 'Moby Dick.mobi',
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'application/x-mobipocket-ebook',
  lastModified: 1,
}

function context(overrides: Partial<EditorContext> = {}): EditorContext {
  return {
    file: original,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
    ...overrides,
  }
}

const epub: Converter = {
  id: 'epub',
  extensions: ['epub'],
  mimeType: 'application/epub+zip',
  convert: vi.fn(async (options) => {
    options.onProgress?.(1, 2)
    return new Uint8Array([9, 9])
  }),
}
const pdf: Converter = {
  id: 'pdf',
  extensions: ['pdf'],
  mimeType: 'application/pdf',
  notice: 'lossy',
  convert: vi.fn(async () => new Uint8Array([7])),
}

function viewer(extra: Partial<Viewer> = {}): Viewer {
  return {
    mount(target) {
      const page = document.createElement('p')
      page.textContent = 'Call me Ishmael.'
      target.append(page)
      return () => page.remove()
    },
    converters: [epub, pdf],
    ...extra,
  }
}

// jsdom has no popovers; the File menu hides its panels on mount
HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

let container: HTMLElement
afterEach(() => container?.remove())
function host(): HTMLElement {
  container = document.createElement('div')
  document.body.append(container)
  return container
}

/** the File menu's items that can be chosen, by label */
function menuItems(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('.gladoffice-file-menu-panel button')]
    .filter((button) => !button.disabled)
    .map((button) => button.querySelector('.gladoffice-file-menu-label')!.textContent!.trim())
}

test("a viewer's File menu has Open and Save As and no Save", async () => {
  // a video also opens in Audio: Open with stays (docs/spec/shell.md, New and Open with)
  globalThis.gladofficeFileMenu = {
    app: false,
    fromTemplate: false,
    openWith: [
      { kind: 'video', label: 'Video', current: true },
      { kind: 'audio', label: 'Audio', current: false },
    ],
  }
  onTestFinished(() => (globalThis.gladofficeFileMenu = undefined))
  const ctx = context()
  const root = host()
  const handle = await mountViewer(root, ctx, 'archive', async () =>
    viewer({
      mountActions(target) {
        const button = document.createElement('button')
        button.textContent = 'Edit as a document'
        target.append(button)
        return () => button.remove()
      },
    }),
  )
  const row = root.querySelector('.gladoffice-file-row')!
  expect(row).not.toBeNull()
  const items = menuItems(root)
  expect(items).toContain('Open…')
  expect(items).toContain('Save As…')
  // a viewer never edits its file: no Save, no New document, no Rename, not even disabled
  const all = [...root.querySelectorAll('.gladoffice-file-menu-panel button')].map((button) =>
    button.querySelector('.gladoffice-file-menu-label')!.textContent!.trim(),
  )
  for (const absent of ['Save', 'New', 'Rename…']) expect(all).not.toContain(absent)
  expect(items).toContain('Open with')
  expect(root.querySelector('.gladoffice-quick-access')).toBeNull()
  // the viewer's own buttons come after File, its content fills the tab below the row
  expect(row.lastElementChild!.textContent).toBe('Edit as a document')
  // in the SVG family's shared toolbar (shell.md, Editor families)
  expect(row.lastElementChild!.classList.contains('gladoffice-toolbar')).toBe(true)
  expect(row.nextElementSibling!.textContent).toBe('Call me Ishmael.')
  const buttons = [
    ...root.querySelectorAll<HTMLButtonElement>('.gladoffice-file-menu-panel button'),
  ]
  buttons.find((button) => button.textContent!.includes('Open…'))!.click()
  buttons.find((button) => button.textContent!.includes('Save As…'))!.click()
  expect(ctx.request).toHaveBeenNthCalledWith(1, 'open')
  expect(ctx.request).toHaveBeenNthCalledWith(2, 'save-as')
  expect(ctx.onTitle).toHaveBeenCalledWith('Moby Dick.mobi')
  handle.dispose()
  expect(root.textContent).toBe('')
})

test("a viewer's tab takes its kind colour as the accent", async () => {
  // docs/spec/shell.md, UI consistency: the shared focus ring and form controls read --accent
  const root = host()
  const handle = await mountViewer(root, context(), 'calendar', async () => viewer())
  const tab = root.querySelector<HTMLElement>('.vk-tab')!
  expect(tab.style.getPropertyValue('--accent')).toBe('var(--kind-calendar-accent)')
  expect(tab.style.getPropertyValue('--accent-dark')).toBe('var(--kind-calendar-accent-hover)')
  handle.dispose()
})

test('Save As runs the chosen converter and names the file after the original', async () => {
  const handle = await mountViewer(host(), context(), 'archive', async () => viewer())
  expect(handle.saveFormats!()).toEqual([
    { id: 'epub', extensions: ['epub'], mimeType: 'application/epub+zip' },
    { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf', notice: 'lossy' },
  ])
  const onProgress = vi.fn()
  const file = await handle.save({ format: 'epub', onProgress })
  expect(epub.convert).toHaveBeenCalledOnce()
  expect(pdf.convert).not.toHaveBeenCalled()
  expect(onProgress).toHaveBeenCalledOnce()
  expect(file.name).toBe('Moby Dick.epub')
  expect(file.mimeType).toBe('application/epub+zip')
  expect([...file.bytes]).toEqual([9, 9])
  handle.dispose()
})

test('a converter can say what the conversion changed', async () => {
  const mp4: Converter = {
    id: 'mp4',
    extensions: ['mp4'],
    mimeType: 'video/mp4',
    convert: vi.fn(async () => ({ bytes: new Uint8Array([4]), notices: ['No sound.'] })),
  }
  const ctx = context()
  const handle = await mountViewer(host(), ctx, 'video', async () =>
    viewer({ converters: [mp4, pdf] }),
  )
  const file = await handle.save({ format: 'mp4' })
  expect(file.name).toBe('Moby Dick.mp4')
  expect([...file.bytes]).toEqual([4])
  expect(file.notices).toEqual(['No sound.'])
  // bytes alone still work, without notices
  expect((await handle.save({ format: 'pdf' })).notices).toBeUndefined()
  handle.dispose()
})

test('Save As keeps the bytes of a converter whose Uint8Array comes from another realm', async () => {
  // a Uint8Array made in another realm (Node vs jsdom, an iframe) is not `instanceof Uint8Array`
  const foreign = runInNewContext('new Uint8Array([1, 2, 3])') as Uint8Array
  expect(foreign instanceof Uint8Array).toBe(false)
  const eml: Converter = {
    id: 'eml',
    extensions: ['eml'],
    mimeType: 'message/rfc822',
    convert: vi.fn(async () => foreign),
  }
  const handle = await mountViewer(host(), context(), 'email', async () =>
    viewer({ converters: [eml] }),
  )
  const file = await handle.save({ format: 'eml' })
  expect(file.bytes).toBe(foreign)
  expect([...file.bytes]).toEqual([1, 2, 3])
  expect(file.notices).toBeUndefined()
  handle.dispose()
})

test('a save without a format returns the original file untouched', async () => {
  const handle = await mountViewer(host(), context(), 'archive', async () => viewer())
  expect(await handle.save()).toBe(original)
  expect(await handle.save({ background: true })).toBe(original)
  expect([...original.bytes]).toEqual([1, 2, 3])
  handle.dispose()
})

test('a viewer never reports unsaved changes', async () => {
  const ctx = context()
  const handle = await mountViewer(host(), ctx, 'archive', async () => viewer())
  await handle.save({ format: 'pdf' })
  handle.saved?.({ ...original, name: 'Moby Dick.pdf' })
  expect(ctx.onDirty).not.toHaveBeenCalledWith(true)
  handle.dispose()
})

test('a file the viewer cannot read reports the failure to the shell', async () => {
  const ctx = context()
  const root = host()
  await expect(
    mountViewer(root, ctx, 'archive', async () => {
      throw new Error('This book is protected (DRM) and cannot be opened')
    }),
  ).rejects.toThrow('protected (DRM)')
  expect(ctx.onOpenFailed).toHaveBeenCalledWith(
    'This book is protected (DRM) and cannot be opened',
    false,
  )
  expect(ctx.onDirty).not.toHaveBeenCalled()
  expect(root.textContent).toBe('')
  // a known browser limit says so, for the shell's plain panel (shell.md, Opening)
  const limited = context()
  await expect(
    mountViewer(host(), limited, 'video', async () => {
      throw new BrowserLimitError('This browser cannot play this video.')
    }),
  ).rejects.toThrow('cannot play')
  expect(limited.onOpenFailed).toHaveBeenCalledWith('This browser cannot play this video.', true)
})

test('names: the base name and a new extension', () => {
  expect(baseName('Moby Dick.mobi')).toBe('Moby Dick')
  expect(baseName('archive.tar.gz')).toBe('archive.tar')
  expect(baseName('README')).toBe('README')
  expect(renameTo('Moby Dick.mobi', 'epub')).toBe('Moby Dick.epub')
  expect(renameTo('notes', 'pdf')).toBe('notes.pdf')
  // a compressed tar's two extensions are one
  expect(renameTo('notes.tar.gz', 'zip')).toBe('notes.zip')
  expect(renameTo('notes.tar.xz', 'zip')).toBe('notes.zip')
  expect(renameTo('notes.tgz', 'zip')).toBe('notes.zip')
  expect(renameTo('a.tar', 'zip')).toBe('a.zip')
})
