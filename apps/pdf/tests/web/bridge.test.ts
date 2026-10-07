// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { createPdfBridge } from '../../src/web/bridge'
import { PDFDocument } from 'pdf-lib'

async function setup() {
  const doc = await PDFDocument.create()
  doc.addPage([200, 300])
  const file: OfficeFile = {
    id: 'test-browser-pdf',
    name: 'test.pdf',
    bytes: await doc.save(),
    mimeType: 'application/pdf',
    lastModified: 1,
  }
  const onDirty = vi.fn()
  const onTitle = vi.fn()
  const save = vi.fn()
  const open = vi.fn()
  const autosave = vi.fn().mockResolvedValue(undefined)
  const context = {
    file,
    onDirty,
    onTitle,
    platform: {
      autosave: { put: autosave },
      files: { save, open },
      settings: {
        get: vi.fn().mockImplementation(async (_key, fallback) => fallback),
        set: vi.fn(),
      },
      dialogs: { alert: vi.fn(), confirm: vi.fn() },
    },
  } as unknown as EditorContext
  const bridge = await createPdfBridge(context)
  return { bridge, file, onDirty, onTitle, save, open, autosave }
}
describe('PDF shell persistence contract', () => {
  it('serializes clean bytes unchanged without a picker or download', async () => {
    const { bridge, file, save, open } = await setup()
    expect((await bridge.serialize()).bytes).toEqual(file.bytes)
    expect(save).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    bridge.dispose()
  })
  it('does not mark serialization as a new user edit', async () => {
    const { bridge, onDirty, save } = await setup()
    const path = (await bridge.api.consumePending())!
    bridge.api.setDirty(true)
    onDirty.mockClear()
    bridge.api.onCloseSaveRequest(() => {
      void bridge.api
        .save({
          path,
          markups: [],
          drawings: [
            { kind: 'note', pageIndex: 0, at: [10, 10], color: [1, 0, 0], contents: 'Comment' },
          ],
          stamps: [],
          formValues: [],
        })
        .then((result) => bridge.api.sendCloseSaveResult(result.ok))
    })
    await bridge.serialize()
    expect(onDirty).not.toHaveBeenCalledWith(true)
    expect(save).not.toHaveBeenCalled()
    bridge.dispose()
  })
  it('keeps unsaved bytes available if browser recovery storage fails', async () => {
    const { bridge, file, autosave } = await setup()
    autosave.mockRejectedValue(new Error('Quota exceeded'))
    const path = (await bridge.api.consumePending())!
    const result = await bridge.api.save({
      path,
      markups: [],
      drawings: [],
      stamps: [],
      formValues: [],
      metadata: { title: 'Changed' },
    })
    expect(result).toEqual({ ok: false, error: 'Quota exceeded' })
    expect((await bridge.serialize()).bytes).toEqual(file.bytes)
    bridge.dispose()
  })
  it('blocks reading another tab and rejects calls after dispose', async () => {
    const { bridge } = await setup()
    await expect(bridge.api.readFile('browser:other')).rejects.toThrow('not open')
    bridge.dispose()
    await expect(bridge.serialize()).rejects.toThrow('closed')
  })
  it('subscribes to shell theme events and cleans up the listener', async () => {
    const { bridge } = await setup()
    document.documentElement.dataset.theme = 'dark'
    const listener = vi.fn()
    const stop = bridge.api.onThemeChanged(listener)
    expect(listener).toHaveBeenCalledWith('dark')
    window.dispatchEvent(new CustomEvent('gladoffice-theme-changed', { detail: { theme: 'light' } }))
    expect(listener).toHaveBeenLastCalledWith('light')
    stop()
    listener.mockClear()
    window.dispatchEvent(new CustomEvent('gladoffice-theme-changed', { detail: { theme: 'dark' } }))
    expect(listener).not.toHaveBeenCalled()
    delete document.documentElement.dataset.theme
    bridge.dispose()
  })
  it('adopts a saved filename without overwriting the current working bytes', async () => {
    const { bridge, file, onTitle } = await setup()
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', {
        detail: { file: { ...file, name: 'Chosen.pdf', bytes: new Uint8Array([0]) }, clean: true },
      }),
    )
    const saved = await bridge.serialize()
    expect(saved.name).toBe('Chosen.pdf')
    expect(saved.bytes).toEqual(file.bytes)
    expect(onTitle).toHaveBeenCalledWith('Chosen.pdf')
    bridge.dispose()
  })
})
