// SPDX-License-Identifier: Apache-2.0
// Ctrl or Cmd+S in an SVG number field (docs/spec/svg-editor.md, Several layers selected):
// the field is left before the save is asked for, so the shell saves the typed number and
// the tab ends clean. The real SVG editor in the real shell save path.
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'

// jsdom has no top layer: the editor's File menu opens its panels as popovers
HTMLElement.prototype.showPopover = function () {
  this.style.display = 'block'
}
HTMLElement.prototype.hidePopover = function () {
  this.style.display = 'none'
}

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(),
    list: vi.fn(async () => []),
  },
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
    fromFile: vi.fn(),
  },
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/lib/dialogs.svelte', () => ({
  askClose: vi.fn(async () => 'discard'),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: vi.fn(),
}))
vi.mock('../../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

it('Ctrl+S in an SVG number field saves the typed number and leaves the tab clean', async () => {
  const workspace = await import('../../src/lib/workspace.svelte')
  const markup =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="5" height="5"/></svg>'
  const drawing: OfficeFile = {
    id: 'drawing',
    name: 'Drawing.svg',
    bytes: Uint8Array.from(new TextEncoder().encode(markup)),
    mimeType: 'image/svg+xml',
    lastModified: 1,
  }
  const tab = workspace.createTab('svg', drawing)
  const host = document.body.appendChild(document.createElement('div'))
  await workspace.mountInPage(tab, host, () => import('@gladoffice/svg'))
  expect(tab.failure).toBeUndefined()
  const width = await vi.waitFor(() => {
    const field = host.querySelector<HTMLInputElement>('input[aria-label="Width"]')
    if (!field) throw new Error('Properties is still loading')
    return field
  })
  // the editor's keys are listened for once it has rendered
  flushSync()
  width.focus()
  width.value = '77'
  width.dispatchEvent(new Event('input', { bubbles: true }))
  width.dispatchEvent(
    new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }),
  )
  await vi.waitFor(() => expect(f.files.save).toHaveBeenCalledOnce())
  const written = f.files.save.mock.calls[0]![0] as unknown as OfficeFile
  expect(new TextDecoder().decode(written.bytes)).toMatch(/<svg[^>]* width="77"/)
  await vi.waitFor(() => expect(tab.saveRunning).toBeFalsy())
  // the shell saw the change before it asked for the bytes: nothing is left unsaved
  expect(tab.dirty).toBe(false)
  tab.dirty = false
  await workspace.closeTab(tab)
  host.remove()
  // the zoom group the editor loads after its first open lands before the file ends
  await import('@gladoffice/ui/svelte/ZoomGroup.svelte')
})
