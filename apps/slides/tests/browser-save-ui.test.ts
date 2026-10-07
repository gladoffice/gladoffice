// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('../src/renderer/export-render', () => ({ renderSlidesToPngBase64: vi.fn() }))
vi.mock('../src/renderer/components/toast-bus', () => ({ showToast: vi.fn() }))
vi.mock('../src/renderer/i18n/locale', () => ({ t: (key: string) => key }))
import { save } from '../src/renderer/file-actions'
import type { ActionCtx } from '../src/renderer/action-context'

afterEach(() => vi.unstubAllGlobals())
describe('browser presentation capture preserves live editing', () => {
  it('does not clear a new text target created during an asynchronous save', async () => {
    let complete!: (result: { ok: boolean; slides: unknown[] }) => void
    const saveApi = vi.fn(
      () =>
        new Promise((resolve) => {
          complete = resolve
        }),
    )
    vi.stubGlobal('window', { gladofficeWeb: { serializing: true }, slidesApi: { save: saveApi } })
    let editing: { sourceId: string } | null = null
    let overlayText: string
    const setEditing = vi.fn((update: (prior: typeof editing) => typeof editing) => {
      editing = update(editing)
      if (!editing) overlayText = ''
    })
    const setSlides = vi.fn()
    const setDirty = vi.fn()
    const setStatus = vi.fn()
    const context = {
      editingActiveRef: { current: false },
      flushNotes: async () => {},
      slides: [],
      current: 0,
      setSlides,
      setSelectedIds: vi.fn(),
      setEnteredGroupId: vi.fn(),
      setEditing,
      setEditingCell: vi.fn(),
      setDirty,
      setPath: vi.fn(),
      setStatus,
    } as unknown as ActionCtx
    const pending = save(() => context)
    await vi.waitFor(() => expect(saveApi).toHaveBeenCalledOnce())
    editing = { sourceId: 'new-during-save' }
    overlayText = 'Text typed after the snapshot began'
    context.editingActiveRef.current = true
    complete({ ok: true, slides: [{ nodes: [{ sourceId: 'new-during-save' }] }] })
    expect(await pending).toBe(true)
    expect(editing).toEqual({ sourceId: 'new-during-save' })
    expect(overlayText).toBe('Text typed after the snapshot began')
    expect(setEditing).not.toHaveBeenCalled()
    expect(setSlides).not.toHaveBeenCalled()
    expect(setDirty).not.toHaveBeenCalled()
    expect(setStatus).not.toHaveBeenCalled()
  })
})
