// SPDX-License-Identifier: Apache-2.0
// An .ai the shell opens in the SVG Vector editor (docs/spec/svg-editor.md, Import of .ai and
// PDF); the import itself is tested in utils/vector-import.test.ts.
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'
import { mountEditor } from './index'
import { openVectorFile } from './utils/file-operations'

vi.mock('./utils/file-operations', async (original) => ({
  ...(await original<typeof import('./utils/file-operations')>()),
  openVectorFile: vi.fn(async () => undefined),
}))

describe('an .ai opened from Home or dropped', () => {
  it('an .ai opens as a new drawing that saves as .svg, never over the .ai', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.7 stand-in')
    const context = {
      file: { id: 'a', name: 'logo.ai', bytes, mimeType: 'application/pdf', lastModified: 1 },
      lang: 'en',
      platform: {} as EditorContext['platform'],
      onDirty: vi.fn(),
      onEdit: vi.fn(),
      onTitle: vi.fn(),
      onSaveAsFirst: vi.fn(),
      request: vi.fn(),
      exportFile: vi.fn(async () => true),
    } satisfies EditorContext
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context)
    flushSync()

    expect(context.onTitle).toHaveBeenCalledWith('logo.svg')
    expect(context.onSaveAsFirst).toHaveBeenCalledOnce()
    expect(openVectorFile).toHaveBeenCalledWith(
      expect.anything(),
      bytes,
      'logo.ai',
      expect.any(AbortSignal),
    )
    const closed = vi.mocked(openVectorFile).mock.calls[0]![3]!
    const saved = await handle.save()
    expect(saved.name).toBe('logo.svg')
    expect(saved.mimeType).toBe('image/svg+xml')
    expect(saved.bytes).not.toBe(bytes)
    expect(closed.aborted).toBe(false)
    handle.dispose()
    // closing the tab stops the import (svg-editor.md, Import of .ai and PDF)
    expect(closed.aborted).toBe(true)
    host.remove()
  })
})
