// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// HyperFrames compositions opened from the shell (docs/spec/video.md, 5, Import): an `.html`
// or `.zip` with a composition root opens as a new video document; every other file keeps
// its routing and never loads the import.
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(async () => undefined),
    list: vi.fn(async () => []),
  },
  files: {
    open: vi.fn(async (): Promise<OfficeFile[]> => []),
    save: vi.fn(),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
  notify: vi.fn(),
  importHyperFrames: vi.fn(async (file: Blob & { name?: string }) => ({
    doc: {
      id: 'doc',
      name: file.name,
      kind: 'video',
      width: 1920,
      height: 1080,
      pages: [{ id: 'p', elements: [] }],
    },
    notes: [{ kind: 'script', gsap: true }],
  })),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('@gladoffice/artboard/hyperframes', () => ({ importHyperFrames: f.importHyperFrames }))
vi.mock('@gladoffice/artboard/model', () => ({
  serializeDoc: (doc: object) => JSON.stringify({ ...doc, schema: 3 }),
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: { viewers: false } }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, values?: Record<string, string>) =>
    values ? `${key} ${Object.values(values).join(' ')}` : key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
  watchActivity: vi.fn(),
}))

let workspace: typeof import('../src/lib/workspace.svelte')

const composition =
  '<!doctype html><html><body><div id="root" data-composition-id="main" data-width="1920" ' +
  'data-height="1080"><h1 class="clip" data-start="0" data-duration="3">Harbour</h1></div></body></html>'
const ordinary = '<!doctype html><html><body><h1>Harbour</h1></body></html>'
const file = (name: string, bytes: Uint8Array, mimeType = ''): OfficeFile => ({
  id: name,
  name,
  // the test realm's own array, as the platform checks
  bytes: new Uint8Array(bytes),
  mimeType,
  lastModified: 1,
})

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  localStorage.clear()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

/** a new, unnamed video document whose first save asks where */
function expectNewVideo(tab: Awaited<ReturnType<typeof workspace.openFile>>, name: string) {
  expect(tab).toMatchObject({ kind: 'design', docKind: 'video', named: false, saveAsFirst: true })
  expect(tab!.file?.name).toBe(name)
  expect(JSON.parse(new TextDecoder().decode(tab!.file!.bytes))).toMatchObject({ kind: 'video' })
}

it('an html file with a composition root opens as a video document', async () => {
  const tab = await workspace.openFile(
    file('harbour-title.html', strToU8(composition), 'text/html'),
  )
  expectNewVideo(tab, 'harbour-title.glad')
  expect(f.importHyperFrames).toHaveBeenCalledTimes(1)
  // what the import left out is named in a notice
  const message = f.notify.mock.calls.at(-1)![0] as () => string
  expect(message()).toBe('compositionLeftOut harbour-title.html compositionScriptedMotion')
})

it('an ordinary html file opens as before', async () => {
  const tab = await workspace.openFile(file('page.html', strToU8(ordinary), 'text/html'))
  expect(tab).toMatchObject({ kind: 'code', named: true })
  // the root only counts in the file's first 256 KiB
  const late = `<!--${' '.repeat(256 * 1024)}-->${composition}`
  expect((await workspace.openFile(file('late.htm', strToU8(late))))?.kind).toBe('code')
  // a composition's markup in another kind of file is not looked at
  expect((await workspace.openFile(file('notes.md', strToU8(composition))))?.kind).toBe('code')
  expect(f.importHyperFrames).not.toHaveBeenCalled()
})

it('a zip with a composition index opens as a video document', async () => {
  for (const level of [0, 6] as const) {
    const zip = zipSync(
      { 'harbour/index.html': strToU8(composition), 'harbour/logo.png': new Uint8Array([1]) },
      { level },
    )
    expectNewVideo(
      await workspace.openFile(file(`harbour-${level}.zip`, zip)),
      `harbour-${level}.glad`,
    )
  }
  expect(f.importHyperFrames).toHaveBeenCalledTimes(2)
  // an ordinary zip keeps its routing: no index page, or an index without a root
  for (const parts of [
    { 'notes.txt': strToU8(composition) },
    { 'index.html': strToU8(ordinary) },
    { 'a/b/index.html': strToU8(composition) },
  ] as Record<string, Uint8Array>[]) {
    const tab = await workspace.openFile(file(`plain-${Object.keys(parts)[0]}.zip`, zipSync(parts)))
    expect(tab?.kind).toBe('archive')
  }
  expect(f.importHyperFrames).toHaveBeenCalledTimes(2)
})
