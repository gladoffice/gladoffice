// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A tab whose document makes sound shows a speaker (docs/spec/shell.md, Tabs › Playing):
// the editor reports it through `EditorContext.onPlaying`; a remounted editor starts silent.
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
  askSaveFormat: vi.fn(),
  notify: vi.fn(),
  downloadEditor: vi.fn(async (_kind: string, _onProgress: (share: number) => void) => {}),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: vi.fn(async () => 'discard'),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { error?: string }) =>
    params?.error ? `${key}: ${params.error}` : key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: f.downloadEditor,
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const file: OfficeFile = {
  id: 'song',
  name: 'Song.gladmusic',
  bytes: new Uint8Array([123]),
  mimeType: 'application/vnd.gladoffice.music+json',
  lastModified: 1,
}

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
  for (const tab of [...workspace.workspace.tabs]) await workspace.closeTab(tab)
  vi.unstubAllGlobals()
})

it("an editor's playing report shows and hides the tab's speaker", async () => {
  const tab = workspace.createTab('music', file)
  const contexts: EditorContext[] = []
  const load = async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      contexts.push(ctx)
      return { save: vi.fn(), dispose: vi.fn() }
    },
  })
  await workspace.mountInPage(tab, document.createElement('div'), load)
  expect(tab.playing).toBe(false)
  contexts[0]!.onPlaying!(true)
  expect(tab.playing).toBe(true)
  contexts[0]!.onPlaying!(false)
  expect(tab.playing).toBe(false)

  // a reloaded editor starts silent, and the old one is no longer heard
  contexts[0]!.onPlaying!(true)
  await workspace.mountInPage(tab, document.createElement('div'), load)
  expect(tab.playing).toBe(false)
  contexts[0]!.onPlaying!(true)
  expect(tab.playing).toBe(false)
  contexts[1]!.onPlaying!(true)
  expect(tab.playing).toBe(true)
})

it('a playback report keeps its detail and a command reaches the editor', async () => {
  const tab = workspace.createTab('music', file)
  let ctx: EditorContext | undefined
  const playback = vi.fn()
  const load = async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      ctx = context
      return { save: vi.fn(), dispose: vi.fn(), playback }
    },
  })
  await workspace.mountInPage(tab, document.createElement('div'), load)
  // a plain report (an effect sound): no control, no command goes out
  ctx!.onPlaying!(true)
  expect(tab.playback).toBeUndefined()
  workspace.controlPlayback(tab, { action: 'pause' })
  expect(playback).not.toHaveBeenCalled()

  ctx!.onPlaying!(true, { paused: false, position: 3, length: 12, seekable: true })
  expect(tab.playing).toBe(true)
  expect(tab.playback).toEqual({ paused: false, position: 3, length: 12, seekable: true })
  workspace.controlPlayback(tab, { action: 'pause' })
  expect(playback).toHaveBeenLastCalledWith({ action: 'pause' })
  ctx!.onPlaying!(false, { paused: true, position: 3.2, length: 12, seekable: true })
  expect(tab.playing).toBe(false)
  expect(tab.playback?.paused).toBe(true)
  workspace.controlPlayback(tab, { action: 'seek', position: 6 })
  expect(playback).toHaveBeenLastCalledWith({ action: 'seek', position: 6 })

  // stopped: silent again, and a remounted editor starts with no playback
  ctx!.onPlaying!(false)
  expect(tab.playback).toBeUndefined()
  ctx!.onPlaying!(true, { paused: false, position: 0, length: 12 })
  await workspace.mountInPage(tab, document.createElement('div'), load)
  expect(tab.playback).toBeUndefined()
})
