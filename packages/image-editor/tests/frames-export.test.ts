// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// File › Export frames… is a long job (docs/spec/image-editor.md, Full image editor →
// Formats): its notice paints before the ZIP is made and goes once the ZIP is out.
import { fireEvent } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { mountEditor } from '../src/shell.svelte'
import { stubBrowser } from './harness'

// each wait for a painted frame and the ZIP made, with what the canvas said then
const steps = vi.hoisted(() => [] as string[])
// the notice is a standing live region, hidden while empty
const notice = () => {
  const el = document.querySelector<HTMLElement>('.pe-notice')
  return el && !el.hidden ? (el.textContent?.trim() ?? '') : 'none'
}
vi.mock('@gladoffice/platform/yield-to-main', async (original) => ({
  ...(await original<object>()),
  nextPaint: () => {
    steps.push('paint')
    return new Promise<void>((resolve) => setTimeout(resolve, 0))
  },
}))
vi.mock('../src/formats/frames', () => ({
  framesZip: async () => {
    steps.push(`zip: ${notice()}`)
    return new Uint8Array([80, 75])
  },
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

it('Export frames paints its notice before the ZIP is made and clears it after', async () => {
  stubBrowser()
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const container = document.createElement('div')
  document.body.append(container)
  const exportFile = vi.fn(async () => {
    steps.push(`export: ${notice()}`)
    return true
  })
  const context = {
    platform: {} as Platform,
    lang: 'en',
    onDirty() {},
    onTitle() {},
    exportFile,
  } as unknown as EditorContext
  const handle = await mountEditor(container, context)
  const row = await vi.waitFor(() => {
    const found = [
      ...container.querySelectorAll<HTMLElement>('.gladoffice-file-menu-panel button'),
    ].find((button) => button.textContent?.trim() === 'Export layers as images…')
    expect(found).toBeTruthy()
    return found!
  })
  await fireEvent.click(row)
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledOnce())
  await vi.waitFor(() => expect(notice()).toBe('none'))
  expect(steps).toEqual(['paint', 'zip: Exporting frames…', 'export: Exporting frames…'])
  // a ZIP that cannot be written says why
  exportFile.mockRejectedValueOnce(new Error('The disk is full'))
  await fireEvent.click(row)
  await vi.waitFor(() =>
    expect(notice()).toBe('The images could not be exported: The disk is full'),
  )
  handle.dispose()
})
