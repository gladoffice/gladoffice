// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import {
  commonApi,
  createSession,
  exactBuffer,
  fromBase64,
  signal,
  toBase64,
  unsupported,
} from '../src/web/shared'

function context(text?: string): EditorContext {
  const file: OfficeFile | undefined =
    text === undefined
      ? undefined
      : {
          id: 'file-id',
          name: 'Sample.md',
          bytes: new TextEncoder().encode(text),
          mimeType: 'text/markdown',
          lastModified: 42,
        }
  return {
    file,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    platform: {
      files: {
        open: vi.fn(async () => []),
        openHandles: vi.fn(async () => []),
        save: vi.fn(async (file) => file),
        export: vi.fn(async () => 'download' as const),
        fromFile: vi.fn(),
        get: vi.fn(),
        recent: vi.fn(async () => []),
        remove: vi.fn(),
        lastSaveResult: vi.fn(),
      },
      settings: { get: vi.fn(async (_key, fallback) => fallback), set: vi.fn() },
      autosave: { put: vi.fn(), get: vi.fn(), list: vi.fn(async () => []), remove: vi.fn() },
      clipboard: { readText: vi.fn(), writeText: vi.fn() },
      dialogs: { confirm: vi.fn(async () => true), alert: vi.fn() },
      subscribe: () => () => {},
    },
  }
}

describe('browser file adapters', () => {
  it('forwards live shell theme changes and removes listeners on disposal', async () => {
    const api = commonApi(context())
    const listener = vi.fn()
    const off = api.onThemeChanged(listener)
    await Promise.resolve()
    window.dispatchEvent(new CustomEvent('gladoffice-theme-changed', { detail: { theme: 'dark' } }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(listener).toHaveBeenLastCalledWith('dark')
    off()
    api.dispose()
    window.dispatchEvent(new CustomEvent('gladoffice-theme-changed', { detail: { theme: 'light' } }))
    expect(listener).toHaveBeenLastCalledWith('dark')
    delete document.documentElement.dataset.theme
  })

  it('keeps untouched source bytes, identity and timestamp without a picker', () => {
    const ctx = context('\uFEFF# Heading\r\n')
    const session = createSession(ctx, 'md', 'text/markdown')
    expect(session.makeFile(ctx.file!.bytes)).toEqual(ctx.file)
    expect(ctx.platform.files.save).not.toHaveBeenCalled()
  })
  it('returns independent byte arrays and uses only the selected view', () => {
    const ctx = context('source')
    const session = createSession(ctx, 'md', 'text/markdown')
    const view = new Uint8Array([1, 2, 3, 4]).subarray(1, 3)
    expect([...new Uint8Array(exactBuffer(view))]).toEqual([2, 3])
    const saved = session.makeFile(view)
    view[0] = 9
    expect([...saved.bytes]).toEqual([2, 3])
  })
  it('roundtrips binary images without UTF-8 corruption', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 256)
    expect(fromBase64(toBase64(bytes))).toEqual(bytes)
  })
  it('unsubscribes event handlers and throws explicit unsupported errors', () => {
    const event = signal<[string]>()
    const listener = vi.fn()
    const off = event.subscribe(listener)
    event.emit('one')
    off()
    event.emit('two')
    expect(listener).toHaveBeenCalledExactlyOnceWith('one')
    expect(() => unsupported('Native OCR')).toThrow('Native OCR is not available')
  })
})
