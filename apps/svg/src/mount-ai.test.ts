// SPDX-License-Identifier: Apache-2.0
// An .ai the shell opens in the SVG Vector editor (docs/spec/svg-editor.md, Import of .ai and
// PDF); the import itself is tested in utils/vector-import.test.ts.
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'
import { mountEditor } from './index'
// the import mocked below brings its own words (i18n/en-late.ts)
import './i18n/en-late'
import { openVectorFile } from './utils/file-operations'

vi.mock('./utils/file-operations', async (original) => ({
  ...(await original<typeof import('./utils/file-operations')>()),
  openVectorFile: vi.fn(async () => undefined),
}))

describe('an .ai opened from Home or dropped', () => {
  it('a drawing made after a failed import saves again and exports after its first save', async () => {
    const { ReplaceProjectCommand } = await import('./utils/file-operations')
    const { createBlankProject } = await import('./model/factories')
    let draw!: () => void
    vi.mocked(openVectorFile).mockImplementationOnce(async (editor) => {
      draw = () =>
        editor.document.execute(ReplaceProjectCommand({ ...createBlankProject(), width: 123 }))
      return 'io.vector.locked'
    })
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, {
      file: { id: 'a', name: 'logo.ai', bytes: new Uint8Array(5), mimeType: '', lastModified: 1 },
      lang: 'en',
      platform: {} as EditorContext['platform'],
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      request: vi.fn(),
      exportFile: vi.fn(async () => true),
    } satisfies EditorContext)
    await expect(handle.save()).rejects.toThrow(/password/)
    // the Export dialog asks the same (ExportDialog.test.ts)
    const { host: dialogHost } = vi.mocked(openVectorFile).mock.lastCall![0]
    await expect(dialogHost.imported!()).rejects.toThrow(/password/)
    draw()
    handle.saved!(await handle.save())
    for (const file of [await handle.save(), await handle.exportAs!('optimized')])
      expect(new TextDecoder().decode(file.bytes)).toContain('width="123"')
    handle.dispose()
    host.remove()
  })

  it('Save and export wait for the import, and fail when it fails', async () => {
    const { ReplaceProjectCommand } = await import('./utils/file-operations')
    const { createBlankProject } = await import('./model/factories')
    const bytes = new TextEncoder().encode('%PDF-1.7 stand-in')
    const open = async (outcome: 'done' | 'failed' | 'failed, then drawn') => {
      let end!: () => void
      vi.mocked(openVectorFile).mockImplementationOnce(async (editor) => {
        await new Promise<void>((resolve) => (end = resolve))
        if (outcome !== 'failed')
          editor.document.execute(ReplaceProjectCommand({ ...createBlankProject(), width: 123 }))
        return outcome === 'done' ? null : 'io.vector.locked'
      })
      const host = document.body.appendChild(document.createElement('div'))
      const handle = await mountEditor(host, {
        file: { id: 'a', name: 'logo.ai', bytes, mimeType: 'application/pdf', lastModified: 1 },
        lang: 'en',
        platform: {} as EditorContext['platform'],
        onDirty: vi.fn(),
        onTitle: vi.fn(),
        request: vi.fn(),
        exportFile: vi.fn(async () => true),
      } satisfies EditorContext)
      const results = Promise.allSettled([handle.save(), handle.exportAs!('optimized')])
      let settled = false
      void results.then(() => (settled = true))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(settled).toBe(false)
      end()
      const files = await results
      handle.dispose()
      host.remove()
      return files.map((r) =>
        r.status === 'fulfilled' ? new TextDecoder().decode(r.value.bytes) : String(r.reason),
      )
    }
    for (const svg of await open('done')) expect(svg).toContain('width="123"')
    for (const error of await open('failed')) expect(error).toMatch(/password/)
    // the import failed but the user drew something: that is theirs to save
    for (const svg of await open('failed, then drawn')) expect(svg).toContain('width="123"')
  })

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
    const closed = vi.mocked(openVectorFile).mock.lastCall![3]!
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
