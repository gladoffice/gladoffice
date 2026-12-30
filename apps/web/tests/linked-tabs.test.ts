// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tabs (docs/spec/shell.md, Linked tabs; docs/spec/image-editor.md, Linked tab):
// a tab whose Save writes a part of another tab's document back into it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(async (): Promise<unknown> => undefined),
    list: vi.fn(async () => []),
  },
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
  askClose: vi.fn(async (): Promise<string> => 'discard'),
  askConfirm: vi.fn(async () => false),
  notify: vi.fn(),
  // the 3D switch, read when a link opens (scene3d.md, Feature switch); on unless a test
  // turns it off
  feature3d: true,
  // the SVG switch likewise (svg-editor.md, Feature switch)
  featureSvg: true,
}))
vi.mock('@gladoffice/platform/features', () => ({
  get FEATURE_3D() {
    return f.feature3d
  },
  get FEATURE_SVG() {
    return f.featureSvg
  },
  FEATURE_VIDEO: true,
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: f.askClose,
  askConfirm: f.askConfirm,
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: vi.fn(),
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
type Tab = ReturnType<typeof workspace.createTab>
const docx: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([1]),
  mimeType: 'application/octet-stream',
  lastModified: 1,
}
const picture = (bytes: number[]): OfficeFile => ({
  id: 'picture-copy',
  name: 'photo.png',
  bytes: new Uint8Array(bytes),
  mimeType: 'image/png',
  lastModified: 2,
})

/** a page editor whose Save hands back `content()` and whose Undo is spied */
async function mount(tab: Tab, content: () => OfficeFile) {
  let context!: EditorContext
  const undo = vi.fn(() => true)
  const detached = vi.fn()
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, given: EditorContext): Promise<EditorHandle> => {
      context = given
      return { save: async () => content(), undo, detached, dispose: vi.fn() }
    },
  }))
  expect(tab.mounted).toBe(true)
  return { context, undo, detached }
}

/** the host (Docs) and its picture in a linked Image tab */
async function linked(save: (file: OfficeFile) => Promise<'saved' | 'gone'>) {
  const host = workspace.createTab('docs', docx)
  const { context, undo } = await mount(host, () => docx)
  context.openLinked!(picture([1, 2]), { label: 'photo.png', save })
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(2))
  const tab = workspace.workspace.tabs[1]!
  let edited = picture([9, 9])
  const editor = await mount(tab, () => edited)
  return {
    host,
    tab,
    undo,
    editor,
    edit(bytes: number[]) {
      edited = picture(bytes)
      editor.context.onDirty(true)
    },
  }
}
const noticeText = (call: unknown[]) =>
  typeof call[0] === 'function' ? (call[0] as () => string)() : String(call[0])

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs].reverse()) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it("a linked tab's Save calls back into its host and leaves the tab clean", async () => {
  const save = vi.fn(async () => 'saved' as const)
  const { host, tab, undo, edit, editor } = await linked(save)
  // an Image tab, active, titled with the document's name and the picture's
  expect(tab.kind).toBe('image')
  expect(workspace.workspace.active).toBe(tab.id)
  expect(tab.link).toMatchObject({ hostId: host.id, label: 'photo.png' })
  expect(tab.title).toBe('linkedTitle {"document":"Report.docx","name":"photo.png"}')
  expect(tab.dirty).toBe(false)
  // an editor's title report does not rename it
  editor.context.onTitle('other.png')
  expect(tab.title).toContain('Report.docx')

  edit([7, 7, 7])
  expect(tab.dirty).toBe(true)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(save).toHaveBeenCalledTimes(1)
  expect([...(save.mock.calls[0] as unknown as [OfficeFile])[0].bytes]).toEqual([7, 7, 7])
  expect(f.files.save).not.toHaveBeenCalled()
  expect(tab.dirty).toBe(false)
  expect(tab.link).toBeDefined()
  // the host's notice, with Undo: the host's own Undo
  const call = f.notify.mock.calls.find((c) => noticeText(c).startsWith('linkedPictureUpdated'))!
  expect(call).toBeDefined()
  const action = call[2] as { label: () => string; run(): void }
  expect(action.label()).toBe('linkedUndo')
  action.run()
  await vi.waitFor(() => expect(undo).toHaveBeenCalledTimes(1))

  // Save As saves a file and leaves the link
  edit([5])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.files.save).toHaveBeenCalledTimes(1)
  expect(f.files.save.mock.calls[0]).toEqual([
    expect.objectContaining({ name: 'photo.png' }),
    expect.objectContaining({ saveAs: true }),
  ])
  expect(save).toHaveBeenCalledTimes(1)
  expect(tab.link).toBeDefined()
})

it('a linked newer GladOffice file is never saved back into its host: Save asks where', async () => {
  for (const report of ['newer-format', 'save-as-first'] as const) {
    const save = vi.fn(async () => 'saved' as const)
    const { host, tab, edit, editor } = await linked(save)
    // an SVG or 3D file of a newer version opened what this version reads of it, read-only
    if (report === 'newer-format')
      editor.context.onNewerFormat!({ format: 'glad-svg', fileSchema: 2, appSchema: 1 })
    else editor.context.onSaveAsFirst!()
    expect(tab.link).toBeUndefined()
    edit([6])
    f.files.save.mockClear()
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(save).not.toHaveBeenCalled()
    expect(f.files.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ saveAs: true }),
    )
    for (const other of [tab, host]) {
      other.dirty = false
      await workspace.closeTab(other)
    }
  }
})

it('closing the host turns the linked tab into an ordinary unsaved tab', async () => {
  const save = vi.fn(async () => 'saved' as const)
  const { host, tab } = await linked(save)
  await workspace.closeTab(host)
  expect(workspace.findTab(host.id)).toBeUndefined()
  await vi.waitFor(() => expect(tab.link).toBeUndefined())
  expect(tab.dirty).toBe(true)
  const said = f.notify.mock.calls.filter((c) => noticeText(c).startsWith('linkedHostClosed'))
  expect(said).toHaveLength(1)
  expect(noticeText(said[0]!)).toContain('Report.docx')
  // Save now asks for a file
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(save).not.toHaveBeenCalled()
  expect(f.files.save).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ saveAs: true }),
  )
  expect(
    f.notify.mock.calls.filter((c) => noticeText(c).startsWith('linkedHostClosed')),
  ).toHaveLength(1)
})

it('Save in a linked tab whose document is open in another window is refused and names it', async () => {
  const save = vi.fn(async () => 'saved' as const)
  const { host, tab, edit } = await linked(save)
  edit([9, 9])
  host.openElsewhere = true
  expect(await workspace.saveTab(tab)).toBe(false)
  // the document takes no edit, whose recovery copy would replace the other window's
  expect(save).not.toHaveBeenCalled()
  expect([host.dirty, tab.dirty, tab.phase]).toEqual([false, true, 'idle'])
  expect(f.notify.mock.calls.map(noticeText)).toEqual([
    'openElsewhereSaveBlocked {"name":"Report.docx"}',
  ])
})

it('Save in a linked tab whose target is gone offers Save As', async () => {
  let answer: 'saved' | 'gone' = 'gone'
  const save = vi.fn(async () => answer)
  const { tab, edit } = await linked(save)
  edit([3])
  expect(await workspace.saveTab(tab)).toBe(false)
  expect(tab.dirty).toBe(true)
  const call = f.notify.mock.calls.find((c) => noticeText(c).startsWith('linkedPictureGone'))!
  expect(noticeText(call)).toContain('Report.docx')
  const action = call[2] as { label: () => string; run(): void }
  expect(action.label()).toBe('saveAs')
  // the link stays until then: once the picture is back (undo in the host), Save works again
  answer = 'saved'
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(tab.dirty).toBe(false)
  answer = 'gone'
  edit([4])
  expect(await workspace.saveTab(tab)).toBe(false)
  action.run()
  await vi.waitFor(() =>
    expect(f.files.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ saveAs: true }),
    ),
  )
  expect(tab.link).toBeUndefined()
})

it('closing a host with an unsaved linked tab asks first', async () => {
  const { host, tab, edit } = await linked(async () => 'saved')
  edit([1])
  f.askConfirm.mockResolvedValueOnce(false)
  await workspace.closeTab(host)
  expect(f.askConfirm).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(f.askConfirm.mock.calls[0])).toContain('photo.png')
  expect(workspace.findTab(host.id)).toBe(host)
  // Close anyway: the host closes and the link is dropped
  f.askConfirm.mockResolvedValueOnce(true)
  await workspace.closeTab(host)
  expect(workspace.findTab(host.id)).toBeUndefined()
  await vi.waitFor(() => expect(tab.link).toBeUndefined())
})

it('closing the host tells its linked tab it is detached', async () => {
  // a picture saved into its host is clean in its editor; once the host closes it exists
  // nowhere, so the editor must show it unsaved (image-editor.md, Linked tab)
  const { host, tab, edit, editor } = await linked(async () => 'saved')
  edit([1])
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(editor.detached).not.toHaveBeenCalled()
  await workspace.closeTab(host)
  await vi.waitFor(() => expect(editor.detached).toHaveBeenCalledTimes(1))
  expect(tab.dirty).toBe(true)
})

it('a linked 3D model opens in the 3D editor, not the viewer, and its notices name the 3D model', async () => {
  const host = workspace.createTab('design', { ...docx, id: 'poster', name: 'Poster.glad' })
  const { context } = await mount(host, () => docx)
  let answer: 'saved' | 'gone' = 'saved'
  const glb = (bytes: number[]): OfficeFile => ({
    id: 'model-copy',
    name: 'Teapot.glb',
    bytes: new Uint8Array(bytes),
    mimeType: 'model/gltf-binary',
    lastModified: 3,
  })
  context.openLinked!(glb([1]), { label: 'Teapot.glb', save: async () => answer })
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(2))
  const tab = workspace.workspace.tabs[1]!
  // the viewer is the format's first editor, but it does not save
  expect(tab.kind).toBe('scene3d')
  expect(tab.link).toMatchObject({ hostId: host.id, label: 'Teapot.glb' })
  const editor = await mount(tab, () => glb([2]))
  editor.context.onDirty(true)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.notify.mock.calls.some((c) => noticeText(c).startsWith('linkedModelUpdated'))).toBe(true)
  answer = 'gone'
  editor.context.onDirty(true)
  expect(await workspace.saveTab(tab)).toBe(false)
  expect(f.notify.mock.calls.some((c) => noticeText(c).startsWith('linkedModelGone'))).toBe(true)
})

it('with 3D off a linked 3D model opens no tab (scene3d.md, Feature switch)', async () => {
  const host = workspace.createTab('design', { ...docx, id: 'poster', name: 'Poster.glad' })
  const { context } = await mount(host, () => docx)
  f.feature3d = false
  try {
    context.openLinked!(
      {
        id: 'model-copy',
        name: 'Teapot.glb',
        bytes: new Uint8Array([1]),
        mimeType: 'model/gltf-binary',
        lastModified: 3,
      },
      { label: 'Teapot.glb', save: async () => 'saved' },
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(workspace.workspace.tabs).toHaveLength(1)
  } finally {
    f.feature3d = true
  }
})

it('a linked SVG editor picture opens in the SVG editor, and none with SVG off (svg-editor.md, Feature switch)', async () => {
  const host = workspace.createTab('design', { ...docx, id: 'card', name: 'Card.glad' })
  const { context } = await mount(host, () => docx)
  const artwork = (id: string) => ({
    id,
    name: 'Mascot.svg',
    bytes: new Uint8Array([0x3c]),
    mimeType: 'image/svg+xml',
    lastModified: 3,
  })
  context.openLinked!(artwork('svg-on'), { label: 'Mascot.svg', save: async () => 'saved' })
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(2))
  expect(workspace.workspace.tabs[1]!.kind).toBe('svg')
  f.featureSvg = false
  try {
    context.openLinked!(artwork('svg-off'), { label: 'Mascot.svg', save: async () => 'saved' })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(workspace.workspace.tabs).toHaveLength(2)
  } finally {
    f.featureSvg = true
  }
})

it('a linked Audio tab with more than one track writes its mix into the host and stays unsaved', async () => {
  const host = workspace.createTab('design', { ...docx, name: 'Talk.glad' })
  const { context } = await mount(host, () => docx)
  const sound = (bytes: number[]): OfficeFile => ({
    id: 'voice-copy',
    name: 'Take.wav',
    bytes: new Uint8Array(bytes),
    mimeType: 'audio/wav',
    lastModified: 3,
  })
  const save = vi.fn(async () => 'saved' as const)
  context.openLinked!(sound([1]), { label: 'Take', save })
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(2))
  const tab = workspace.workspace.tabs[1]!
  const audio = await mount(tab, () => sound([2]))
  const wav = { id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' }
  const project = {
    id: 'gladaudio',
    extensions: ['gladaudio'],
    mimeType: 'x',
    project: true as const,
  }
  audio.context.onSaveFormats!([{ ...wav, export: true }, project])
  audio.context.onDirty(true)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(save).toHaveBeenCalledTimes(1)
  // the clip has only the mix: closing the tab still asks
  expect(tab.dirty).toBe(true)
  // one track again: the clip holds all of it
  audio.context.onSaveFormats!([wav, project])
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(tab.dirty).toBe(false)
})

it("a linked Audio tab's notices name the sound", async () => {
  let answer: 'saved' | 'gone' = 'saved'
  const host = workspace.createTab('design', { ...docx, name: 'Talk.glad' })
  const { context } = await mount(host, () => docx)
  const sound = (bytes: number[]): OfficeFile => ({
    id: 'voice-copy',
    name: 'Greeting.mp3',
    bytes: new Uint8Array(bytes),
    mimeType: 'audio/mpeg',
    lastModified: 3,
  })
  context.openLinked!(sound([1]), { label: 'Greeting', save: async () => answer })
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(2))
  const tab = workspace.workspace.tabs[1]!
  expect(tab.kind).toBe('audio')
  const audio = await mount(tab, () => sound([2]))
  audio.context.onDirty(true)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.notify.mock.calls.some((c) => noticeText(c).startsWith('linkedAudioUpdated'))).toBe(true)
  expect(tab.dirty).toBe(false)
  answer = 'gone'
  audio.context.onDirty(true)
  expect(await workspace.saveTab(tab)).toBe(false)
  const gone = f.notify.mock.calls.find((c) => noticeText(c).startsWith('linkedAudioGone'))!
  expect(noticeText(gone)).toContain('Talk.glad')
})
