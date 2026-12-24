// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Deferred captures (docs/spec/quality.md, Data safety): the shell's recovery capture waits
// while a warp is open, since capturing would apply it, and asks again when it ends.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { mountEditor } from '../src/shell.svelte'
import { press, stubBrowser } from './harness'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('deferred captures', () => {
  it('a background capture waits while a picture warp is open', async () => {
    stubBrowser()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    // the File menu's popovers, which jsdom lacks
    Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
    const container = document.createElement('div')
    document.body.append(container)
    const onDirty = vi.fn()
    const context = {
      platform: {} as Platform,
      lang: 'en',
      onDirty,
      onTitle() {},
      exportFile: async () => {},
    } as unknown as EditorContext
    const handle = await mountEditor(container, context)
    const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
    // an edit (Invert colours), then Mesh warp (Ctrl+Shift+R); both load their code on first use,
    // which alone takes about 1 s here, so the waits allow 10 s as the other lazy-load tests do
    await press('i', { ctrlKey: true })
    await vi.waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(true), { timeout: 10_000 })
    await press('R', { ctrlKey: true, shiftKey: true })
    await vi.waitFor(() => expect($('[data-pe-mesh-grid]')).not.toBeNull(), { timeout: 10_000 })
    // the recovery capture is declined and the warp stays open
    onDirty.mockClear()
    await expect(handle.save({ background: true })).rejects.toMatchObject({
      name: 'EditorNotReadyError',
    })
    expect($('[data-pe-mesh-grid]')).not.toBeNull()
    // Escape cancels the warp: the shell is told the tab is unsaved again, and a capture runs
    await press('Escape')
    await vi.waitFor(() => expect($('[data-pe-mesh-grid]')).toBeNull())
    await vi.waitFor(() => expect(onDirty).toHaveBeenCalledWith(true), { timeout: 2000 })
    // and is no longer declined (jsdom cannot encode the PNG itself)
    const after = await handle.save({ background: true }).catch((error: Error) => error)
    expect((after as Error).name).not.toBe('EditorNotReadyError')
    handle.dispose()
  })

  it('a detached picture is unsaved and its Save is enabled', async () => {
    // its host closed: the picture saved into it exists nowhere now (image-editor.md, Linked tab)
    stubBrowser()
    Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
    const container = document.createElement('div')
    document.body.append(container)
    const onDirty = vi.fn()
    const context = {
      platform: {} as Platform,
      lang: 'en',
      onDirty,
      onTitle() {},
      exportFile: async () => {},
    } as unknown as EditorContext
    const handle = await mountEditor(container, context)
    const save = () => container.querySelector<HTMLButtonElement>('[data-command="quick.save"]')
    await vi.waitFor(() => expect(save()?.disabled).toBe(true))
    handle.detached!()
    await vi.waitFor(() => expect(save()?.disabled).toBe(false))
    handle.dispose()
  })
})
