// SPDX-License-Identifier: Apache-2.0
// Cancel stops an export at once, while its converter is still loading too
// (docs/spec/music/interchange.md, Export status).
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext } from '@gladoffice/platform'
import { serialize } from '@gladoffice/music-core'
import { starterScore } from '../src/starter'
import { mountEditor } from '../src/mount.svelte'

const converter = vi.hoisted(() => {
  let open = () => {}
  const loaded = new Promise<void>((resolve) => (open = resolve))
  return {
    open,
    loaded,
    asked: false,
    exportNotation: vi.fn(() => ({ bytes: new Uint8Array([1]), report: [] })),
  }
})
vi.mock('../src/import-score', async () => {
  converter.asked = true
  await converter.loaded
  return { exportNotation: converter.exportNotation }
})

it('Cancel stops a notation export while its converter loads', async () => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    setTimeout(() => callback(0), 0),
  )
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    file: {
      id: 'source',
      name: 'song.gladmusic',
      bytes: serialize(starterScore('Song')),
      mimeType: '',
      lastModified: 1,
    },
    lang: 'en',
    platform: { dialogs: { alert: vi.fn(async () => {}) } } as unknown as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onBusy: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  } satisfies EditorContext
  const handle = await mountEditor(host, context)
  flushSync()
  const menu = () => [...host.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]
  host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
  flushSync()
  menu()
    .find((button) => button.textContent?.trim() === 'Export')!
    .click()
  flushSync()
  menu()
    .find((button) => button.textContent?.trim() === 'MIDI…')!
    .click()
  flushSync()
  const status = () => host.querySelector('.music-message')?.textContent?.trim() ?? null
  // the status has painted and the export waits for its converter
  await vi.waitFor(() => expect(converter.asked).toBe(true), { timeout: 10_000 })
  host.querySelector<HTMLButtonElement>('.music-status button.music-cancel')!.click()
  await vi.waitFor(() => {
    flushSync()
    expect(status()).toBeNull()
  })
  converter.open()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(converter.exportNotation).not.toHaveBeenCalled()
  expect(context.exportFile).not.toHaveBeenCalled()
  handle.dispose()
  vi.unstubAllGlobals()
})
